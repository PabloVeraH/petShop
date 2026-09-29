# Multi-sucursal — plan vigente

> Revisión del 2026-09-29 de `storeBranch.md` (estudio original del
> 2026-09-21/22). **Este documento manda**; `storeBranch.md` queda como
> contexto histórico (su análisis del estado del código sigue siendo útil,
> pero su modelo de identidad —Clerk Organizations— fue reemplazado).
> Rama: `feat/sucursales` (desde `feat/stockCanales`, porque toca
> `middleware.ts` y `auth`, que esa rama modificó).

## 1. Decisiones del usuario (2026-09-29, vinculantes)

| # | Decisión |
|---|----------|
| S1 | **Aislamiento por sucursal** (de `storeBranch.md` §1.1): catálogo, clientes, stock, caja y canales siguen por tienda. El negocio solo **agrega y compara**. |
| S2 | **Dos versiones del producto = un solo código + flag** (`MULTI_SUCURSAL`). Dos despliegues: flag apagado (sin sucursales, comportamiento actual) y encendido (con sucursales). **Mismo Clerk y misma BD.** |
| S3 | **Identidad en BD, no Clerk Organizations**: `businesses`, `stores.business_id`, y para el `businessAdmin` `clerk_users.business_id` + `business_admin`, espejados desde `publicMetadata` como hoy `storeAdmin`. Un usuario pertenece a **un** negocio. |
| S4 | `systemAdmin` entra a **todos** los negocios. `businessAdmin`, `storeAdmin` y `storeWorker` pertenecen a **uno**. |
| S5 | **Licencia por negocio**: fuente de verdad en `businesses`; se copia a `stores.license_*` para que el middleware y `/api/license/status` actuales (y el despliegue sin sucursales) sigan funcionando sin cambios. |
| S6 | **Toda tienda pertenece a un negocio** (las existentes: negocio de una sucursal). |
| S7 | Negocios, sucursales, asignación de `businessAdmin` y licencia: **solo `systemAdmin`**, **solo desde la versión con sucursales**. En la versión sin sucursales la licencia queda en solo lectura. |
| S8 | Traspaso de empleados entre sucursales: manual al principio. Contabilidad consolidada: fuera de alcance (cada sucursal su contabilidad). POS: siempre sobre una sucursal concreta. |

## 2. Verificaciones (Fase 0, 2026-09-29)

| ID | Resultado | Estado |
|----|-----------|--------|
| B1 | `@clerk/nextjs` 7.2.3 instalado; su `auth()` expone `orgId/orgRole/has()` (no se usan: S3). | verificado |
| B2 | Schema real de `stores` y `clerk_users` = el de las migraciones (sin `business_id`); no existe `businesses`. 1 tienda, 12 usuarios, 1 `systemAdmin`, 1 usuario sin tienda. | verificado (solo lectura) |
| B3 | Única creación de tiendas: `POST /api/onboarding/complete` (`insert({ name })`). Un trigger `BEFORE INSERT` le asigna negocio sin tocar ese código ni el desplegado (S6). | verificado por lectura |
| B4 | El webhook de Clerk y demás escritores de `clerk_users` hacen upsert con columnas explícitas → no pisan `business_id`/`business_admin` de la versión nueva. | inferido (semántica de upsert de PostgREST; no probado) |
| B5 | Lectores de licencia (`middleware.ts`, `/api/license/status`, `/api/settings`, preparación de canales) leen `stores.license_*` → con la copia desde `businesses` (S5) no cambian. Escritor: `PATCH /api/admin/license` (usa `admin.storeId`) → Fase 3 lo pasa a negocio. | verificado por lectura |
| B6 | `storeBranch.md` desactualizado en: node_modules (ya instalado), "tiendas reales en producción" (hoy: demo, AGENTS.md §0.1), nombre de tienda (`/api/tienda/nombre`), canales externos (posteriores; son por tienda y encajan con S1). | verificado |

## 3. Modelo

```
businesses (id, name, license_start_date, license_end_date, license_warning_days)
  └─ stores.business_id NOT NULL          ← toda tienda tiene negocio (S6)
clerk_users.business_id, business_admin   ← solo businessAdmin (sin tienda)
storeAdmin/storeWorker: negocio = stores.business_id de su tienda (sin duplicar)
```

Invariantes:
- **I1** `stores.business_id` nunca NULL (trigger al insertar + NOT NULL).
- **I2** `stores.license_*` = `businesses.license_*` de su negocio (trigger).
- **I3** `business_admin = true ⇒ business_id NOT NULL` (CHECK).
- **I4** Ninguna tabla de dominio cambia: siguen por `store_id` (S1).

## 4. Fases

| Fase | Contenido | Estado |
|------|-----------|--------|
| 0 | Verificación (§2) y plan | hecho |
| 1 | Migración `086_sucursales_negocios.sql` (+ backfill de la tienda existente) + tipos + script de verificación | **aplicada y verificada** (2026-09-29) |
| 2 | Flag `MULTI_SUCURSAL`; `getStoreId()` con sucursal activa (cookie httpOnly validada contra el negocio); `requireBusinessAdmin` + cross-verificación con BD (JWT stale); webhook espeja `businessId`/`businessAdmin`; middleware (rutas y redirect del `businessAdmin`). Con flag apagado: comportamiento idéntico al actual. | pendiente |
| 3 | Endpoints: listar sucursales del negocio, fijar sucursal activa, CRUD de negocios/sucursales y asignación de roles (systemAdmin), licencia por negocio (solo lectura con flag apagado). | pendiente |
| 4 | Agregación "todas las sucursales" en dashboard/reportes/analytics; selector de sucursal en el sidebar; `queryKey` con sucursal activa; pantallas admin. | pendiente |
| 5 | Verificación E2E con usuarios de prueba en Clerk dev; alta del despliegue con flag encendido. | pendiente |

Cada fase cierra con los gates de AGENTS.md §2 (tests backend y frontend de
funcionamiento y seguridad, §19.1) y un commit.

## 5. Riesgos

1. **Cookie de sucursal activa sin validar = IDOR** sobre todos los endpoints
   que usan `getStoreId()`. Validación obligatoria de pertenencia en cada
   request + pruebas negativas (otro negocio, inexistente, corrupta).
2. **Cache de TanStack** con datos de la sucursal anterior tras cambiar de
   sucursal (§15 AGENTS.md): la sucursal activa entra en las `queryKey`.
3. **JWT stale** de un `businessAdmin` degradado: cross-verificar contra
   `clerk_users` (patrón `requireSystemAdminConsistent`).
4. **Despliegue sin sucursales editando licencia** tras la migración: pisaría
   `stores.license_*` sin actualizar `businesses` (y la siguiente edición del
   negocio lo revertiría). Mitigación: S7 (solo lectura con flag apagado); el
   despliegue actual de `main` (código previo) no debe usarse para editar
   licencias después de aplicar la 086.

## 6. Registro

| Fecha | Paso | Resultado | Commit |
|-------|------|-----------|--------|
| 2026-09-29 | Revisión del plan + decisiones S1–S8 + Fase 0 (B1–B6) | hecho | `71e2e9e` |
| 2026-09-29 | Fase 1: 086 aplicada con autorización del usuario (MCP con escritura temporal, acotado con `project_ref`; luego vuelto a solo lectura). Pre-chequeo sin objetos previos; `fase1_verificacion.sql` T1–T8 OK; post-chequeo: 1 negocio, 0 tiendas sin negocio, licencia igual, 0 residuos, migración registrada. | **verificado** | ver commit |
