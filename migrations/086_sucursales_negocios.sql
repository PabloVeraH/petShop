-- migrations/086_sucursales_negocios.sql
-- Fase 1 del plan docs/sucursales/plan_sucursales.md — modelo de negocios
-- (multi-sucursal). Solo esquema + backfill; ningún código de la app lo usa
-- todavía (Fase 2), y la versión sin sucursales lo ignora.
--
-- Estado: APLICADA el 2026-09-29 (apply_migration vía MCP, registrada como
-- 086_sucursales_negocios, con autorización explícita del usuario; mismo
-- contenido sin BEGIN/COMMIT, que apply_migration aporta). Verificado:
-- docs/sucursales/fase1_verificacion.sql → T1–T8 OK (BEGIN … ROLLBACK, sin
-- residuos); la tienda existente quedó con su negocio y la misma licencia;
-- stores.business_id NOT NULL.
--
-- ─── Qué hace ─────────────────────────────────────────────────────────────
-- 1. businesses: el negocio. Guarda la licencia (S5: licencia por negocio).
-- 2. stores.business_id: toda tienda pertenece a un negocio (S6, invariante I1).
--    - trigger BEFORE INSERT: una tienda creada sin negocio (onboarding
--      actual, o el despliegue sin sucursales) recibe un negocio nuevo de una
--      sola sucursal con su mismo nombre y licencia.
--    - backfill: cada tienda existente → su propio negocio.
--    - NOT NULL después del backfill (el trigger corre antes del chequeo).
-- 3. Licencia (I2): businesses es la fuente de verdad; un trigger copia
--    license_start_date/end_date/warning_days a todas sus tiendas, y una
--    tienda que entra a un negocio toma la licencia de ese negocio. Los
--    lectores actuales (middleware, /api/license/status) no cambian.
-- 4. clerk_users.business_id + business_admin: solo para el businessAdmin
--    (no tiene tienda). storeAdmin/storeWorker obtienen su negocio de su
--    tienda. CHECK: business_admin ⇒ business_id (I3).
-- 5. RLS en businesses (defensa adicional; la app usa service role, §0.2):
--    lectura del negocio de la tienda del usuario o systemAdmin.
--
-- Compatibilidad: todo es aditivo para el código actual. El webhook de Clerk
-- y demás escritores de clerk_users hacen upsert con columnas explícitas, así
-- que no pisan business_id/business_admin.

BEGIN;

-- ─── 1. businesses ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS businesses (
  id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name                 TEXT        NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 100),
  license_start_date   DATE        NULL,
  license_end_date     DATE        NULL,
  license_warning_days INTEGER     NOT NULL DEFAULT 7 CHECK (license_warning_days >= 0),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS businesses_updated_at ON businesses;
CREATE TRIGGER businesses_updated_at
  BEFORE UPDATE ON businesses
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ─── 2. stores.business_id ────────────────────────────────────────────────
ALTER TABLE stores ADD COLUMN IF NOT EXISTS business_id UUID NULL
  REFERENCES businesses(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS idx_stores_business_id ON stores(business_id);

-- Tienda nueva sin negocio → negocio propio de una sucursal (I1).
-- Tienda que entra/cambia de negocio → toma la licencia del negocio (I2).
CREATE OR REPLACE FUNCTION stores_asignar_negocio()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_negocio businesses%ROWTYPE;
BEGIN
  -- Solo al insertar: un UPDATE que deje business_id en NULL lo rechaza el
  -- NOT NULL (no se crea un negocio nuevo en silencio).
  IF TG_OP = 'INSERT' AND NEW.business_id IS NULL THEN
    INSERT INTO businesses (name, license_start_date, license_end_date, license_warning_days)
    VALUES (NEW.name, NEW.license_start_date, NEW.license_end_date, COALESCE(NEW.license_warning_days, 7))
    RETURNING * INTO v_negocio;
    NEW.business_id := v_negocio.id;
  ELSIF NEW.business_id IS NOT NULL
        AND (TG_OP = 'INSERT' OR NEW.business_id IS DISTINCT FROM OLD.business_id) THEN
    SELECT * INTO v_negocio FROM businesses WHERE id = NEW.business_id;
    IF FOUND THEN
      NEW.license_start_date   := v_negocio.license_start_date;
      NEW.license_end_date     := v_negocio.license_end_date;
      NEW.license_warning_days := v_negocio.license_warning_days;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS stores_asignar_negocio ON stores;
CREATE TRIGGER stores_asignar_negocio
  BEFORE INSERT OR UPDATE OF business_id ON stores
  FOR EACH ROW EXECUTE FUNCTION stores_asignar_negocio();

-- ─── 3. Licencia del negocio → sus tiendas (I2) ───────────────────────────
CREATE OR REPLACE FUNCTION businesses_propagar_licencia()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  UPDATE stores
     SET license_start_date   = NEW.license_start_date,
         license_end_date     = NEW.license_end_date,
         license_warning_days = NEW.license_warning_days
   WHERE business_id = NEW.id
     AND (license_start_date   IS DISTINCT FROM NEW.license_start_date
       OR license_end_date     IS DISTINCT FROM NEW.license_end_date
       OR license_warning_days IS DISTINCT FROM NEW.license_warning_days);
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS businesses_propagar_licencia ON businesses;
CREATE TRIGGER businesses_propagar_licencia
  AFTER UPDATE OF license_start_date, license_end_date, license_warning_days ON businesses
  FOR EACH ROW EXECUTE FUNCTION businesses_propagar_licencia();

-- ─── Backfill: cada tienda existente → su negocio (idempotente) ───────────
DO $$
DECLARE
  v_tienda RECORD;
  v_negocio_id UUID;
BEGIN
  FOR v_tienda IN SELECT * FROM stores WHERE business_id IS NULL LOOP
    INSERT INTO businesses (name, license_start_date, license_end_date, license_warning_days)
    VALUES (v_tienda.name, v_tienda.license_start_date, v_tienda.license_end_date,
            COALESCE(v_tienda.license_warning_days, 7))
    RETURNING id INTO v_negocio_id;
    -- Mismo negocio recién creado con la misma licencia: el trigger no cambia nada.
    UPDATE stores SET business_id = v_negocio_id WHERE id = v_tienda.id;
  END LOOP;
END $$;

ALTER TABLE stores ALTER COLUMN business_id SET NOT NULL;

-- ─── 4. clerk_users: businessAdmin ────────────────────────────────────────
ALTER TABLE clerk_users ADD COLUMN IF NOT EXISTS business_id UUID NULL
  REFERENCES businesses(id) ON DELETE SET NULL;
ALTER TABLE clerk_users ADD COLUMN IF NOT EXISTS business_admin BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_clerk_users_business_id ON clerk_users(business_id);

DO $$
BEGIN
  ALTER TABLE clerk_users
    ADD CONSTRAINT clerk_users_business_admin_requiere_negocio
    CHECK (NOT business_admin OR business_id IS NOT NULL);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ─── 5. RLS de businesses (defensa adicional) ─────────────────────────────
ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS businesses_select_propio ON businesses;
CREATE POLICY businesses_select_propio ON businesses
  FOR SELECT
  USING (
    is_system_admin()
    OR id = (SELECT s.business_id FROM stores s WHERE s.id = get_user_store_id())
    OR id = (SELECT cu.business_id FROM clerk_users cu WHERE cu.clerk_id = auth.uid()::TEXT LIMIT 1)
  );

-- Funciones de trigger: no invocables por RPC (patrón 069).
REVOKE EXECUTE ON FUNCTION stores_asignar_negocio()       FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION stores_asignar_negocio()       FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION businesses_propagar_licencia() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION businesses_propagar_licencia() FROM anon, authenticated;

COMMIT;
