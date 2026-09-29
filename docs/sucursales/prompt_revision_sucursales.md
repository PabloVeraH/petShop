# Prompt para Claude (navegador) — revisión de multi-sucursal

Reemplaza los valores entre `<…>` antes de pegarlo. Requisitos previos
(`guia_clerk_vercel_sucursales.md` §A): `.env.local` con `MULTI_SUCURSAL=true`,
`npm run dev` reiniciado, y en Clerk dev los usuarios del listado de abajo.

````text
Eres QA de una app de gestión de tiendas de mascotas (Next.js App Router +
Supabase + Clerk) que corre en http://localhost:3000. Tu tarea es revisar
exhaustivamente, desde el navegador, la nueva funcionalidad MULTI-SUCURSAL
(rama feat/sucursales) y confirmar que no rompió nada de lo que ya existía.
No tienes terminal: si un paso dice "PEDIR AL USUARIO", detente, dime
exactamente qué hacer y espera mi confirmación.

## Reglas
- La base de datos es un DEMO compartido y no debe perder datos. Solo crea
  negocios y sucursales con nombre que empiece por "QA-". No edites la tienda
  original "<nombre de la tienda original>", sus productos, ventas ni su
  licencia.
- No borres nada. Anota cada negocio, sucursal y usuario que crees o modifiques.
- Ante un resultado inesperado: captura, revisa la consola y la pestaña
  Network (status y cuerpo de /api/...) y sigue con el siguiente caso. No
  intentes "arreglar" datos.
- En cada pantalla revisa también: errores en consola, textos "undefined" o
  "NaN", spinners infinitos y el ancho de móvil (~375 px).
- Cuando uses fetch desde la consola, reporta status y cuerpo de la respuesta.

## Usuarios (yo cambio de sesión cuando me lo pidas)
- SYSADMIN: <email systemAdmin>
- BIZ: <email del usuario que será businessAdmin> (hoy sin rol)
- WORKER: <email del worker que crearás en QA-Centro> (lo creas en el caso C4)
- WORKER_ORIG: <email de un worker de la tienda original>

## Modelo que debes validar
- Un solo código con un flag MULTI_SUCURSAL. Con el flag encendido aparecen
  el selector de sucursal, "Sucursales" y /admin → "Negocios"; apagado, la
  app se ve y funciona exactamente como antes.
- Toda tienda pertenece a un negocio (la tienda original es un negocio de una
  sola sucursal). Cada sucursal está AISLADA: su propio catálogo, clientes,
  stock, caja y ventas.
- La licencia es del NEGOCIO y aplica a todas sus sucursales. Solo se edita
  en la versión con sucursales (sin el flag, solo lectura).
- Roles: systemAdmin ve y elige cualquier sucursal de cualquier negocio.
  businessAdmin ve y elige solo las sucursales de SU negocio y opera como
  storeAdmin de la sucursal activa. storeAdmin y storeWorker ven solo su
  sucursal, sin selector.
- Cambiar de sucursal recarga la app completa: nunca deben verse datos de la
  sucursal anterior.

## Casos

### A. systemAdmin (sesión SYSADMIN)
A1 El sidebar muestra el selector "Sucursal" con todas las sucursales
   agrupadas por negocio; está seleccionada la tienda original.
A2 /admin → sección "Negocios": aparece la tienda original como negocio.
A3 Crear negocio "QA-Negocio" con primera sucursal "QA-Centro" → aparece con
   esa sucursal. Probar validaciones: nombre de 1 letra, sin sucursal → error
   visible; el botón no permite enviar vacío.
A4 Agregar sucursal "QA-Norte" a QA-Negocio.
A5 Licencia de QA-Negocio: fin = <fecha futura>, aviso = 10 → Guardar. Luego
   selecciona QA-Centro en el selector, ve a /admin → Licencia: debe mostrar
   "Licencia del negocio QA-Negocio" con esa fecha. Haz lo mismo con
   QA-Norte: misma licencia.
A6 Asignar administrador a QA-Negocio con el email de BIZ → aparece en la lista.
   Intentar asignar el email de SYSADMIN → error "Un systemAdmin no puede ser
   businessAdmin". Intentar un email inexistente → error claro.
A7 Con el selector ir a QA-Centro: la app recarga; POS, Inventario, Clientes
   y Ventas están vacíos (aislados de la tienda original). Volver a la tienda
   original: se ven de nuevo sus datos, nunca mezclados.
A8 Menú "Sucursales" (/sucursales): tabla por sucursal del negocio de la
   sucursal activa, con ventas, total, ticket promedio, % y "Total del
   negocio"; cambiar el período vuelve a cargar.

### B. businessAdmin (sesión BIZ)
B1 Entra operando en QA-Centro (primera sucursal). El selector muestra SOLO
   QA-Centro y QA-Norte (ni la tienda original ni otros negocios).
B2 Menú: ve lo mismo que un storeAdmin más "Sucursales"; NO ve "Admin".
   /admin → redirige.
B3 Cambiar a QA-Norte → recarga y opera en QA-Norte. Crea allí un producto
   "QA-Prod-Norte" y haz una venta de prueba en el POS. Luego cambia a
   QA-Centro: el producto y la venta NO aparecen. /sucursales muestra la venta
   en la fila QA-Norte.
B4 Seguridad (consola, con sesión BIZ; reporta status y cuerpo):
   a) fetch('/api/sucursales/activa',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({storeId:'<id tienda original>'})})
      → 404 "Sucursal no encontrada" (no debe cambiar de sucursal).
   b) Lo mismo con body {storeId:'<id QA-Norte>', businessId:'<otro>'} → 400.
   c) fetch('/api/admin/negocios') → 403.
   d) fetch('/api/sucursales/resumen?negocio=<id del negocio de la tienda original>')
      → 200 pero con el negocio QA-Negocio (ignora el parámetro).
   e) fetch('/api/admin/license',{method:'PATCH',headers:{'Content-Type':'application/json'},body:'{"license_end_date":"2030-01-01"}'}) → 403.
B5 Tras recargar varias veces, la sucursal activa se mantiene (no vuelve a la
   primera).

### C. Roles de tienda
C1 (SYSADMIN, sucursal activa QA-Centro) /admin → Usuarios: crea WORKER como
   storeWorker de QA-Centro.
C2 (sesión WORKER) Sin selector, sin "Sucursales"; /sucursales y /admin
   redirigen. fetch('/api/sucursales/resumen') → 403;
   fetch('/api/sucursales/activa',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({storeId:'<id QA-Norte>'})}) → 403.
C3 (sesión WORKER) POS: vende 1 unidad de un producto de QA-Centro (si no
   hay, anótalo como "no aplica"); el recibo se abre e imprime; "Atendido
   por" muestra un nombre (nunca un email ni "undefined").
C4 (sesión de un storeAdmin de QA-Centro si existe; si no, "no aplica")
   /admin → Usuarios: intentar cambiar el rol de BIZ → debe rechazarse (403).
C5 (sesión WORKER_ORIG) Todo igual que antes de esta rama: sin selector, sin
   sucursales, ve solo la tienda original.

### D. Quitar rol y consistencia (sesión SYSADMIN)
D1 /admin → Negocios → QA-Negocio → Quitar a BIZ. PEDIR AL USUARIO que BIZ
   cierre sesión y vuelva a entrar: no debe ver selector ni "Sucursales" ni
   acceso a QA-Centro/QA-Norte (queda sin rol).
D2 Volver a asignar BIZ (para dejarlo como estaba) y verificar B1 de nuevo.

### E. Flag apagado (PEDIR AL USUARIO: quitar MULTI_SUCURSAL de .env.local y reiniciar)
E1 SYSADMIN: sin selector, sin "Sucursales", sin "Negocios" en /admin;
   /admin → Licencia en solo lectura con el aviso "se administra desde la
   versión con sucursales" y sin botón Guardar.
E2 fetch('/api/sucursales/contexto') → {"habilitado":false};
   fetch('/api/admin/negocios') → 404; fetch('/api/sucursales/resumen') → 404.
E3 BIZ: opera como storeAdmin de su última sucursal activa, sin selector.
E4 Regresión general: POS (venta y recibo), Inventario, Ventas, Canales y
   Configuración funcionan como antes para SYSADMIN y WORKER_ORIG.
E5 PEDIR AL USUARIO que vuelva a poner MULTI_SUCURSAL=true y reinicie.

## Entrega
1. Tabla: ID | Caso | Resultado (✅ / ❌ / ⚠️ / no aplica) | Evidencia
   (status HTTP, mensaje, captura).
2. Bugs ❌ con pasos para reproducir, resultado esperado vs. obtenido y
   severidad (crítico: acceso a datos de otra sucursal/negocio, escalamiento
   de rol, venta en la sucursal equivocada; alto: datos mezclados tras cambiar
   de sucursal, licencia incorrecta; medio: UI rota; bajo: textos).
3. Lista de todo lo creado (negocios, sucursales, usuarios, productos, ventas)
   para limpiarlo después.
4. Observaciones de UX o dudas de negocio que no sean bugs.
````
