# Multi-sucursal — puesta en marcha y verificación (Fase 5)

Plan: `plan_sucursales.md`. Código listo en `feat/sucursales` (Fases 1–4);
migración 086 aplicada y verificada. Lo que falta depende de Clerk, Vercel y
pruebas manuales con usuarios reales de la instancia dev.

## 1. Probar en local

1. En `.env.local` agrega `MULTI_SUCURSAL=true` y reinicia `npm run dev`.
   (Sin la variable, la app se comporta exactamente como antes.)
2. En Clerk **dev** necesitas, además de tu systemAdmin:
   - un usuario que será **businessAdmin** (cualquier usuario sin rol; no
     puede ser systemAdmin);
   - opcional: un storeWorker de una de las sucursales.

### 1.1 Como systemAdmin

- [ ] /admin → **Negocios**: crear "Negocio QA" con primera sucursal "QA Centro".
- [ ] Agregar sucursal "QA Norte" al mismo negocio.
- [ ] Asignar administrador: email del usuario businessAdmin → aparece en la lista.
- [ ] Licencia del negocio: fin + días de aviso → Guardar. Ambas sucursales
      quedan con la misma licencia (se puede verificar con el selector:
      entrar a cada sucursal y mirar /admin → Licencia).
- [ ] Selector del sidebar: aparecen todas las sucursales agrupadas por
      negocio (incluida tu tienda actual, "negocio de una sucursal").
      Cambiar a "QA Norte" recarga la app y todo (POS, inventario) muestra
      datos de QA Norte (vacíos).
- [ ] Volver a tu tienda original con el selector.

### 1.2 Como businessAdmin (cerrar sesión y entrar con ese usuario)

- [ ] Entra como storeAdmin de "QA Centro" (primera sucursal).
- [ ] El selector muestra **solo** QA Centro y QA Norte (no tu tienda ni otros negocios).
- [ ] Cambiar a QA Norte → la app recarga en QA Norte.
- [ ] Menú **Sucursales** → tabla con ambas sucursales y el total del negocio.
- [ ] /admin → redirige (no es systemAdmin).
- [ ] Seguridad (consola del navegador):
      `fetch('/api/sucursales/activa',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({storeId:'<id de tu tienda original>'})})`
      → **404**.
      `fetch('/api/admin/negocios')` → **403**.

### 1.3 Como storeWorker de QA Centro (si lo creaste)

- [ ] Sin selector ni "Sucursales"; /sucursales redirige a acceso denegado.
- [ ] `fetch('/api/sucursales/resumen')` → 403.

### 1.4 Flag apagado

- [ ] Quitar `MULTI_SUCURSAL` y reiniciar: sin selector, sin "Negocios", sin
      "Sucursales"; /admin → Licencia en solo lectura; el businessAdmin sigue
      operando como storeAdmin de su última sucursal activa.

### 1.5 Limpieza

Los negocios y sucursales de prueba quedan en la BD demo (no hay DELETE de
negocios en la app, a propósito). Para borrarlos hace falta SQL con
confirmación: primero quitar el businessAdmin (desde /admin), luego
`delete from stores where id in (...)` (solo si no tienen ventas ni datos) y
`delete from businesses where id = ...`.

## 2. Desplegar las dos versiones (S2)

| | Versión sin sucursales | Versión con sucursales |
|---|---|---|
| Código | misma rama | misma rama |
| `MULTI_SUCURSAL` | sin definir | `true` |
| Clerk | misma instancia | misma instancia (agregar su dominio en Clerk → Domains / allowed origins) |
| Supabase | `wnxrdbnvreofrrmhcybc` | el mismo |
| Webhook de Clerk | apuntarlo a **uno** de los dos despliegues (el código es el mismo) | — |

Orden recomendado:
1. Merge de `feat/stockCanales` y `feat/sucursales` a `develop`/`main`.
2. Desplegar la versión sin sucursales (reemplaza el código anterior de
   `main`). **Hasta entonces no edites licencias desde el despliegue viejo**
   (escribe directo en la tienda, sin pasar por el negocio).
3. Crear el segundo proyecto de Vercel con `MULTI_SUCURSAL=true` y el mismo
   resto de variables (incluida la misma `ENCRYPTION_KEY`).
4. Repetir la lista §1 contra ese despliegue con usuarios de prueba.

## 3. Límites conocidos (decididos)

- La sucursal activa es por usuario, no por pestaña (dos pestañas comparten).
- Contabilidad, dashboards y reportes existentes son por sucursal activa; la
  vista agregada es la comparación de ventas (`/sucursales`).
- Traspaso de empleados entre sucursales: manual (Usuarios en /admin).
- No hay borrado de negocios ni de sucursales desde la app.
