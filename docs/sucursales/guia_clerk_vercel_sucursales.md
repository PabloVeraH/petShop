# Multi-sucursal — paso a paso en Clerk y Vercel

Complementa `puesta_en_marcha_sucursales.md`. Estado de partida: código en
`feat/sucursales` (incluye `feat/stockCanales`), migración 086 aplicada en
`wnxrdbnvreofrrmhcybc`. **Nada de esto requiere Clerk Organizations**: no las
actives.

Leyenda: ✅ verificado en el código · ⚠️ verificar en el dashboard (depende de
tu plan/configuración de Clerk o Vercel; no pude comprobarlo desde aquí).

---

## A. Prueba local (instancia **dev** de Clerk)

1. **Session token** — Clerk Dashboard (instancia dev) → *Sessions* →
   *Customize session token*. Debe contener:
   ```json
   { "publicMetadata": "{{user.public_metadata}}" }
   ```
   ✅ La app lee `sessionClaims.publicMetadata` (`storeId`, `storeAdmin`,
   `systemAdmin`, y ahora `businessAdmin`, `businessId`). Si ya ves tu tienda
   al entrar, esto ya está bien.
2. **Usuarios de prueba** — Clerk Dashboard (dev) → *Users* → *Create user*:
   - `biz.qa@…` → será businessAdmin (déjalo **sin** metadata; la app se la pone).
   - (opcional) `worker.qa@…` → lo darás de alta desde la app.
   No hace falta el webhook para esto: asignar el businessAdmin desde
   /admin → Negocios escribe Clerk y `clerk_users` directamente.
3. `.env.local`: agrega `MULTI_SUCURSAL=true` y reinicia `npm run dev`.
4. Recorre la lista de `puesta_en_marcha_sucursales.md` §1.

---

## B. Preparar el código para producción

1. Merge de `feat/sucursales` a `develop` y luego a `main` (trae también
   todo `feat/stockCanales`). Resolver conflictos, si los hay, con
   `npm run build && npm test` en verde.
2. **Antes de desplegar**: no edites licencias desde el despliegue actual de
   `main` (código previo: escribe directo en la tienda sin pasar por el
   negocio y la siguiente edición del negocio lo revertiría).

---

## C. Vercel — proyecto actual (versión **sin** sucursales)

1. *Settings → Environment Variables* (Production):
   - `MULTI_SUCURSAL`: **no definirla** (o cualquier valor distinto de `true`).
   - Las de canales si aún no están: `ENABLED_CHANNELS`, `CRON_SECRET`,
     `ENCRYPTION_KEY` (la misma de siempre), `RAPPI_API_BASE`,
     `RAPPI_AUTH_BASE` (ver `docs/canales-stock/rappi_salida_produccion.md`).
   - Opcionales: `RATE_LIMIT_USER_MAX`, `RATE_LIMIT_API_MAX` (defaults 600/5 min
     por usuario y 100/15 min por IP).
2. Desplegar `main`. Verificar `/admin → Licencia`: debe verse en **solo
   lectura** (en esta versión no se edita).
3. Este proyecto conserva lo "único por entorno":
   - el **cron** `email-alerts` de `vercel.json` ✅;
   - `petshop_app_url` de pg_cron (migración 085, canales) ✅;
   - el **webhook de Clerk** y los webhooks de Rappi.

---

## D. Vercel — proyecto nuevo (versión **con** sucursales)

1. *Add New → Project* → importar **el mismo repositorio**. Production
   Branch: `main` (el mismo código).
2. *Environment Variables*: **las mismas** del proyecto actual (Clerk,
   Supabase, `ENCRYPTION_KEY`, `CRON_SECRET`, `ENABLED_CHANNELS`, …) **más**
   `MULTI_SUCURSAL=true`.
   - `ENCRYPTION_KEY` debe ser idéntica: las credenciales de canales se
     cifran con ella y ambos despliegues leen la misma BD.
   - `NEXT_PUBLIC_APP_URL`: la URL de este despliegue.
3. **Desactivar los crons en este proyecto** — *Settings → Cron Jobs →
   Disable* ⚠️. ✅ `vercel.json` define `email-alerts` diario; si queda activo
   en los dos proyectos, cada tienda recibe los correos **duplicados**.
4. **Dominio** — *Settings → Domains*: usa un **subdominio del mismo dominio**
   del proyecto actual (ej. `sucursales.ammapet.cl` si el actual es
   `demo.ammapet.cl`) para compartir la sesión de Clerk sin configuración
   extra. ⚠️ Un dominio raíz distinto requiere "satellite domains" en Clerk
   (revisa si tu plan lo incluye).
5. **Deployment Protection**: puedes dejarla activa en *previews*; en
   *production* desactívala solo si vas a usarlo con usuarios reales.
6. Desplegar.

---

## E. Clerk — instancia de **producción**

1. *Sessions → Customize session token*: igual que en dev
   (`"publicMetadata": "{{user.public_metadata}}"`). ✅ sin esto el selector y
   los roles no funcionan.
2. *Domains*: confirma que el subdominio del paso D.4 queda cubierto por la
   instancia ⚠️ (subdominios del dominio principal normalmente sí; un dominio
   raíz distinto → satellite).
3. *Webhooks*: **no crees un segundo endpoint**. Mantén el actual (apunta al
   proyecto de §C, mismo código) con los eventos de siempre (`user.created`,
   `user.updated`, `user.deleted`, `session.created`, `session.ended`,
   `session.removed`). ✅ el handler ya espeja `businessAdmin`/`businessId`.
   No hay eventos de Organizations que agregar.
4. **Organizations**: déjalas desactivadas (no se usan).

---

## F. Verificación en producción

1. Entra al proyecto nuevo con tu systemAdmin → /admin → **Negocios**: debe
   aparecer tu tienda actual como "negocio de una sucursal".
2. Repite `puesta_en_marcha_sucursales.md` §1 con usuarios de prueba (no con
   clientes reales).
3. Entra al proyecto actual (sin sucursales) y verifica que todo sigue igual
   (sin selector, sin "Negocios", licencia en solo lectura).

## G. Vuelta atrás

- Apagar la versión con sucursales: quitar `MULTI_SUCURSAL` del proyecto
  nuevo (o pausarlo). Los endpoints de sucursales responden 404.
- La migración 086 es compatible con ambas versiones: no hace falta
  revertirla.
- Un businessAdmin sigue funcionando en la versión sin sucursales como
  storeAdmin de su última sucursal activa; para quitarle el rol: /admin →
  Negocios → Quitar (desde la versión con sucursales).
