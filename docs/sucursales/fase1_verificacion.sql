-- ============================================================================
-- Verificación REAL de la Fase 1 de sucursales — migración 086 (negocios).
-- Plan: docs/sucursales/plan_sucursales.md §3 (invariantes I1–I3) — AGENTS.md §11.4
-- Proyecto Supabase: wnxrdbnvreofrrmhcybc
--
-- Ejecutar DESPUÉS de aplicar 086. BEGIN … ROLLBACK: crea negocios, tiendas y
-- un usuario de prueba y DESHACE TODO.
-- Resultado esperado: 'SUCURSALES FASE 1: TODAS LAS VERIFICACIONES OK'.
-- ============================================================================

BEGIN;

DO $$
DECLARE
  b1 uuid; b2 uuid; s1 uuid; s2 uuid; s3 uuid;
  v_nombre text;
  v_fin date;
  v_dias int;
BEGIN
  -- ── T1 backfill: ninguna tienda sin negocio; licencia igual a la del negocio ──
  IF EXISTS (SELECT 1 FROM stores WHERE business_id IS NULL) THEN
    RAISE EXCEPTION 'T1 FALLÓ: hay tiendas sin business_id';
  END IF;
  IF EXISTS (
    SELECT 1 FROM stores s JOIN businesses b ON b.id = s.business_id
     WHERE s.license_start_date   IS DISTINCT FROM b.license_start_date
        OR s.license_end_date     IS DISTINCT FROM b.license_end_date
        OR s.license_warning_days IS DISTINCT FROM b.license_warning_days
  ) THEN
    RAISE EXCEPTION 'T1 FALLÓ: tienda con licencia distinta a la de su negocio';
  END IF;

  -- ── T2 tienda nueva sin negocio (onboarding actual) → negocio propio (I1) ──
  INSERT INTO stores (name, license_end_date, license_warning_days)
  VALUES ('VERIF-SUC Tienda sola (rollback)', '2027-01-31', 10)
  RETURNING id, business_id INTO s1, b1;
  IF b1 IS NULL THEN RAISE EXCEPTION 'T2 FALLÓ: la tienda nueva quedó sin negocio'; END IF;
  SELECT name, license_end_date, license_warning_days INTO v_nombre, v_fin, v_dias FROM businesses WHERE id = b1;
  IF v_nombre <> 'VERIF-SUC Tienda sola (rollback)' OR v_fin <> '2027-01-31' OR v_dias <> 10 THEN
    RAISE EXCEPTION 'T2 FALLÓ: el negocio creado no hereda nombre y licencia de la tienda';
  END IF;

  -- ── T3 tienda creada DENTRO de un negocio → toma la licencia del negocio (I2) ──
  INSERT INTO businesses (name, license_end_date, license_warning_days)
  VALUES ('VERIF-SUC Negocio (rollback)', '2026-12-31', 5) RETURNING id INTO b2;
  INSERT INTO stores (name, business_id, license_end_date)
  VALUES ('VERIF-SUC Sucursal A (rollback)', b2, '2099-01-01') RETURNING id INTO s2;
  INSERT INTO stores (name, business_id)
  VALUES ('VERIF-SUC Sucursal B (rollback)', b2) RETURNING id INTO s3;
  IF (SELECT license_end_date FROM stores WHERE id = s2) <> '2026-12-31'
     OR (SELECT license_warning_days FROM stores WHERE id = s3) <> 5 THEN
    RAISE EXCEPTION 'T3 FALLÓ: la sucursal no tomó la licencia de su negocio';
  END IF;
  IF (SELECT count(*) FROM businesses WHERE name LIKE 'VERIF-SUC Sucursal%') <> 0 THEN
    RAISE EXCEPTION 'T3 FALLÓ: se creó un negocio para una tienda que ya tenía uno';
  END IF;

  -- ── T4 cambiar la licencia del negocio → todas sus sucursales (I2) ────────
  UPDATE businesses SET license_end_date = '2028-06-30', license_warning_days = 15 WHERE id = b2;
  IF EXISTS (SELECT 1 FROM stores WHERE business_id = b2
              AND (license_end_date <> '2028-06-30' OR license_warning_days <> 15)) THEN
    RAISE EXCEPTION 'T4 FALLÓ: la licencia del negocio no se propagó a todas sus sucursales';
  END IF;
  -- …y no toca tiendas de otros negocios.
  IF (SELECT license_end_date FROM stores WHERE id = s1) <> '2027-01-31' THEN
    RAISE EXCEPTION 'T4 FALLÓ: la licencia se propagó a una tienda de otro negocio';
  END IF;

  -- ── T5 mover una tienda de negocio → toma la licencia del nuevo ───────────
  UPDATE stores SET business_id = b2 WHERE id = s1;
  IF (SELECT license_end_date FROM stores WHERE id = s1) <> '2028-06-30' THEN
    RAISE EXCEPTION 'T5 FALLÓ: la tienda movida no tomó la licencia de su nuevo negocio';
  END IF;

  -- ── T6 una tienda no puede quedar sin negocio (I1) ────────────────────────
  BEGIN
    UPDATE stores SET business_id = NULL WHERE id = s2;
    RAISE EXCEPTION 'T6 FALLÓ: se permitió dejar una tienda sin negocio';
  EXCEPTION WHEN not_null_violation THEN NULL;
  END;
  -- …ni borrar un negocio con tiendas (ON DELETE RESTRICT).
  BEGIN
    DELETE FROM businesses WHERE id = b2;
    RAISE EXCEPTION 'T6 FALLÓ: se permitió borrar un negocio con sucursales';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;

  -- ── T7 businessAdmin exige negocio (I3) ───────────────────────────────────
  BEGIN
    INSERT INTO clerk_users (clerk_id, email, business_admin)
    VALUES ('verif-suc-sin-negocio', 'verif-suc@rollback.test', TRUE);
    RAISE EXCEPTION 'T7 FALLÓ: se permitió un businessAdmin sin negocio';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO clerk_users (clerk_id, email, business_admin, business_id)
  VALUES ('verif-suc-con-negocio', 'verif-suc2@rollback.test', TRUE, b2);

  -- ── T8 RLS habilitado y funciones de trigger no invocables por RPC ─────────
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.businesses'::regclass) THEN
    RAISE EXCEPTION 'T8 FALLÓ: RLS no está habilitado en businesses';
  END IF;
  IF has_function_privilege('anon', 'public.stores_asignar_negocio()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.businesses_propagar_licencia()', 'EXECUTE') THEN
    RAISE EXCEPTION 'T8 FALLÓ: funciones de trigger ejecutables por anon/authenticated';
  END IF;
END $$;

ROLLBACK;

SELECT 'SUCURSALES FASE 1: TODAS LAS VERIFICACIONES OK' AS resultado;
