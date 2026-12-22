# Spec Registry — petShop

Mapa de IDs de test → requisito de negocio. Cada test debe poder trazarse a exactamente un requisito.

---

## Clientes (I-01 a I-15)

| ID | Requisito | Route | Tipo |
|----|-----------|-------|------|
| I-01 | Crear cliente requiere RUT válido | POST /api/clientes | integration |
| I-02 | Crear cliente con RUT duplicado retorna 409 | POST /api/clientes | integration |
| I-03 | GET clientes filtra por store_id (multi-tenant) | GET /api/clientes | integration |
| I-04 | GET cliente por ID retorna 404 si no existe | GET /api/clientes/[id] | integration |
| I-05 | PATCH cliente no modifica campos no enviados | PATCH /api/clientes/[id] | integration |

## Mascotas (I-06 a I-10)

| ID | Requisito | Route | Tipo |
|----|-----------|-------|------|
| I-06 | Crear mascota asocia al cliente correcto | POST /api/mascotas | integration |
| I-07 | GET mascotas filtra por store_id | GET /api/mascotas | integration |
| I-08 | PATCH mascota actualiza peso y alimento habitual | PATCH /api/mascotas/[id] | integration |
| M-21 | POST mascota duplicada (cliente_id + nombre) retorna 409 | POST /api/mascotas | integration |
| M-22 | POST mascota con nombre que difiere solo en mayúsculas/minúsculas retorna 409 (case-insensitive) | POST /api/mascotas | integration |
| M-23 | PATCH mascota renombrada a nombre ya existente retorna 409 (case-insensitive) | PATCH /api/mascotas/[id] | integration |
| M-24 | PATCH mascota sin nombre en body no verifica duplicados (cambia solo gramos_porcion/veces_dia) | PATCH /api/mascotas/[id] | integration |

## Ventas — POS (I-34 a I-59)

| ID | Requisito | Route | Tipo |
|----|-----------|-------|------|
| I-34 | POST venta reduce stock de cada producto | POST /api/ventas | integration |
| I-35 | Venta con cliente actualiza fidelización | POST /api/ventas | integration |
| I-36 | Venta sin items retorna 400 | POST /api/ventas | integration |
| I-37 | Venta con producto sin stock retorna 409 | POST /api/ventas | integration |
| I-38 | Anular venta restaura stock | PATCH /api/ventas/[id] | integration |
| I-319 | **RETIRADO** (migración 053) — probaba manejo de error de un `.update()` de JS que ya no existe; cualquier error dentro de `anular_venta_tx` ahora hace ROLLBACK automático y se mapea a 500 genérico (ver I-412). | PATCH /api/ventas/[id] | — |
| I-320 | GET saldo a favor con error real de DB retorna 500 en vez de 0 silencioso | GET /api/saldos-a-favor | integration |
| I-411 | REGRESIÓN: anular venta ya anulada retorna 409 — cubre tanto doble clic secuencial como anulación concurrente (reclamo atómico de `anular_venta_tx`, verificado contra la función real: la segunda llamada para la misma venta falla con "La venta ya está anulada") | PATCH /api/ventas/[id] | integration |
| I-412 | Anular venta ante error inesperado del RPC retorna 500 (rollback automático de la transacción, sin estado parcial) | PATCH /api/ventas/[id] | integration |
| I-437 | REGRESIÓN (ticket Trello 6a5f9ad3fbf979e68251d40e): anular venta pagada 100% con NC usa lineasAnulacionVentaConNc — reverso acredita Saldos a Favor, NO Caja/Banco (antes acreditaba el total a Banco: activo inflado, posible saldo negativo) | PATCH /api/ventas/[id] | integration |
| I-438 | Misma regresión, variante mixta: reverso acredita Saldos a Favor por el monto NC y Banco solo por el resto pagado con tarjeta | PATCH /api/ventas/[id] | integration |
| I-438b | Contracara: venta sin pagos de crédito sigue usando lineasAnulacionVentaCanal (el lookup de pagos no altera el flujo normal) | PATCH /api/ventas/[id] | integration |
| I-493 | REGRESIÓN (ticket Trello 6a77e779358cdccca29dc3e3, hallazgo extendido durante esa revisión): anulación con costo agenda el asiento (reverso ingreso + reverso COGS) con after() de next/server — mismo patrón de doble crearAsiento() secuencial que causó el ticket, ahora protegido en la anulación de venta | PATCH /api/ventas/[id] | integration |
| I-494 | REGRESIÓN (ticket Trello 6a77e779e5698ef7e7e3afda): asiento COGS huérfano (en journal_entries sin filas en journal_detail) NO excluye el COGS de la venta activa — el Estado de Resultado lo calcula desde ground truth (venta_items join productos.costo neteado de nota_credito_items restituir_stock=true) en vez de depender del fallback de asientos | GET /api/contabilidad/estado-resultado | integration |
| I-495 | REGRESIÓN (mismo ticket): devolución con restitución de stock descuenta el COGS ground truth de la venta asociada (netting) | GET /api/contabilidad/estado-resultado | integration |
| I-496 | REGRESIÓN (mismo ticket): devolución SIN restitución de stock NO descuenta el COGS ground truth | GET /api/contabilidad/estado-resultado | integration |
| I-497 | REGRESIÓN (mismo ticket): devoluciones mayores que ventas → COGS neto negativo sin clamp a 0 (el netting correcto debe mantenerse) | GET /api/contabilidad/estado-resultado | integration |
| I-498 | REGRESIÓN (hallazgo durante revisión del fix de COGS ground truth): NC cuya VENTA está anulada NO netea el COGS ground truth — la query de NCs filtra por `ventas.estado != 'anulada'` (join), no por estado de la NC (una NC 'usada' de venta anulada quedaría 'usada'); sin el filtro, la venta anulada se excluía del COGS pero su NC seguía restando costo | GET /api/contabilidad/estado-resultado | integration |
| I-499 | REGRESIÓN (contracara): el filtro de venta anulada en NCs no rompe el netting legítimo de devoluciones de ventas ACTIVAS (I-495 sigue verde con el filtro presente) | GET /api/contabilidad/estado-resultado | integration |
| I-45 | Venta granel valida peso en gramos | POST /api/ventas | integration |
| I-46 | Venta granel guarda es_granel=true en venta_item | POST /api/ventas | integration |

## Pagos (I-60 a I-70)

| ID | Requisito | Route | Tipo |
|----|-----------|-------|------|
| I-60 | Pago con NC válida descuenta del monto total | POST /api/pagos | integration |
| I-61 | Pago con NC vencida retorna 410 | POST /api/pagos | integration |
| I-62 | Pago con saldo a favor descuenta correctamente | POST /api/pagos | integration |
| I-317 | Pago con error de DB en pagos query retorna 500 en vez de éxito silencioso | POST /api/pagos | integration |
| I-318 | Pago con error de DB al actualizar venta retorna 500 en vez de éxito silencioso | POST /api/pagos | integration |

## Inventario (I-71 a I-90)

| ID | Requisito | Route | Tipo |
|----|-----------|-------|------|
| I-71 | GET inventario filtra por store_id | GET /api/productos | integration |
| I-72 | POST producto valida precio > 0 | POST /api/productos | integration |
| I-73 | PATCH producto lot-tracked permite PATCH sin cambio de stock | PATCH /api/productos/[id] | integration |
| I-74 | DELETE producto no elimina si tiene ventas | DELETE /api/productos/[id] | integration |
| I-75 | Import masivo limita a 500 filas | POST /api/inventario/import | integration |
| I-431 | Error en update del producto retorna 500 (ej: error de DB simulado) | PATCH /api/inventario/[id] | integration |
| I-54 | REGRESIÓN (ticket Trello 6a5f9a8c29a2a067617111f7): salida con cantidad mayor al stock → 422, sin UPDATE ni movimiento en stock_movements (antes: stock clampeado a 0 pero movimiento registrado completo → inconsistencia historial/stock) | PATCH /api/inventario/[id] | integration |
| I-436 | Frontera: salida con cantidad igual al stock → 200, stock queda en 0 y movimiento registra la salida completa (no sobre-bloquear) | PATCH /api/inventario/[id] | integration |
| I-500 | REGRESIÓN (ticket Trello 6a77e8454f3227d6d4a42437): entrada bloqueada con 409 en productos con lotes activos — no existe "lote sin vencimiento" en el schema (fecha_vencimiento NOT NULL), así que no se puede generar un lote automáticamente; el error dirige al panel "Lotes" | PATCH /api/inventario/[id] | integration |
| I-501 | REGRESIÓN (mismo ticket): salida en producto con lotes activos usa deducir_stock_fifo() (misma función que las ventas) en vez de escribir productos.stock directo — mantiene lotes_producto y productos.stock sincronizados vía el trigger sync_stock_on_lote | PATCH /api/inventario/[id] | integration |
| I-502 | REGRESIÓN (mismo ticket): salida con lotes activos y stock FIFO vigente insuficiente → 422 con el mensaje de deducir_stock_fifo (fuente de verdad real, excluye lotes vencidos que productos.stock sí cuenta) | PATCH /api/inventario/[id] | integration |
| I-503 | REGRESIÓN (mismo ticket): error genérico (no de stock insuficiente) del RPC deducir_stock_fifo → 500 | PATCH /api/inventario/[id] | integration |

## Settings (I-87 a I-99, I-414 a I-416)

| ID | Requisito | Route | Tipo |
|----|-----------|-------|------|
| I-87 | GET enmascara whatsapp_access_token | GET /api/settings | integration |
| I-88 | PATCH no acepta campos no permitidos (mass assignment) | PATCH /api/settings | integration |
| I-89 | PATCH con placeholder de token no actualiza DB | PATCH /api/settings | integration |
| I-93 | GET incluye fidelizacion_niveles del store | GET /api/settings | integration |
| I-94 | GET devuelve campo direccion con coordenadas | GET /api/settings | integration |
| I-414 | GET incluye license_start_date, license_end_date y license_warning_days | GET /api/settings | integration |
| I-415 | GET retorna null en license fields cuando no hay licencia configurada | GET /api/settings | integration |
| I-416 | GET retorna licencia con fecha vencida | GET /api/settings | integration |
| C-42 | REGRESIÓN: sección WhatsApp — Access Token tiene autoComplete="new-password"; Phone Number ID y Verify Token tienen autoComplete="off" — evita que el navegador ofrezca autocompletar con credenciales guardadas de otro contexto | SettingsPage | component |
| C-43 | Tab Sesiones muestra IP y User-Agent cuando están presentes en datos | AuditoriaCard | component |
| C-44 | REGRESIÓN: inline edit (✏) en UsuariosCard — inputs email y nombre tienen autoComplete="off" — mismo defecto que C-41: el navegador ofrecía autocompletar con credenciales guardadas del admin logueado al editar datos de OTRA persona | UsuariosCard | component |
| C-45 | Sección Licencia visible con fechas y estado Activa | SettingsPage | component |
| C-46 | Sin fechas configuradas muestra "Sin configurar" | SettingsPage | component |
| C-47 | Licencia vencida muestra "VENCIDA" | SettingsPage | component |
| C-48 | systemAdmin ve enlace a /admin para gestionar licencia | SettingsPage | component |
| C-49 | storeAdmin NO ve enlace a /admin | SettingsPage | component |
| C-50 | ClerkDevWarning con clave pk_test_ muestra advertencia de modo desarrollo | ClerkDevWarning | component |
| C-51 | ClerkDevWarning con clave pk_live_ NO muestra advertencia | ClerkDevWarning | component |
| C-52 | ClerkDevWarning con publishableKey vacío NO muestra advertencia | ClerkDevWarning | component |
| C-53 | ClerkDevWarning con clave test_ (legacy) muestra advertencia de modo desarrollo | ClerkDevWarning | component |
| C-54 | REGRESIÓN (ticket 6a76c861779de90209ed8ba3): crear usuario con email duplicado muestra el mensaje claro del backend ("Ya existe un usuario con este email") en pantalla, sin exponer "Clerk" — la UI no silencia ni transforma el error de la API | UsuariosCard | component |
| C-68 | REGRESIÓN: `GET /api/admin/users` con error (403/500) o respuesta que no es lista muestra el mensaje en pantalla (`role="alert"`) en vez de romper con "users.map is not a function" | UsuariosCard | component |
| C-55 | REGRESIÓN (ticket 6a76c9994e8b17f267f71641): el dropdown de eventos de Sesiones de usuarios NO ofrece session.ended (evento que nunca se registra; el sign-out real llega como session.removed) — solo session.created y session.removed | AuditoriaCard | component |
| C-56 | REGRESIÓN (ticket 6a76ccfa629628db21ebbe60): HoverPrefetchLink renderiza un link con prefetch=false al montar (no dispara prefetch RSC en viewport) y activa el prefetch (prefetch=null, comportamiento por defecto) solo tras mouseEnter — evita la ráfaga de peticiones de precarga que saturaba el servidor | HoverPrefetchLink | component |
| C-57 | REGRESIÓN (ticket 6a76ccfa629628db21ebbe60): UltimasVentas renderiza vacío/sin datos y lista de ventas, y su link a /sales/[id] nace con prefetch=false y se activa solo tras mouseEnter | UltimasVentas | component |
| AL-05 | REGRESIÓN (ticket 6a76ccfa629628db21ebbe60): los links del sidebar nacen con prefetch=false y se activan solo tras mouseEnter — cada `<Link>` visible disparaba un prefetch RSC en producción; con 14 rutas el sidebar generaba decenas de peticiones simultáneas (503 intermitentes) | AppLayout | component |
| C-58 | REGRESIÓN (revisión del ticket 6a76ccfa629628db21ebbe60, mismo patrón sin corregir en otro widget): SugerenciasRecompra renderiza un `<Link href="/purchases">` por cada sugerencia dentro de `data.map()` — nace con prefetch=false y se activa solo tras mouseEnter | SugerenciasRecompra | component |
| C-59 | Tab "Errores de sistema" con 0 registros muestra la grilla vacía "Mostrando 1-0 de 0 registros" y sus columnas (Severidad, Endpoint) — síntoma del ticket 6a77eec7a32c85d594ee7a62; una vez que el backend registra 500 reales (withErrorLogging) estos aparecen como filas en esta grilla | AuditoriaCard | component |
| C-60 | REGRESIÓN (ticket 6a77ef3a0ed45ac54505c62a): fechas de licencia de Settings se muestran SIN desfase de 1 día (01-05-2026 y 31-12-2026 con los valores reales del repro, no 30-04-2026/30-12-2026) | SettingsPage | component |

## LicenciaCard (C-61 a C-64)

REGRESIÓN del mismo ticket 6a77ef3a0ed45ac54505c62a (parseo UTC de fechas "YYYY-MM-DD" → 1 día de desfase en América/Santiago). `LicenciaCard` (Admin > Licencia) parseaba `license_end_date` con `new Date(...)` (medianoche UTC); con `parseDateOnlyLocal` la preview y los inputs usan la fecha almacenada.

| ID | Requisito | Componente | Tipo |
|----|-----------|------------|------|
| C-61 | preview del banner usa la fecha almacenada sin desfase (fin 2026-05-01 − 7d = 24-04-2026, no 23-04-2026) | LicenciaCard | component |
| C-62 | inputs de fecha muestran el valor almacenado (2026-05-01 y 2026-12-31) | LicenciaCard | component |
| C-63 | status.isAutoBlocked → muestra VENCIDA | LicenciaCard | component |
| C-64 | sin license_end_date → muestra "Sin configurar" | LicenciaCard | component |

## SearchProductos — miniatura de producto (C-65 a C-67)

Foto de producto (docs/product-images.md) visible en el buscador del POS, no en el carrito (Carrito.tsx sin cambios).

| ID | Requisito | Componente | Tipo |
|----|-----------|------------|------|
| C-65 | producto con imagen_url renderiza la miniatura (URL achicada por Cloudflare, `urlMiniatura`) con src y alt correctos | SearchProductos | component |
| C-66 | producto sin imagen_url NO renderiza `<img>` — muestra el placeholder | SearchProductos | component |
| C-67 | error al cargar la miniatura y luego la foto original (URL rota en R2) reemplaza el `<img>` por el placeholder | SearchProductos | component |
| C-124 | error de la miniatura de Cloudflare (zona sin transformaciones o cuota agotada) cae a la foto original | SearchProductos | component |

## Notas de Crédito (I-100 a I-115)

| ID | Requisito | Route | Tipo |
|----|-----------|-------|------|
| I-100 | POST NC valida que item pertenezca a la venta | POST /api/notas-credito | integration |
| I-101 | POST NC no permite devolver más unidades que las vendidas | POST /api/notas-credito | integration |
| I-102 | POST NC con saldo_a_favor actualiza tabla saldos_a_favor | POST /api/notas-credito | integration |
| I-103 | POST NC con restituir_stock=true incrementa stock del producto | POST /api/notas-credito | integration |
| I-109 | POST NC con descuento 10% devuelve monto proporcional (2×1000×0.9=1800) | POST /api/notas-credito | integration |
| I-110 | POST NC con descuento 0% usa precio original completo | POST /api/notas-credito | integration |

## Contabilidad (I-116 a I-140)

| ID | Requisito | Route | Tipo |
|----|-----------|-------|------|
| I-116 | Asiento de venta POS tiene débito en Caja y crédito en Ventas | POST /api/ventas | unit |
| I-117 | Asiento de NC tiene débito en Ventas y crédito en Caja | POST /api/notas-credito | unit |
| I-118 | Todos los montos CLP son pesos enteros (sin centavos) | múltiples | unit |
| I-119 | Cierre de mes genera balance con todas las cuentas | POST /api/contabilidad/cierre | integration |
| I-315 | REGRESIÓN: verificación de duplicados de cierre usa select+array en vez de .single() para evitar que PGRST116 permita un segundo cierre | POST /api/contabilidad/cierre-mes | integration |
| I-323 | crearAsiento retorna null durante COGS y existe cierre concurrente → 409 | POST /api/contabilidad/cierre-mes | integration |
| I-324 | crearAsiento retorna null durante COGS sin cierre concurrente → 500 | POST /api/contabilidad/cierre-mes | integration |
| I-328 a I-336 | **RETIRADOS** (migración 053) — probaban la lógica de reversión NC-aware (stock/fidelización/saldo) vía mocks de `.from()`; esa lógica se movió a la función transaccional `anular_venta_tx` y dejaron de ejercitar código de la ruta. Verificados directamente contra la función real en Supabase (transacción con ROLLBACK) — ver AGENTS.md §22.5 y el commit de la revisión. **Nota:** I-330 a I-333 NO se reutilizan como IDs nuevos para evitar colisión con este rango retirado — ver I-346 a I-349. | PATCH /api/ventas/[id] | — |
| I-340 | Preview retorna 401 sin autenticación | GET /api/contabilidad/cierre-mes/preview | integration |
| I-341 | Preview retorna 400 con parámetros inválidos (falta mes, falta año, mes fuera de rango) | GET /api/contabilidad/cierre-mes/preview | integration |
| I-342 | Preview retorna datos del período sin crear asientos | GET /api/contabilidad/cierre-mes/preview | integration |
| I-343 | Preview calcula cogs_estimado desde las ventas activas del período (productos.costo) menos devoluciones restituidas, **excluyendo las que ya tienen asiento COGS propio** (patrón "solo faltantes", igual a /api/contabilidad/backfill) — fix ticket Trello 6a77ec78ad60d990e448439e (antes usaba débito a Inventario de asientos COMPRA) | GET /api/contabilidad/cierre-mes/preview | integration |
| I-344 | Preview detecta período ya cerrado (ya_tiene_cierre=true) | GET /api/contabilidad/cierre-mes/preview | integration |
| I-345 | Preview no produce efectos secundarios (no INSERT/UPDATE/DELETE) | GET /api/contabilidad/cierre-mes/preview | integration |
| I-346 | POST cierre-mes crea respaldo en cierre_mes_backups antes de ejecutar (renumerado desde I-330 — ver nota en I-328 a I-336) | POST /api/contabilidad/cierre-mes | integration |
| I-347 | POST cierre-mes NO crea respaldo cuando calcular_costo_venta=false (renumerado desde I-331) | POST /api/contabilidad/cierre-mes | integration |
| I-348 | POST cierre-mes NO crea respaldo cuando cogs_estimado=0 (renumerado desde I-332) | POST /api/contabilidad/cierre-mes | integration |
| I-349 | Respaldo incluye snapshot del período y totales antes del cierre (renumerado desde I-333) | POST /api/contabilidad/cierre-mes | integration |
| I-350 | REGRESIÓN: POST cierre-mes retorna 403 cuando el usuario no es storeAdmin ni systemAdmin (Cierre de Mes es irreversible — faltaba requireStoreAdmin) | POST /api/contabilidad/cierre-mes | integration |
| I-351 | REGRESIÓN: preview retorna 403 cuando el usuario no es storeAdmin ni systemAdmin | GET /api/contabilidad/cierre-mes/preview | integration |
| I-352 | Preview detecta período desbalanceado | GET /api/contabilidad/cierre-mes/preview | integration |
| I-353 | Preview reporta cogs_estimado=0 cuando no hay ventas activas en el período | GET /api/contabilidad/cierre-mes/preview | integration |
| I-354 | Preview calcula correctamente febrero bisiesto (2024) | GET /api/contabilidad/cierre-mes/preview | integration |
| I-355 | Preview calcula correctamente febrero no bisiesto (2026) | GET /api/contabilidad/cierre-mes/preview | integration |
| I-356 | REGRESIÓN: si el insert del respaldo falla, POST cierre-mes aborta con 500 ANTES de crear el asiento irreversible (fail-closed, no fail-open) | POST /api/contabilidad/cierre-mes | integration |
| I-357 | Preview excluye ventas anuladas y ventas cuya devolución cubre todo el COGS (cogs_estimado=0) — parte del fix ticket Trello 6a77ec78ad60d990e448439e | GET /api/contabilidad/cierre-mes/preview | integration |
| I-490 | REGRESIÓN (ticket Trello 6a77ec78ad60d990e448439e): Preview excluye del cogs_estimado toda venta que YA tiene su propio asiento COGS (inventario perpetuo — POST /api/ventas ya lo registró); cubre gap parcial (una venta con COGS, otra sin) y gap nulo (todas con COGS → cogs_estimado=0). Protege contra duplicar el COGS ya contabilizado, causa raíz del asiento 230 corregido en producción vía reversión (asiento 232) | GET /api/contabilidad/cierre-mes/preview | integration |
| I-491 | REGRESIÓN (ticket Trello 6a77e779358cdccca29dc3e3): venta pagada 100% con Nota de Crédito genera asiento de ingreso Y asiento COGS; el bloque contable se agenda con after() de next/server (no un IIFE fire-and-forget que en serverless podía quedar congelado entre ambos asientos — venta NC real quedó ~11 min con ingreso sin COGS) | POST /api/ventas | integration |
| BP-PDF-01 | Balance PDF retorna 401 sin autenticación | GET /api/contabilidad/balance-prueba/pdf | integration |
| BP-PDF-02 | Balance PDF retorna HTML con título y empresa | GET /api/contabilidad/balance-prueba/pdf | integration |
| BP-PDF-03 | Balance PDF incluye cuentas contables en HTML | GET /api/contabilidad/balance-prueba/pdf | integration |
| BP-PDF-04 | Balance PDF Content-Type es text/html | GET /api/contabilidad/balance-prueba/pdf | integration |
| ER-PDF-01 | Estado Resultado PDF retorna 401 sin autenticación | GET /api/contabilidad/estado-resultado/pdf | integration |
| ER-PDF-02 | Estado Resultado PDF retorna HTML con título y empresa | GET /api/contabilidad/estado-resultado/pdf | integration |
| ER-PDF-03 | Estado Resultado PDF incluye ingresos y gastos en HTML | GET /api/contabilidad/estado-resultado/pdf | integration |
| ER-PDF-04 | Estado Resultado PDF Content-Type es text/html | GET /api/contabilidad/estado-resultado/pdf | integration |
| I-400 | Backfill crea asiento de ingreso + COGS para venta sin ningún asiento | POST /api/contabilidad/backfill | integration |
| I-401 | REGRESIÓN: backfill crea asiento de ingreso faltante cuando venta solo tiene COGS (antes saltaba porque COGS y VENTA comparten tipo_movimiento="VENTA") | POST /api/contabilidad/backfill | integration |
| I-402 | Backfill crea COGS faltante cuando venta solo tiene asiento de ingreso | POST /api/contabilidad/backfill | integration |
| I-403 | Backfill salta venta que tiene ambos asientos (ingreso + COGS) | POST /api/contabilidad/backfill | integration |
| I-404 | Backfill no crea COGS si costoTotal=0 | POST /api/contabilidad/backfill | integration |
| I-413 | REGRESIÓN: backfill de ventas excluye estado='anulada' (`.neq("estado","anulada")`) — una venta anulada sin asiento de ingreso original no debe recibir uno nuevo (ingreso fantasma) | POST /api/contabilidad/backfill | integration |
| I-419 | REGRESIÓN: backfill retorna 401 si no hay sesión | POST /api/contabilidad/backfill | integration |
| I-420 | REGRESIÓN: backfill retorna 403 si el usuario no es storeAdmin ni systemAdmin — sin requireStoreAdmin cualquier storeWorker autenticado puede generar asientos | POST /api/contabilidad/backfill | integration |
| I-421 | REGRESIÓN: backfill registra en logAudit action BACKFILL con ipAddress/userAgent extraídos del request (faltaba en el commit que agregó el logAudit) | POST /api/contabilidad/backfill | integration |
| I-422 | REGRESIÓN: OC con subtotal=0 reporta "precio no definido" en detalle_errores (antes solo mostraba el código de OC sin motivo) | POST /api/contabilidad/backfill | integration |
| I-423 | REGRESIÓN: OC con subtotal válido pero crearAsiento falla reporta "error al crear asiento contable" (antes solo mostraba el código de OC) | POST /api/contabilidad/backfill | integration |
| I-424 | REGRESIÓN: la consulta de órdenes de compra para backfill excluye estado='cancelada' (una OC cancelada nunca fue recibida, subtotal/total quedan NULL para siempre — sin este filtro se reportaba como error "precio no definido" en vez de omitirse) | POST /api/contabilidad/backfill | integration |
| I-429 | REGRESIÓN (ticket Trello 6a5e9486a242880262f9556f): Balance de Comprobación resuelve tipo SALDOS_FAVOR desde CUENTAS (PASIVO) aunque journal_detail tenga ACTIVO almacenado — cubre reclasificación retroactiva | GET /api/contabilidad/balance-prueba | integration |
| I-430 | Balance de Comprobación retorna 401 si no autenticado | GET /api/contabilidad/balance-prueba | integration |
| I-432 | REGRESIÓN (ticket Trello 6a5e9533c7978fcb117449d7): Backfill solo procesa OC 'recibida' — pendiente/enviada sin precio no generan error 'precio no definido' (ruido/falsa alarma) | POST /api/contabilidad/backfill | integration |
| I-433 | REGRESIÓN (ticket Trello 6a5e96c9b7ce6c36cc926e1b): Predicción 7 días usa promedio del período COMPLETO (incluye días sin ventas), no solo días CON ventas — ventas esporádicas inflaban la proyección ~3-6x | GET /api/reports | integration |
| I-434 | Predicción 7 días con ventas en todos los días del período calcula correctamente (regresión: caso normal no se rompe) | GET /api/reports | integration |
| I-435 | Predicción retorna null cuando hay menos de 10 transacciones (umbral mínimo) | GET /api/reports | integration |
| I-475 | REGRESIÓN (revisión plan_valorServicio.md): venta_items de servicio (producto_id NULL, migración 068) se excluyen de topProductos — sin el filtro, todas las líneas de servicio colapsaban en una entrada falsa "Producto" mezclando revenue de servicios distintos | GET /api/reports | integration |
| I-476 | REGRESIÓN (ticket 6a76c8c5946f3e4288a6176d): contraseña comprometida (form_password_pwned, HIBP) NO se trata como "email ya existe" — devuelve 422 con el mensaje real de Clerk, no un 409 engañoso de email duplicado | POST /api/admin/users/create | integration |
| I-477 | form_identifier_exists con usuario recuperado de Clerk → prosigue actualizando metadata del usuario existente (200 ok:true) | POST /api/admin/users/create | integration |
| I-478 | REGRESIÓN (ticket 6a76c861779de90209ed8ba3): form_identifier_exists sin usuario recuperable → 409 con mensaje claro "Ya existe un usuario con este email" (antes exponía "Clerk") | POST /api/admin/users/create | integration |
| I-479 | Creación de usuario exitosa → 200 ok:true con metadata de storeWorker y store_id de la tienda del admin | POST /api/admin/users/create | integration |
| I-480 | No autenticado → 403 | POST /api/admin/users/create | integration |
| I-481 | storeAdmin intentando crear systemAdmin → 403 | POST /api/admin/users/create | integration |
| I-482 | systemAdmin crea usuario para una tienda arbitraria (storeId del body honrado — a diferencia de storeAdmin) → 200 | POST /api/admin/users/create | integration |
| I-483 | Aislamiento de tenant: storeAdmin con storeId de otra tienda en el body → se ignora, el usuario se crea en la tienda del admin autenticado (no IDOR) | POST /api/admin/users/create | integration |
| I-484 | systemAdmin crea rol de tienda sin storeId → 400 "storeId requerido", nunca llega a Clerk | POST /api/admin/users/create | integration |
| I-485 | REGRESIÓN (ticket Trello 6a76cc3f6fc812dda0a2ce43): fallo del RPC crear_nota_credito_tx por restitución de stock (SQLSTATE 42703 "record "v_item" has no field "item"", corregido en migración 070) → 500 con el mensaje del RPC propagado al frontend para que el modal lo muestre | POST /api/notas-credito | integration |
| I-509 | REGRESIÓN (ticket Trello 6a77e9d5cc6b547f60e1799b): el ajuste de fidelización por devolución (total_historico Y frecuencia_compras) vive dentro del RPC atómico crear_nota_credito_tx — la ruta es un wrapper delgado: una sola llamada RPC y CERO consultas a fidelizacion. Mover esa lógica a JS (SELECT+UPDATE secuenciales) rompería la atomicidad (mismo anti-patrón de §23.6) | POST /api/notas-credito | integration |
| I-486 | REGRESIÓN (ticket 6a76c861779de90209ed8ba3): email existente en Clerk sin usuario recuperable → además del 409 claro, se loguea vía logError (errorCode CLERK_EMAIL_TAKEN_UNRESOLVABLE, severity WARNING, email en contexto) para revisión técnica del desface | POST /api/admin/users/create | integration |
| I-487 | REGRESIÓN (revisión del ticket 6a76c861779de90209ed8ba3, mismo defecto en otro punto del archivo): error de Clerk sin longMessage ni message (fallback defensivo) → 422 con mensaje genérico "Error al crear el usuario", sin nombrar Clerk | POST /api/admin/users/create | integration |
| I-842 | REGRESIÓN (mascotaspetshop, 2026-11-13): crear un systemAdmin desde /admin guardaba la cuenta sin store_id (ni Clerk ni clerk_users) y no aparecía en el listado filtrado por tienda; ahora el alta escribe storeId en publicMetadata y store_id en clerk_users (2a699a7 solo cubrió el PATCH) | POST /api/admin/users/create | integration |
| I-843 | systemAdmin sin storeId en el body → 400 "storeId requerido", nunca llega a Clerk (todo alta exige tienda, cierra I-842 en la API) | POST /api/admin/users/create | integration |
| I-844 | GET /api/productos con búsqueda incluye agotados (con stock primero, orden stock desc); sin búsqueda solo stock > 0 | GET /api/productos | integration |
| I-845…847 | GET /api/reports: metodosVentas (la mixta cuenta una vez en cada método; metodos sin cambios) y topProductos[].ventas (ventas distintas, servicios fuera); con canal/vendedor las líneas se piden solo de las ventas filtradas de la tienda; storeWorker con vendedor → 403 | GET /api/reports | integration |
| I-848 | GET /api/dashboard: Top 5 productos hoy cuenta sacos/unidades (granel = gramos / peso del saco, 2 decimales), servicios fuera, orden por esa cantidad | GET /api/dashboard | integration |
| I-849 | GET /api/tienda/nombre: pedidos_canales = algún canal de pedidos activo de la tienda (Instagram e integración pendiente no cuentan); error al leer canal_config → true | GET /api/tienda/nombre | integration |
| I-488 | Filtro event_type=session.removed (evento real de sign-out) → 200 con filtro aplicado | GET /api/user-sessions | integration |
| I-489 | REGRESIÓN (ticket 6a76c9994e8b17f267f71641): event_type=session.ended (evento que nunca se registra en esta instancia) → 400 rechazado por validación | GET /api/user-sessions | integration |
| I-NCC-01 | lineasNotaCreditoCOGS genera asiento balanceado (débito = crédito = costo) | lib/contabilidad/generador-asientos | unit |
| I-NCC-02 | lineasNotaCreditoCOGS debita INVENTARIO (reincorporación al stock) | lib/contabilidad/generador-asientos | unit |
| I-NCC-03 | lineasNotaCreditoCOGS acredita COGS (reverso del gasto) | lib/contabilidad/generador-asientos | unit |
| I-NCC-04 | lineasNotaCreditoCOGS es el inverso exacto de lineasVentaCOGS | lib/contabilidad/generador-asientos | unit |
| I-NCC-05 | lineasNotaCreditoCOGS con costo cero genera líneas en 0 | lib/contabilidad/generador-asientos | unit |
| I-NCC-INT-01 | REGRESIÓN: devolución con restituirStock=true y costo definido crea también el reverso de COGS (Dr Inventario / Cr COGS por cantidad × costo) | POST /api/notas-credito | integration |
| I-492 | REGRESIÓN (ticket Trello 6a77e779358cdccca29dc3e3, hallazgo extendido durante esa revisión): NC con costo agenda el asiento (ingreso + reverso COGS) con after() de next/server — mismo patrón de doble crearAsiento() secuencial que causó el ticket, ahora protegido en notas-credito | POST /api/notas-credito | integration |
| I-NCC-INT-02 | Devolución con restituirStock=false NO crea reverso de COGS (solo ingreso) — mismo criterio que anular_venta_tx | POST /api/notas-credito | integration |
| I-NCC-INT-03 | Devolución de producto sin costo definido NO crea reverso de COGS | POST /api/notas-credito | integration |
| I-NCC-BF-01 | Backfill NC: sin ningún asiento → crea ingreso + reverso de COGS | POST /api/contabilidad/backfill | integration |
| I-NCC-BF-02 | Backfill NC: con ingreso pero sin COGS → crea solo el reverso de COGS (detecta por descripción "Reverso COGS%") | POST /api/contabilidad/backfill | integration |
| I-NCC-BF-03 | Backfill NC: con ambos asientos → no crea nada (idempotente) | POST /api/contabilidad/backfill | integration |
| I-NCC-BF-04 | Backfill NC: sin ítems con restituir_stock=true → no crea reverso de COGS | POST /api/contabilidad/backfill | integration |
| I-BF-01 | Backfill: cuenta por pagar pagada sin asiento → crea PAGO_PROVEEDOR (fecha updated_at, Caja si efectivo), filtrado por store_id | POST /api/contabilidad/backfill | integration |
| I-BF-02 | Backfill: cuenta pagada con su asiento PAGO_PROVEEDOR → no crea nada (idempotente) | POST /api/contabilidad/backfill | integration |
| I-BF-03 | Backfill: liquidación de canal sin journal_entry_id ni asiento → crea LIQUIDACION_CANAL y la vincula (id + store_id) | POST /api/contabilidad/backfill | integration |
| I-BF-04 | Backfill: liquidación con asiento existente sin vincular → solo vincula, sin duplicar | POST /api/contabilidad/backfill | integration |
| I-BF-05 | Backfill: asiento de liquidación falla o canal sin cuenta → error, sin vincular | POST /api/contabilidad/backfill | integration |

## Balance HTML (BP-01 a BP-12)

| ID | Requisito | Route | Tipo |
|----|-----------|-------|------|
| BP-01 | generarHtmlBalancePrueba retorna HTML válido | lib/contabilidad/html-balance-prueba | unit |
| BP-02 | Incluye nombre de empresa y RUT | lib/contabilidad/html-balance-prueba | unit |
| BP-03 | Incluye título "Balance de Comprobación" | lib/contabilidad/html-balance-prueba | unit |
| BP-04 | Incluye período y fecha | lib/contabilidad/html-balance-prueba | unit |
| BP-05 | Incluye todas las cuentas con código, nombre, tipo, montos | lib/contabilidad/html-balance-prueba | unit |
| BP-06 | Montos formateados en CLP ($ xxx.xxx) | lib/contabilidad/html-balance-prueba | unit |
| BP-07 | Mensaje cuando no hay cuentas | lib/contabilidad/html-balance-prueba | unit |
| BP-08 | Botón de impresión y CSS @media print | lib/contabilidad/html-balance-prueba | unit |
| BP-09 | Indicador descuadrado cuando no balancea | lib/contabilidad/html-balance-prueba | unit |
| BP-10 | Indicador balanceado cuando Dr = Cr | lib/contabilidad/html-balance-prueba | unit |
| BP-11 | Empresa sin RUT muestra guión | lib/contabilidad/html-balance-prueba | unit |
| BP-12 | Incluye totales en el pie | lib/contabilidad/html-balance-prueba | unit |

## Estado Resultado HTML (ER-01 a ER-11)

| ID | Requisito | Route | Tipo |
|----|-----------|-------|------|
| ER-01 | generarHtmlEstadoResultado retorna HTML válido | lib/contabilidad/html-estado-resultado | unit |
| ER-02 | Incluye nombre de empresa y RUT | lib/contabilidad/html-estado-resultado | unit |
| ER-03 | Incluye título "Estado de Resultado" | lib/contabilidad/html-estado-resultado | unit |
| ER-04 | Incluye período | lib/contabilidad/html-estado-resultado | unit |
| ER-05 | Incluye ingresos, gastos y utilidad | lib/contabilidad/html-estado-resultado | unit |
| ER-06 | Montos formateados en CLP | lib/contabilidad/html-estado-resultado | unit |
| ER-07 | Utilidad positiva muestra "UTILIDAD NETA" en verde | lib/contabilidad/html-estado-resultado | unit |
| ER-08 | Pérdida muestra "PÉRDIDA" en rojo | lib/contabilidad/html-estado-resultado | unit |
| ER-09 | No muestra línea de devoluciones si es cero | lib/contabilidad/html-estado-resultado | unit |
| ER-10 | Botón de impresión y CSS @media print | lib/contabilidad/html-estado-resultado | unit |
| ER-11 | Empresa sin RUT muestra guión | lib/contabilidad/html-estado-resultado | unit |

## Fidelización (I-141 a I-150)

| ID | Requisito | Route | Tipo |
|----|-----------|-------|------|
| I-141 | GET fidelizacion verifica que cliente pertenezca a la tienda | GET /api/fidelizacion | integration |
| I-142 | GET fidelizacion retorna niveles configurados del store | GET /api/fidelizacion | integration |

## Canales externos (I-151 a I-180)

| ID | Requisito | Route | Tipo |
|----|-----------|-------|------|
| I-151 | Webhook Rappi verifica firma HMAC | POST /api/webhooks/rappi | integration |
| I-152 | Orden de canal con producto duplicado es idempotente | POST /api/canales/webhook | integration |
| I-153 | Hub sync exporta solo productos activos con precio ≥ 1000 | GET /api/hub-sync | integration |
| I-310 | POST /api/canales/config activo=true con credencial de solo espacios en blanco → 422 | POST /api/canales/config | integration |
| I-311 | POST /api/canales/config sin credenciales reales → credenciales_encriptada se guarda como null (no un blob cifrado vacío) | POST /api/canales/config | integration |
| I-312 | PATCH /api/canales/config activo=true → 422 cuando credenciales_encriptada es null (canal creado sin credenciales reales) | PATCH /api/canales/config | integration |
| I-313 | PATCH /api/canales/config con credenciales={} (formulario sin tocar) no sobrescribe las credenciales ya guardadas | PATCH /api/canales/config | integration |
| I-314 | PATCH /api/canales/config activo=true con credencial de solo espacios y sin credenciales previas → 422 | PATCH /api/canales/config | integration |
| I-321 | POST /api/canales/config activo=true con credenciales parciales (solo 1 de N campos) → 422 | POST /api/canales/config | integration |
| I-322 | PATCH /api/canales/config activo=true con credenciales parciales → 422 | PATCH /api/canales/config | integration |
| I-443 | REGRESIÓN (ticket Trello 6a5f9b146418dc26e56d7274): GET /api/canales/config expone `tiene_credenciales` derivado por canal y nunca `credenciales_encriptada` | GET /api/canales/config | integration |
| I-519 | RPC crear_venta_tx recibe p_total/p_subtotal/p_impuesto correctos (extracción, no aditiva) al aceptar orden de canal | POST /api/canales/orders/[id]/accept | integration | **Reemplazado (Fase 3, D5): ver I-626..I-637 (procesarOrden).**
| I-520 | Items enviados al RPC usan producto_id resuelto por SKU y precio_unitario (no `precio`) | POST /api/canales/orders/[id]/accept | integration | **Reemplazado (Fase 3, D5): ver I-626..I-637 (procesarOrden).**
| I-521 | Aceptar orden de canal responde accepted, vincula venta_id y confirma al canal externo | POST /api/canales/orders/[id]/accept | integration | **Reemplazado (Fase 3, D5): ver I-626..I-637 (procesarOrden).**
| I-522 | REGRESIÓN: aceptar orden de canal genera asiento contable vía crearAsiento(lineasVentaCanal) — antes nunca se llamaba | POST /api/canales/orders/[id]/accept | integration | **Reemplazado (Fase 3, D5): ver I-626..I-637 (procesarOrden).**
| I-523 | idempotency_key enviado al RPC es determinístico (`canal:<canalId>:<external_order_id>`) | POST /api/canales/orders/[id]/accept | integration | **Reemplazado (Fase 3, D5): ver I-626..I-637 (procesarOrden).**
| I-524 | REGRESIÓN: reintento idempotente (RPC created=false) no repite auditoría, confirmación al canal ni asiento contable | POST /api/canales/orders/[id]/accept | integration | **Reemplazado (Fase 3, D5): ver I-626..I-637 (procesarOrden).**
| I-525 | REGRESIÓN: SKU no encontrado en el catálogo → 422 sin invocar el RPC (antes: el item se saltaba en silencio) | POST /api/canales/orders/[id]/accept | integration | **Reemplazado (Fase 3, D5): ver I-626..I-637 (procesarOrden).**
| I-526 | Stock insuficiente → 422 sin invocar el RPC | POST /api/canales/orders/[id]/accept | integration | **Reemplazado (Fase 3, D5): ver I-626..I-637 (procesarOrden).**
| I-527 | Orden ya procesada (estado accepted) → 400, sin efectos secundarios | POST /api/canales/orders/[id]/accept | integration | **Reemplazado (Fase 3, D5): ver I-626..I-637 (procesarOrden).**
| I-528 | Sin sesión → 401 | POST /api/canales/orders/[id]/accept | integration | **Reemplazado (Fase 3, D5): ver I-626..I-637 (procesarOrden).**
| I-529 | Orden inexistente o de otra tienda (filtro store_id sin match) → 404 | POST /api/canales/orders/[id]/accept | integration | **Reemplazado (Fase 3, D5): ver I-626..I-637 (procesarOrden).**
| I-530 | p_procedencia usa el canalId real (rappi/pedidosya/ubereats), no 'presencial' — distingue canales con conexión sistémica de los manuales (whatsapp/instagram/etc., sin API en Chile) | POST /api/canales/orders/[id]/accept | integration | **Reemplazado (Fase 3, D5): ver I-626..I-637 (procesarOrden).**
| CO-01 a CO-04 | Banner de error visible al operador cuando accept/reject falla (antes: sin feedback) | PedidosYaOrdenesPage | component | **Reemplazado (Fase 3): PCN-01..09 (PedidosCanales).**
| CO-05 a CO-08 | Banner de error visible al operador cuando accept/reject falla (antes: sin feedback) | RappiOrdenesPage | component | **Reemplazado (Fase 3): PCN-01..09 (PedidosCanales).**
| CO-09 a CO-12 | Banner de error visible al operador cuando accept/reject falla (antes: sin feedback) | UberEatsOrdenesPage | component | **Reemplazado (Fase 3): PCN-01..09 (PedidosCanales).**
| CC-05 | Activar toggle con credencial de solo espacios → muestra error, no envía request | CanalConfigPage | component |
| CC-06 | Activar toggle con solo 1 de 4 campos Rappi → muestra error, no envía request | CanalConfigPage | component |
| CC-07 | REGRESIÓN: campos type="password" (API Key, API Secret, Webhook Secret) tienen autoComplete="new-password" — evita que el navegador ofrezca autocompletar con credenciales guardadas de otro contexto | CanalConfigPage | component |
| CC-08 | Campo type="text" (Store ID) tiene autoComplete="off" | CanalConfigPage | component |
| CC-09 | REGRESIÓN: datetime-local input (Programar Publicación) tiene autoComplete="off" — evita autocompletado del navegador en campo de fecha/hora | InstagramEditor | component |
| CC-10 | REGRESIÓN: toggle a inactivo después de error de credenciales → error se limpia sin necesidad de guardar | CanalConfigPage | component |
| CC-11 | REGRESIÓN (ticket Trello 6a5f9b146418dc26e56d7274): reactivar canal con credenciales ya guardadas en el backend y formulario vacío → no bloquea client-side, envía el PATCH | CanalConfigPage | component |
| CC-12 | MEJORA (ticket Trello 6a62eb3669e64e3d5cf110d0): canal inactivo sin ningún campo lleno → checklist muestra los 4 campos de Rappi como pendientes | CanalConfigPage | component |
| CC-13 | MEJORA (ticket Trello 6a62eb3669e64e3d5cf110d0): al completar un campo en el formulario, el checklist lo marca como configurado en vivo (sin afectar los demás) | CanalConfigPage | component |
| CC-14 | MEJORA (ticket Trello 6a62eb3669e64e3d5cf110d0): canal con tiene_credenciales=true → checklist muestra todos los campos configurados sin que el formulario los reescriba | CanalConfigPage | component |
| CC-15 | MEJORA (ticket Trello 6a62eb3669e64e3d5cf110d0): el checklist NO incluye un paso de "Webhook registrado" — ese webhook solo está implementado para Rappi, no para todos los canales | CanalConfigPage | component |
| CC-16 | MEJORA (ticket Trello 6a62eb3669e64e3d5cf110d0): canal ya activo → el checklist de onboarding no se muestra | CanalConfigPage | component |

Nota: I-325, I-326 e I-327 quedaron retirados — `tests/integration/api/canales-accept.test.ts`
se reescribió por completo junto con el fix de `aceptarOrdenExterna()` (ver
docs/revision_claude_shopify.md §2), que reemplaza los inserts directos a
`ventas`/`venta_items` por el RPC `crear_venta_tx`. Su intención (IVA por
extracción, columna `precio_unitario` correcta, venta vinculada a la orden)
queda cubierta por I-519, I-520 e I-521 respectivamente.

Nota: los tests I-200 a I-208 y CC-01 a CC-04 (fix de activación automática sin
credenciales, commit 7471d24) existen en `tests/integration/api/canales-config.test.ts`
y `tests/components/CanalConfigPage.test.tsx` pero nunca se registraron aquí, y
tienen IDs duplicados entre sí (I-204, I-206, I-207 reutilizados en tests distintos
dentro del mismo archivo). Pendiente de limpieza — no corregido en esta sesión para
no tocar código ya commiteado fuera del alcance de este bug.

## Supply Chain (I-181 a I-210)

| ID | Requisito | Route | Tipo |
|----|-----------|-------|------|
| I-181 | POST orden de compra valida que proveedor pertenezca al store | POST /api/ordenes-compra | integration |
| I-182 | Recibir OC incrementa stock del producto | POST /api/ordenes-compra/[id] | integration |
| I-426 | REGRESIÓN: recibir con cantidad_recibida>0 y precio_unitario=0 → 400 (evita OC "recibida" con subtotal/total en $0) | PATCH /api/ordenes-compra/[id] | integration |
| I-427 | Recibir con cantidad_recibida=0 y precio_unitario=0 → 200 (item no recibido en entrega parcial no requiere precio) | PATCH /api/ordenes-compra/[id] | integration |
| I-428 | REGRESIÓN: NC descuenta el monto devuelto de ventasHoy/ventasPorCanal/ventasPorProcedencia en el Dashboard (mismo bug que I-425, en un endpoint distinto) | GET /api/dashboard | integration |
| I-510 | REGRESIÓN (ticket Trello 6a77edec41f13cebd89d3d1e): "Transacciones" excluye ventas 100% devueltas (neto tras NC = 0) — el mismo valor que alimenta "Ventas hoy" — y "Ticket promedio" queda consistente (escenario del ticket: 3 ventas, 2 devueltas → transacciones=1, promedio=$8.990, no 8990/3=2997); ventasPorCanal/ventasPorProcedencia aplican el mismo criterio | GET /api/dashboard | integration |
| I-511 | Una venta PARCIALMENTE devuelta (neto > 0) sigue contando como transacción — el fix no excluye de más | GET /api/dashboard | integration |
| I-183 | Cuenta a pagar no puede tener monto ≤ 0 | POST /api/cuentas-pagar | integration |

## Workers (I-253 a I-262, I-406 a I-410)

Regresión: "Ventas hoy" mostraba $0 para todos los vendedores. Causa raíz:
ventas creadas sin asignar workerClerkId explícitamente en el modal de cobro
quedaban con worker_clerk_id=null, y GET /api/workers las excluye (no las
atribuye a nadie) al sumar por vendedor. Corregido en dos capas: frontend
(pos/page.tsx auto-asigna el userId de la sesión al montar y al cambiar de
usuario) y backend (POST /api/ventas: workerClerkId ?? ctx.userId como
fallback, ver I-68 en tests/integration/api/ventas.post.test.ts). I-409/I-410
prueban que la suma por vendedor de GET /api/workers funciona con datos
reales (I-257 solo verificaba la forma de la respuesta contra data:[]).

IDs I-260/I-261/I-293 de este archivo (tests/integration/api/workers.test.ts)
colisionaban con IDs ya usados en otros archivos (workers-ventas.test.ts y
ventas.get.test.ts respectivamente, ambos más antiguos) — renombrados a
I-406/I-407/I-408.

| ID | Requisito | Route | Tipo |
|----|-----------|-------|------|
| I-256 | GET workers retorna 401 si no autenticado | GET /api/workers | integration |
| I-257 | GET workers incluye totales de ventas del mes y del día | GET /api/workers | integration |
| I-258 | PATCH workers retorna 400 si clerk_id falta | PATCH /api/workers | integration |
| I-259 | PATCH workers actualiza meta_ventas correctamente | PATCH /api/workers | integration |
| I-260 | GET workers/ventas retorna 401 si no autenticado | GET /api/workers/[id]/ventas | integration |
| I-261 | GET workers/ventas retorna ventas del worker | GET /api/workers/[id]/ventas | integration |
| I-262 | GET workers/ventas filtra por rango de fechas | GET /api/workers/[id]/ventas | integration |
| I-293 | PATCH workers valida formato RUT (400 si inválido) | PATCH /api/workers | integration |
| I-406 | PATCH workers retorna 401 si no hay sesión (renombrado desde I-260, colisión) | PATCH /api/workers | integration |
| I-407 | PATCH workers retorna 403 si no es admin (renombrado desde I-261, colisión) | PATCH /api/workers | integration |
| I-408 | GET ventas retorna 401 si no autenticado (renombrado desde I-293, colisión — ver también sección Ventas) | GET /api/ventas | integration |
| I-409 | REGRESIÓN: ventas con worker_clerk_id asignado se suman correctamente al total del vendedor correspondiente (no $0) | GET /api/workers | integration |
| I-410 | Venta con worker_clerk_id null no se atribuye a ningún vendedor y no rompe el cálculo de los demás | GET /api/workers | integration |
| I-425 | REGRESIÓN: NC descontada del total del vendedor en ventas_mes/ventas_hoy (venta devuelta no infla meta mensual) | GET /api/workers | integration |
| I-425b | NC no reduce ventas_mes por debajo de 0 (clamped) | GET /api/workers | integration |
| I-425c | GET workers/ventas incluye monto_devuelto por venta (0 si sin NC, >0 si tiene NC) | GET /api/workers/[id]/ventas | integration |

## Infraestructura (I-251 a I-282, I-417, I-418)

| ID | Requisito | Route | Tipo |
|----|-----------|-------|------|
| I-251 | session.created inserta ip_address y user_agent del evento Clerk | POST /api/webhooks/clerk | integration |
| I-252 | session.created sin clerk_user inserta sesión con store_id null | POST /api/webhooks/clerk | integration |
| I-253 | GET /health retorna status:ok con timestamp ISO | GET /api/health | integration |
| I-254 | GET recompras retorna lista vacía si no hay alertas | GET /api/recompras | integration |
| I-255 | GET recompras filtra sugerencias a ≤ 14 días | GET /api/recompras | integration |
| I-263 | POST proveedor-productos retorna 401 si no autenticado | POST /api/proveedor-productos | integration |
| I-265 | POST proveedor-productos crea asociación correctamente | POST /api/proveedor-productos | integration |
| I-266 | DELETE proveedor-productos retorna 400 sin id | DELETE /api/proveedor-productos | integration |
| I-268 | POST cron/audit-cleanup retorna 401 sin token | POST /api/cron/audit-cleanup | integration |
| I-270 | POST cron/audit-cleanup limpia logs con token válido | POST /api/cron/audit-cleanup | integration |
| I-271 | GET cron/email-alerts retorna 401 sin token | GET /api/cron/email-alerts | integration |
| I-273 | GET cron/email-alerts procesa cada tienda habilitada | GET /api/cron/email-alerts | integration |
| I-274 | POST cron/stock-reservas-expiry retorna 401 sin token | POST /api/cron/stock-reservas-expiry | integration | **Retirado (Fase 3, D6): cron y tabla stock_reservas eliminados.**
| I-276 | POST cron/stock-reservas-expiry marca reservas expiradas | POST /api/cron/stock-reservas-expiry | integration | **Retirado (Fase 3, D6).**
| I-277 | GET analytics/recompras-avanzadas retorna 401 sin auth | GET /api/analytics/recompras-avanzadas | integration |
| I-278 | GET analytics/recompras-avanzadas delega a getReorderSuggestions | GET /api/analytics/recompras-avanzadas | integration |
| I-279 | Venta incluye asiento COGS (Dr COGS, Cr Inventario) con costoTotal = cantidad × producto.costo | POST /api/ventas | integration |
| I-280 | Descripcion del asiento contable incluye metodo de pago y nombre del cliente (sin UUID) | POST /api/ventas | integration |
| I-417 | session.ended inserta ip_address null cuando el evento no trae el campo | POST /api/webhooks/clerk | integration |
| I-418 | REGRESIÓN: ip_address/user_agent puestos en `data` (no en event_attributes.http_request) se ignoran | POST /api/webhooks/clerk | integration |
| I-290 | GET stores como storeAdmin retorna solo su propia tienda | GET /api/admin/stores | integration |
| I-291 | GET users como storeAdmin retorna usuarios de su tienda | GET /api/admin/users | integration |
| I-292 | GET stores como storeAdmin sin storeId retorna 403 | GET /api/admin/stores | integration |
| I-444 | REGRESIÓN (ticket 6a61a8b2792efeb5e59de96a): JWT stale (systemAdmin en JWT, DB storeAdmin) → GET /api/admin/stores 403 | GET /api/admin/stores | integration |
| I-445 | REGRESIÓN (ticket 6a61a8b2792efeb5e59de96a): storeAdmin → POST /api/admin/users 403 (requiere systemAdmin) | POST /api/admin/users | integration |
| I-446 | REGRESIÓN (ticket 6a61a8b2792efeb5e59de96a): JWT stale systemAdmin → POST /api/admin/users 403 | POST /api/admin/users | integration |
| I-447 | REGRESIÓN (encontrada al revisar ticket 6a61a8b2792efeb5e59de96a): systemAdmin degrada systemAdmin→storeAdmin vía PATCH → sincroniza Clerk publicMetadata (antes solo actualizaba la tabla espejo clerk_users, el JWT conservaba el rol viejo para siempre) | PATCH /api/admin/users/[id] | integration |
| I-448 | REGRESIÓN (encontrada al revisar ticket 6a61a8b2792efeb5e59de96a): promoción a systemAdmin vía PATCH → Clerk publicMetadata sin storeAdmin/storeWorker residual y conservando storeId (con null el webhook lo sacaba de la lista de la tienda) | PATCH /api/admin/users/[id] | integration |
| I-449 | REGRESIÓN (encontrada al revisar ticket 6a61a8b2792efeb5e59de96a): usuario sin store_id no puede recibir un rol de tienda vía PATCH → 400, no llama a Clerk | PATCH /api/admin/users/[id] | integration |
| I-450 | storeAdmin edita rol de un worker de su propia tienda vía PATCH → también sincroniza Clerk publicMetadata con la storeId correcta | PATCH /api/admin/users/[id] | integration |
| I-451 | REGRESIÓN (ticket 6a61a8b2792efeb5e59de96a): JWT stale systemAdmin → PATCH /api/admin/users/[id] 403 | PATCH /api/admin/users/[id] | integration |
| I-452 | REGRESIÓN (ticket Trello 6a61a067a9350a401550e770): idempotencyKey del body se envía al RPC crear_venta_tx como p_idempotency_key | POST /api/ventas | integration |
| I-453 | REGRESIÓN (ticket Trello 6a61a067a9350a401550e770): sin idempotencyKey en el body, el RPC recibe p_idempotency_key null | POST /api/ventas | integration |
| I-454 | REGRESIÓN (ticket Trello 6a61a067a9350a401550e770): RPC created=false (reintento idempotente) → 200 con la venta existente pero SIN repetir contabilidad/WhatsApp/email/hub sync | POST /api/ventas | integration |
| I-455 | REGRESIÓN (investigado a raíz del ticket Trello 6a61a6136d3d8009490d7113): incremento de stock al recibir OC sin fecha de vencimiento usa RPC atómico increment_stock, no SELECT+UPDATE | PATCH /api/ordenes-compra/[id] | integration |
| I-456 | REGRESIÓN (investigado a raíz del ticket Trello 6a61a6136d3d8009490d7113): restitución de stock por devolución sin lotes usa RPC atómico increment_stock, no SELECT+UPDATE | POST /api/notas-credito | integration |
| I-457 | REGRESIÓN (ticket Trello 6a61a7d503d4609a4cea7cdc): PATCH con meta_ventas negativo → 400 (WorkerUpdateSchema rechaza valores negativos, defensa server-side) | PATCH /api/workers | integration |
| I-458 | Nuevo mecanismo (ticket Trello 6a61195cfc6f97edc3c0a3b0): POST aporte-capital retorna 401 sin sesión | POST /api/contabilidad/aporte-capital | integration |
| I-459 | REGRESIÓN (ticket Trello 6a61195cfc6f97edc3c0a3b0): registrar un aporte de capital es una acción contable sensible — retorna 403 si el usuario no es storeAdmin ni systemAdmin | POST /api/contabilidad/aporte-capital | integration |
| I-460 | Nuevo mecanismo: retorna 400 si monto no es positivo (incluye 0 y negativo) | POST /api/contabilidad/aporte-capital | integration |
| I-461 | Nuevo mecanismo: retorna 400 si cuentaDestino no es "caja" ni "banco" | POST /api/contabilidad/aporte-capital | integration |
| I-462 | Nuevo mecanismo: crea el asiento con tipoMovimiento APORTE_CAPITAL y líneas balanceadas Dr cuenta destino / Cr Capital | POST /api/contabilidad/aporte-capital | integration |
| I-463 | Nuevo mecanismo: retorna 500 si crearAsiento falla | POST /api/contabilidad/aporte-capital | integration |
| I-504 | REGRESIÓN (ticket Trello 6a77ed665c4d8a8c726111ac): período de la fecha ya cerrado (existe CIERRE_MES) → 409 accionable ("elige una fecha dentro de un período abierto"), NO 500 genérico; crearAsiento no se llama | POST /api/contabilidad/aporte-capital | integration |
| I-505 | Fecha dentro de un período abierto → 201 y crearAsiento recibe esa fecha | POST /api/contabilidad/aporte-capital | integration |
| I-506 | REGRESIÓN (mismo ticket, hallazgo extendido durante esa revisión): mismo defecto en el asiento manual — período de la fecha ya cerrado → 409 accionable, NO 500 genérico; crearAsiento no se llama | POST /api/contabilidad/asientos | integration |
| I-507 | Fecha dentro de un período abierto → 201 y crearAsiento recibe esa fecha con tipoMovimiento AJUSTE y creadoPor "manual" | POST /api/contabilidad/asientos | integration |
| I-508 | crearAsiento retorna null por una causa no relacionada a período (ej. colisión de numero_asiento) → 500 (el chequeo de período no reemplaza este manejo de error existente) | POST /api/contabilidad/asientos | integration |
| I-512 | REGRESIÓN (ticket Trello 6a77eec7a32c85d594ee7a62): el 500 real del repro (crearAsiento retorna null) queda REGISTRADO en error_logs vía withErrorLogging — cadena completa wrapper → logError → INSERT con endpoint, store_id, user_id y mensaje, para que aparezca en "Errores de sistema"; verificado que falla sin el wrapper (0 inserts) | POST /api/contabilidad/aporte-capital | integration |
| I-464 | MEJORA (ticket Trello 6a62eb3057bc5972b4ca8dcc): motivo con menos de 5 caracteres → 400 (sigue opcional, pero si se ingresa algo exige mínimo de trazabilidad) | POST /api/notas-credito | integration |
| I-465 | MEJORA: motivo con exactamente 5 caracteres → aceptado | POST /api/notas-credito | integration |
| I-466 | MEJORA (ticket Trello 6a62eb3057bc5972b4ca8dcc): notas (motivo del ajuste) con menos de 5 caracteres → 400 | PATCH /api/inventario/[id] | integration |
| I-467 | MEJORA: notas (motivo del ajuste) con exactamente 5 caracteres → aceptado | PATCH /api/inventario/[id] | integration |
| I-468 | MEJORA (ticket Trello 6a62eb3057bc5972b4ca8dcc): notas internas con menos de 5 caracteres → 400 | POST /api/ventas | integration |
| I-469 | MEJORA: notas internas con exactamente 5 caracteres → aceptado | POST /api/ventas | integration |
| I-470 | MEJORA (ticket Trello 6a62eb3057bc5972b4ca8dcc): notas de OC con menos de 5 caracteres → 400 | POST /api/ordenes-compra | integration |
| I-471 | MEJORA (ticket Trello 6a62eb37bfe280fc94919d5e): crea lote al recibir OC y el audit log de "lotes_producto" incluye changeDescription (producto × cantidad — n° OC) e IP/userAgent | PATCH /api/ordenes-compra/[id] | integration |
| I-472 | MEJORA (ticket Trello 6a62eb37bfe280fc94919d5e): audit log de creación manual de lote incluye changeDescription (nombre × cantidad) e IP/userAgent | POST /api/lotes | integration |
| I-473 | MEJORA (ticket Trello 6a62eb37bfe280fc94919d5e): audit log de edición de lote incluye changeDescription con los campos cambiados (getChangedFields) | PATCH /api/lotes/[id] | integration |
| I-474 | MEJORA (ticket Trello 6a62eb37bfe280fc94919d5e): audit log de desactivación de lote incluye changeDescription con el número de lote | DELETE /api/lotes/[id] | integration |
| C-41 | REGRESIÓN: CreateUserForm ("+ Crear usuario") — email tiene autoComplete="off" y password tiene autoComplete="new-password" — evita que el navegador ofrezca autocompletar con credenciales guardadas del propio admin logueado al crear la cuenta de otra persona | UsuariosCard | component |

## Seguridad (SEC-01 a SEC-10)

| ID | Requisito | Route | Tipo |
|----|-----------|-------|------|
| SEC-01 | venta_item debe pertenecer a la venta validada (IDOR) | POST /api/notas-credito | integration |
| SEC-02 | devoluciones previas deben estar dentro de la misma venta | POST /api/notas-credito | integration |
| SEC-03 | cantidad a devolver no puede superar cantidad original | POST /api/notas-credito | integration |
| SEC-04 | GET settings enmascara whatsapp_webhook_verify_token | GET /api/settings | integration |
| SEC-05 | PATCH con placeholder no actualiza webhook_verify_token | PATCH /api/settings | integration |
| SEC-06 | GET settings enmascara ambos tokens simultáneamente | GET /api/settings | integration |

## Órdenes de Compra — Componentes (COD-01 a COD-07)

| ID | Requisito | Componente | Tipo |
|----|-----------|-----------|------|
| COD-01 | Diálogo Nueva OC renderiza campos requeridos | CreateOrderDialog | component |
| COD-02 | Permite agregar productos existentes a la OC | CreateOrderDialog | component |
| COD-03 | Permite agregar productos nuevos (nombre libre) | CreateOrderDialog | component |
| COD-04 | Botón Crear OC deshabilitado sin items | CreateOrderDialog | component |
| COD-05 | Envía POST con items + fecha_estimada + notas | CreateOrderDialog | component |
| COD-06 | Formulario se limpia al cerrar y reabrir | CreateOrderDialog | component |
| COD-07 | REGRESIÓN (investigado a raíz del ticket Trello 6a62eb1e35946ffc7c2a818b): escribir en Notas letra por letra (Dialog real, no mockeado) no pierde caracteres ni vuelve a robar el foco | CreateOrderDialog | component |
| COD-08 | MEJORA (ticket Trello 6a62eb3057bc5972b4ca8dcc): Notas con menos de 5 caracteres muestra error y bloquea "Crear OC" sin enviar el POST | CreateOrderDialog | component |
| IV-01 | Producto sin costo muestra badge 'Sin costo' | InventoryPage | component |
| IV-02 | El Motivo completo con acentos se envía íntegro en el body del ajuste de stock (no truncado) | InventoryPage | component |
| IV-03 | REGRESIÓN: cambiar Cantidad mientras el modal de ajuste está abierto no vuelve a robar el foco del input Motivo (ModalOverlay commit 1270b13) | InventoryPage | component |
| IV-04 | REGRESIÓN: Ajuste de stock invalida ["inventario"] y ["productos"] (inventario y POS reflejan stock actualizado sin recargar) (actualizado 2026-11-25: ["inventario"] y ["productos"] sin refetchType "all", ver C-119) | InventoryPage | component |
| IV-05 | REGRESIÓN: Editar producto invalida ["inventario"] y ["productos"] (actualizado 2026-11-25: ["inventario"] y ["productos"] sin refetchType "all", ver C-119) | InventoryPage | component |
| IV-06 | REGRESIÓN: Eliminar (antes Desactivar) producto invalida ["inventario"] y ["productos"] (actualizado 2026-11-25: ["inventario"] y ["productos"] sin refetchType "all", ver C-119) | InventoryPage | component |
| IV-07 | REGRESIÓN: La tabla de inventario muestra el stock actualizado tras entrada de stock sin recarga manual (F5) — test end-to-end de refetch | InventoryPage | component |
| IV-08 | REGRESIÓN: La tabla de inventario muestra el stock actualizado tras editar producto sin recarga manual | InventoryPage | component |
| IV-09 | REGRESIÓN: La tabla de inventario ya no muestra el producto tras eliminarlo, sin recarga manual | InventoryPage | component |
| IV-10 | REGRESIÓN (ticket Trello 6a5f9a8c29a2a067617111f7): salida con cantidad mayor al stock muestra error inline 'Stock insuficiente: disponible N', input con max=stock y botón Descontar deshabilitado — no se envía PATCH | InventoryPage | component |
| IV-11 | Frontera: salida con cantidad igual al stock habilita Descontar y envía el PATCH con esa cantidad (no sobre-bloquear) | InventoryPage | component |
| IV-12 | Rechazo 422 del backend (stock stale) se muestra como error en el modal de ajuste — la operación no falla en silencio | InventoryPage | component |
| IV-13 | MEJORA (ticket Trello 6a62eb3057bc5972b4ca8dcc): Motivo con menos de 5 caracteres muestra error y bloquea "Agregar" sin enviar el PATCH | InventoryPage | component |
| FP-07 | Crear producto con campos vacíos muestra errores inline | InventoryPage | component |
| FP-08 | Llenar campo requerido remueve su error inline | InventoryPage | component |
| FP-09 | Formulario válido no muestra errores inline | InventoryPage | component |
| FP-10 | onBlur en campo requerido vacío muestra 'Campo obligatorio' | InventoryPage | component |
| FP-11 | Inputs requeridos tienen atributo HTML required | InventoryPage | component |
| FP-12 | Inputs opcionales NO tienen required | InventoryPage | component |
| VT-01 | Ticket muestra "Gracias por su compra" en venta no anulada | SalesTicketPage | component |
| VT-02 | Ticket NO muestra "Gracias por su compra" en venta anulada | SalesTicketPage | component |
| VT-03 | Anular venta invalida queries ["venta", id], ["ventas"], ["inventario"], ["productos"], ["lotes"] y ["notas-credito", id] con refetchType "all" (actualizado 2026-11-25: ["inventario"] y ["productos"] sin refetchType "all", ver C-119) | SalesTicketPage | component |
| VT-05 | Anulación con error del servidor muestra mensaje en banner rojo | SalesTicketPage | component |
| VT-06 | REGRESIÓN (ticket Trello 6a61a12381bf8bf365e5a9d3): anular venta actualiza cache vía setQueryData — banner "Venta anulada" aparece sin esperar refetch | SalesTicketPage | component |
| VT-07 | MEJORA (ticket Trello 6a62eb35759d896b8e127aa7): al anular con una NC activa con saldo a favor, la confirmación advierte el monto que será invalidado | SalesTicketPage | component |
| VT-08 | MEJORA (ticket Trello 6a62eb35759d896b8e127aa7): sin NC activa con saldo a favor (sin NC, NC usada, o NC de reembolso directo), la confirmación NO muestra advertencia | SalesTicketPage | component |
| REG-01 | Anular venta refresca listado al volver (invalida ["ventas"]) | SalesTicketPage | regression |
| C-39 | REGRESIÓN: Subtotal muestra el neto (total − impuesto), no el bruto que igualaba a Total | SalesTicketPage | component |
| C-40 | Con descuento, Subtotal + IVA sigue sumando exactamente Total | SalesTicketPage | component |

## Middleware / Routing (MW-XX)

| ID | Requisito | Componente | Tipo |
|----|-----------|-----------|------|
| MW-24 | /workers redirige a /vendedores | next.config.ts | unit |
| MW-25 | REGRESIÓN (ticket 6a61a8b2792efeb5e59de96a): storeAdmin NO puede acceder a /admin (solo systemAdmin) | middleware-routing | unit |
| MW-26 | /api/admin NO es bloqueado para storeAdmin en el middleware (cada API route tiene su propio guard) | middleware-routing | unit |
| MW-27 | REGRESIÓN (ticket 6a61a8b2792efeb5e59de96a): stale JWT (JWT systemAdmin, DB storeAdmin) → acceso denegado a /admin | middleware-routing | unit |
| MW-28 | JWT y DB confirman systemAdmin → acceso permitido a /admin | middleware-routing | unit |
| MW-29 | REGRESIÓN: CSP img-src incluye el subdominio dedicado de R2 de fotos de producto (imgs.ammapet.cl, separado del dominio de la app en demo.ammapet.cl → Vercel) — sin esto el navegador bloquea las miniaturas del formulario de Inventario y del buscador del POS | middleware-routing | unit |

## Control de licencia — cálculo y middleware (LC-XX)

`computeLicenseStatus` (src/lib/license.ts) y middleware de licencia. Los tests LC-01..LC-16 (preexistentes) no están registrados aquí; LC-17..LC-21 son la regresión del ticket 6a77ef3a0ed45ac54505c62a (parseo de `license_end_date` "YYYY-MM-DD" como medianoche LOCAL, no UTC): el fin de la licencia se compara contra "hoy" local del servidor y el bloqueo ocurre solo cuando hoy > fin.

| ID | Requisito | Dónde | Tipo |
|----|-----------|-------|------|
| LC-17 | fin = hoy (fecha local) → no bloqueo, en período de aviso (hoy es el último día válido) | license-control | integration |
| LC-18 | fin = ayer (fecha local) → isAutoBlocked=true | license-control | integration |
| LC-19 | fin = hoy + warning_days (fecha local) → isInWarningPeriod=true, no bloqueo | license-control | integration |
| LC-20 | fin = hoy + warning_days + 1 → aún NO en aviso | license-control | integration |
| LC-21 | fin = hoy + 10 → daysUntilExpiry = 10 (sin desplazamiento por zona horaria) | license-control | integration |
| LC-22 | REGRESIÓN: el último día de licencia a las 22:30 de Chile (ya mañana en UTC) no bloquea; a las 00:30 del día siguiente sí (instantes fijos) | license-control | integration |

## Unit — src/lib/dates.ts (U-150, U-151, U-223…U-229)

REGRESIÓN del ticket 6a77ef3a0ed45ac54505c62a: `new Date("YYYY-MM-DD")` parsea como medianoche UTC y formateado en América/Santiago desplaza la fecha 1 día antes. `parseDateOnlyLocal`/`formatDateOnlyEsCL` usan el sufijo `T00:00:00` para parsear en hora local y preservar el día sin importar el huso del proceso.

| ID | Requisito | Dónde | Tipo |
|----|-----------|-------|------|
| U-150 | parseDateOnlyLocal: "2026-12-31" → medianoche LOCAL del 31-12 (no 30-12 por UTC) | lib/dates | unit |
| U-151 | formatDateOnlyEsCL: "2026-05-01" → "01-05-2026" y "2026-12-31" → "31-12-2026", sin desfase | lib/dates | unit |
| U-223 | hoyNegocioISO/hoyNegocioCompacto: a las 22:30 de Chile (ya día siguiente en UTC) devuelven la fecha de Chile | lib/dates | unit |
| U-224 | anioMesNegocio y diaSemanaNegocio cambian a medianoche de Chile, no de UTC (31-12 22:00 sigue siendo 2026/12) | lib/dates | unit |
| U-225 | sumarDiasISO/diasEntreISO: aritmética de calendario exacta en fin de mes, de año y cambio de horario | lib/dates | unit |
| U-226 | fechaNegocioDeTimestamp interpreta los timestamp sin zona de la BD como UTC (con o sin microsegundos, Z u offset) | lib/dates | unit |
| U-227 | inicioDiaNegocio: medianoche de Chile en UTC (−3 / −4) y 01:00 el día en que empieza el horario de verano | lib/dates | unit |
| U-228 | Invariante: para cada día de 2026 el inicio cae en ese día y el instante anterior en el día previo | lib/dates | unit |
| U-229 | rangoDiaNegocio [desde, hasta) e inicioMesNegocio devuelven límites UTC del día/mes de Chile | lib/dates | unit |
| U-230 | withErrorLogging: un 403 con sesión inserta en audit_logs LOGIN_FAILED/`acceso`/failure con usuario, tienda, endpoint e IP | lib/audit | unit |
| U-231 | withErrorLogging: 403 sin sesión (webhook), 200 y 404 no se registran | lib/audit | unit |
| U-232 | withErrorLogging: si after() o el INSERT fallan, el 403 se devuelve igual | lib/audit | unit |
| U-233 | registrarConsulta inserta una fila VIEW con usuario, tienda, entidad e IP | lib/audit | unit |
| U-234 | registrarConsulta no lanza fuera de request scope ni si el INSERT falla | lib/audit | unit |
| U-235 | REGRESIÓN: logAudit con un entityId que no es uuid (id de Clerk) no pierde la fila: entity_id vacío y el id en new_values.entity_ref | lib/audit | unit |
| U-WX-03b | REGRESIÓN: el 31-08 a las 22:00 de Chile (1-09 en UTC) la temporada sigue siendo invierno (mes de Chile) | lib/weather | unit |

## AdminPage (AP-XX)

| ID | Requisito | Componente | Tipo |
|----|-----------|------------|------|
| AP-01 | storeAdmin redirigido a /pos (no debe acceder a /admin) | AdminPage | component |
| AP-02 | systemAdmin NO es redirigido (puede acceder a /admin) | AdminPage | component |
| AP-03 | storeWorker redirigido a /pos | AdminPage | component |
| AP-04 | REGRESIÓN (ticket 6a61a8b2792efeb5e59de96a): JWT stale systemAdmin con API stores 403 → redirige a /pos | AdminPage | component |

## Button — Base UI + Tailwind (BTN-XX)

| ID | Requisito | Componente | Tipo |
|----|-----------|-----------|------|
| BTN-01 | disabled=true renderiza con data-disabled | Button | component |
| BTN-02 | disabled=true bloquea onClick | Button | component |
| BTN-03 | disabled=false NO tiene data-disabled | Button | component |
| BTN-04 | disabled=false permite onClick | Button | component |

## 404 (NF-XX)

| ID | Requisito | Componente | Tipo |
|----|-----------|-----------|------|
| NF-01 | 404 muestra título y mensaje | not-found.tsx | component |
| NF-02 | 404 tiene link "Volver al inicio" a /dashboard | not-found.tsx | component |
| NF-03 | Root 404 muestra título y mensaje | app/not-found.tsx | component |
| NF-04 | Root 404 tiene link a /dashboard | app/not-found.tsx | component |
| SP-01 | Click Pagar abre modal con selector de método de pago | SuppliersPage | component |
| SP-02 | Cambiar método de pago en el selector | SuppliersPage | component |
| SP-03 | Confirmar pago envía metodo_pago en PATCH | SuppliersPage | component |
| SP-04 | Cancelar cierra modal sin pagar | SuppliersPage | component |
| SP-05 | Payment falla → muestra mensaje de error en el modal | SuppliersPage | component |
| SP-06 | Cada proveedor muestra sus propias stats en la lista (no las del seleccionado) | SuppliersPage | component |
| SP-07 | Stats no cambian al seleccionar otro proveedor (provienen del endpoint agregado) | SuppliersPage | component |
| SP-08 | Pagar cuenta y recibir/cancelar OC invalidan proveedores-stats (evita sidebar desactualizado) | SuppliersPage | component |
| DV-11 | Con descuento 10%, monto a devolver es proporcional (18.000 en vez de 20.000) | DevolucionModal | component |
| DV-12 | Con descuento 0%, monto a devolver usa precio original | DevolucionModal | component |
| DV-13 | Con descuento, precio unitario se muestra tachado + nuevo precio | DevolucionModal | component |
| V-08 | RUT input muestra el RUT del trabajador cuando existe | VendedoresPage | component |
| V-09 | Guardar cambios envía RUT en body de PATCH y cierra modal | VendedoresPage | component |
| V-10 | REGRESIÓN (ticket Trello 6a61a7d503d4609a4cea7cdc): Meta mensual con signo negativo muestra error y bloquea Guardar (no trunca a positivo en silencio) | VendedoresPage | component |
| V-11 | REGRESIÓN: el popup "Ver detalle" pide `sm:max-w-3xl` (antes `max-w-2xl` sin prefijo quedaba en 24rem y la tabla de ventas no cabía) | VendedoresPage | component |
| POS-01 | SearchProductos renderiza y desmonta sin error de timer | SearchProductos | component |
| POS-02 | RecomendacionesIA renderiza sin cliente y desmonta sin error de fetch | RecomendacionesIA | component |
| CT-01 | Click Eliminar en categoría abre modal de confirmación | CategoriasTab | component |
| CT-02 | Click Cancelar en modal cierra sin eliminar | CategoriasTab | component |
| CT-03 | Click Eliminar en modal llama DELETE /api/categorias/[id] | CategoriasTab | component |
| CT-04 | REGRESIÓN: Editar categoría invalida ["categorias"] con refetchType "all" (lista se actualiza sin recargar) | CategoriasTab | component |
| M-17 | DELETE mascota retorna 401 sin auth | DELETE /api/mascotas/[id] | integration |
| M-18 | DELETE mascota retorna 404 si no existe | DELETE /api/mascotas/[id] | integration |
| M-19 | DELETE mascota retorna 403 si no pertenece al store | DELETE /api/mascotas/[id] | integration |
| M-20 | DELETE mascota elimina correctamente y registra auditoría | DELETE /api/mascotas/[id] | integration |
| MM-01 | Modal muestra advertencia al escribir nombre duplicado (case-insensitive) y deshabilita Guardar | ModalMascotaCreate | component |
| CD-05 | Muestra botón Eliminar por cada mascota | ClienteDetalle | component |
| CD-06 | Click en Eliminar muestra confirmación | ClienteDetalle | component |
| CD-07 | Confirmar eliminación llama a DELETE /api/mascotas/[id] | ClienteDetalle | component |
| CD-08 | REGRESIÓN (ticket Trello 6a77e9d5cc6b547f60e1799b): la ficha muestra "1 compra · $12.990 acumulados" (singular) tras una compra | ClienteDetalle | component |
| CD-09 | REGRESIÓN (mismo ticket): tras devolver el 100% de una venta, el contador muestra "0 compras · $0 acumulados" (firma del bug: total_historico se descontaba pero frecuencia_compras no → "1 compra · $0 acumulados") | ClienteDetalle | component |
| CD-10 | Muestra "N compras" en plural cuando hay más de una | ClienteDetalle | component |
| CP-13 | Período cerrado deshabilita botón Cierre de Mes y muestra badge ✓ Cerrado | ContabilidadPage | component |
| CP-14 | Botón Cierre de Mes deshabilitado impide abrir modal en período cerrado | ContabilidadPage | component |
| CP-15 | Error 409 concurrente refresca libro-diario y muestra badge "✓ Cerrado" | ContabilidadPage | component |
| CP-16 | REGRESIÓN — botón PDF (y Excel) permanece visible en tab Balance de Comprobación, con href correcto | ContabilidadPage | component |
| CP-17 | REGRESIÓN — botón PDF (y Excel) permanece visible en tab Estado de Resultado, con href correcto | ContabilidadPage | component |
| CP-18 | Al alternar entre tabs solo hay un botón PDF visible a la vez, con el href de la tab activa | ContabilidadPage | component |
| CP-19 | El título (h1) refleja el tab activo (Libro Diario / Balance de Comprobación / Estado de Resultado) | ContabilidadPage | component |
| CP-20 | Al abrir modal de cierre se fetchea vista previa | ContabilidadPage | component |
| CP-21 | Modal muestra datos de la vista previa (asientos, COGS, balance) | ContabilidadPage | component |
| CP-22 | Vista previa en loading no bloquea apertura del modal | ContabilidadPage | component |
| CP-23 | Confirmar cierre funciona aunque preview haya fallado | ContabilidadPage | component |
| CP-24 | REGRESIÓN: muestra advertencia "ya está cerrado" y deshabilita Confirmar cuando preview.ya_tiene_cierre=true, aunque periodoCerrado (derivado de libro-diario, potencialmente stale) sea false | ContabilidadPage | component |
| CP-25 | REGRESIÓN: subtítulo descriptivo del header difiere por tab — "Asientos contables del período" (Libro Diario) / "Saldos acumulados desde el inicio" (Balance) / "Ingresos, costos y utilidad del período" (Estado de Resultado) — evita que el usuario asuma que Balance muestra solo el período igual que los otros | ContabilidadPage | component |
| CP-26 | REGRESIÓN: label de período muestra "Acumulado hasta: <fecha>" en lugar de "Período: <mes>" cuando el tab activo es Balance de Comprobación | ContabilidadPage | component |
| CP-27 | Label de período muestra "Período: <mes>" en Libro Diario y Estado de Resultado (no en Balance) | ContabilidadPage | component |
| CP-28 | REGRESIÓN: nota azul informativa "Saldos acumulados desde el inicio de operaciones hasta la fecha de corte. No representa únicamente los movimientos del período seleccionado." visible solo en tab Balance | ContabilidadPage | component |
| CP-29 | Botón Backfill visible solo para storeAdmin y systemAdmin, oculto para storeWorker | ContabilidadPage | component |
| CP-30 | Click en Backfill abre modal de confirmación con descripción de la operación; Cancelar cierra el modal sin llamar al API | ContabilidadPage | component |
| CP-31 | Backfill exitoso muestra banner con creados/errores y detalle expandible; errores en rojo | ContabilidadPage | component |
| CP-32 | Botón "+ Aporte de Capital" visible solo para storeAdmin y systemAdmin, oculto para storeWorker | ContabilidadPage | component |
| CP-33 | Click en "+ Aporte de Capital" abre el modal del formulario de aporte | ContabilidadPage | component |
| CP-34 | Monto vacío o 0 muestra error "El monto debe ser mayor a 0" y no llama al API | ContabilidadPage | component |
| CP-35 | Envío válido llama a POST /api/contabilidad/aporte-capital con cuentaDestino y monto del formulario, muestra banner de éxito y cierra el modal | ContabilidadPage | component |
| CP-36 | Error del API se muestra dentro del modal de aporte sin cerrarlo | ContabilidadPage | component |
| CP-37 | El modal de aporte muestra un campo "Fecha del aporte" precargado (YYYY-MM-DD) | ContabilidadPage | component |
| CP-38 | Envío válido incluye la fecha del aporte en el body del POST | ContabilidadPage | component |
| CP-39 | REGRESIÓN (ticket Trello 6a77ed665c4d8a8c726111ac): error 409 de período cerrado muestra el mensaje accionable en el modal sin cerrarlo | ContabilidadPage | component |
| VS-01 | Loading state y luego tabla con datos | SalesPage | component |
| VS-02 | Filtro desde por defecto (90 días atrás) | SalesPage | component |
| VS-03 | Enlace 'Ver ticket' por cada venta | SalesPage | component |
| VS-04 | Paginación oculta cuando total ≤ 50 | SalesPage | component |
| VS-05 | Search input se renderiza con placeholder | SalesPage | component |
| VS-06 | staleTime=0 obliga refetch al remontar el componente SalesPage | SalesPage | component |
| MP-13 | debito/credito muestra label N° transacción con * rojo | ModalPago | component |
| MP-14 | efectivo no muestra el campo N° transacción | ModalPago | component |
| MP-15 | credito con TRX vacío en blur muestra error obligatorio | ModalPago | component |
| MP-16 | skeleton placeholder mientras carga workers, evita layout shift | ModalPago | component |
| MP-17 | REGRESIÓN (ticket Trello 6a619fafd0aa9aa5ad06b1dd): abre con NC heredado (metodoPago='nota_credito' + pagoNc seteado) → resetea a efectivo y limpia pagoNc al montar | ModalPago | component |
| MP-18 | metodoPago vacío (undefined) al montar se inicializa a efectivo | ModalPago | component |
| MP-19 | metodoPago ya 'efectivo' sin pagoNc al montar → no llama setMetodoPago ni clearPayNc (sin sets innecesarios) | ModalPago | component |
| MP-20 | REGRESIÓN (investigado a raíz del ticket Trello 6a62eb1e35946ffc7c2a818b, store real no mockeado): escribir en Notas internas letra por letra no pierde caracteres ni vuelve a robar el foco | ModalPago | component |
| MP-21 | MEJORA (ticket Trello 6a62eb2efd10640e778299af): descuento activo igual al nivel de fidelización del cliente → etiqueta "Descuento fidelización (X%)" | ModalPago | component |
| MP-22 | MEJORA: descuento editado manualmente (distinto al nivel de fidelización) → etiqueta genérica "Descuento (X%)", sin mención a fidelización | ModalPago | component |
| MP-23 | MEJORA (ticket Trello 6a62eb3057bc5972b4ca8dcc): Notas internas con menos de 5 caracteres muestra error y bloquea "Cobrar" | ModalPago | component |
| MP-24 | MEJORA (ticket Trello 6a62eb34f2869126d5e8bb30): sin workerClerkId (workers cargados o no) muestra alerta "No hay un vendedor seleccionado para esta venta" | ModalPago | component |
| MP-25 | MEJORA (ticket Trello 6a62eb34f2869126d5e8bb30): con workerClerkId asignado (o al reasignarlo) la alerta de vendedor sin seleccionar no se muestra | ModalPago | component |

| I-107 | PATCH con metodo_pago inválido → 400 | PATCH /api/cuentas-pagar | integration |
| I-108 | PATCH con metodo_pago=efectivo → 200 + metodo_pago en DB | PATCH /api/cuentas-pagar | integration |
| I-111 | PATCH mark-pagada → genera asiento contable de pago (crearAsiento + lineasPagoProveedor) | PATCH /api/cuentas-pagar | integration |
| I-112 | PATCH con estado=pendiente (sin pagar) → NO genera asiento contable | PATCH /api/cuentas-pagar | integration |
| I-439 | REGRESIÓN (ticket Trello 6a5f9ad3fbf979e68251d40e): PATCH sobre cuenta ya pagada → 409 'La cuenta ya está pagada', sin UPDATE ni asiento PAGO_PROVEEDOR duplicado (antes acreditaba Caja/Banco dos veces por la misma deuda) | PATCH /api/cuentas-pagar | integration |
| I-440 | Pago concurrente: reclamo atómico .neq("estado","pagada") deja el UPDATE en 0 filas → 409 sin asiento (carrera pre-fetch/UPDATE cerrada) | PATCH /api/cuentas-pagar | integration |
| I-441 | Renumerado desde I-54 (colisión con inventario.patch.test.ts, nunca registrado): procedencia se incluye junto con metodo_pago y total en el RPC crear_venta_tx | POST /api/ventas | integration |
| I-442 | REGRESIÓN (ticket Trello 6a5f9af49b22d1d60a11747d): recibir OC con precio_unitario decimal → subtotal/impuesto/total quedan en pesos enteros (antes: totalNeto no se redondeaba por ítem, el decimal sobrevivía en total) | PATCH /api/ordenes-compra/[id] | integration |
| I-293 | GET /api/ventas retorna 401 sin auth | GET /api/ventas | integration |
| I-294 | GET /api/ventas retorna ventas paginadas con count | GET /api/ventas | integration |
| I-295 | GET /api/ventas filtra por metodo_pago y estado | GET /api/ventas | integration |
| I-296 | GET /api/ventas filtra por rango de fechas | GET /api/ventas | integration |
| I-297 | GET /api/ventas busca por nombre de cliente | GET /api/ventas | integration |
| I-298 | GET /api/ventas busca por numero_comprobante si search contiene - | GET /api/ventas | integration |
| I-299 | GET /api/ventas retorna vacío si no hay clientes matching | GET /api/ventas | integration |
| I-300 | POST ventas con debito sin numeroTransaccion → 400 | POST /api/ventas | integration |
| I-301 | POST ventas con credito sin numeroTransaccion → 400 | POST /api/ventas | integration |
| I-302 | POST ventas con transferencia sin numeroTransaccion → 400 | POST /api/ventas | integration |
| I-303 | POST ventas con debito y numeroTransaccion valido → 200 | POST /api/ventas | integration |
| I-304 | POST ventas con credito y numeroTransaccion valido → 200 | POST /api/ventas | integration |
| I-305 | REGRESIÓN: contra-asiento de anulación usa fecha ORIGINAL de la venta, no fecha de hoy (evita ingreso/resultado fantasma en Estado de Resultado cuando la anulación ocurre en un mes distinto) | PATCH /api/ventas/[id] | integration |
| I-306 | GET /api/proveedores/stats retorna stats agregadas por proveedor (ordenes pendientes + cuentas por pagar) | GET /api/proveedores/stats | integration |
| I-307 | GET /api/proveedores/stats retorna 401 si no autenticado | GET /api/proveedores/stats | integration |
| I-308 | GET /api/proveedores/stats retorna objetos vacios si no hay datos | GET /api/proveedores/stats | integration |
| I-309 | GET /api/proveedores/stats filtra ordenes_compra y cuentas_pagar por store_id (multi-tenant) | GET /api/proveedores/stats | integration |
| I-113 | REGRESIÓN: GET /api/cuentas-pagar filtra cuentas con monto ≤ 0 (no sirve cuentas $0 al frontend) | GET /api/cuentas-pagar | integration |
| I-316 | REGRESIÓN: GET /api/proveedores/stats filtra cuentas con monto ≤ 0 en agregación | GET /api/proveedores/stats | integration |
| SP-09 | REGRESIÓN: cuenta con monto $0 excluida de lista pendiente (no aparece con botón Pagar) | SuppliersPage | component |
| KPI-01 | KPIs globales no-cero sin proveedor seleccionado (regresión: enabled guard ocultaba queries) | SuppliersPage | component |
| KPI-02 | Card Vencidas muestra monto específico de vencidas no total pendiente (regresión: usaba totalPendiente) | SuppliersPage | component |
| KPI-03 | Card Próx. a vencer muestra monto de próximos a vencer | SuppliersPage | component |
| KPI-04 | Card OC en Proceso cuenta órdenes pendientes | SuppliersPage | component |
| KPI-05 | Sin proveedor seleccionado la query usa queryKey con "all" (global, no enabled guard) | SuppliersPage | component |
| KPI-06 | REGRESIÓN: invalidar cuentas/ordenes-proveedor sin proveedor seleccionado usa key "all" (no undefined) | SuppliersPage | component |
| KPI-07 | MEJORA (ticket Trello 6a62eb3196b03eec0d77f028): al seleccionar un proveedor específico, los KPIs muestran sus totales propios, no los globales — gap de cobertura cerrado (el mecanismo ya filtraba correctamente por construcción, pero nunca estaba verificado) | SuppliersPage | component |

## Tests unitarios (U-XX)

| ID | Requisito | Lib | Tipo |
|----|-----------|-----|------|
| U-01 | validateRUT acepta RUT con dígito verificador correcto | lib/validation | unit |
| U-02 | validateRUT rechaza RUT con dígito verificador incorrecto | lib/validation | unit |
| U-03 | formatRUT formatea correctamente con puntos y guión | lib/validation | unit |
| U-04 | Montaje CLP siempre retorna entero (invariante de propiedad) | lib/validation | unit |
| U-05 | Cálculo IVA 19% siempre suma hasta total original | lib/contabilidad | unit |
| U-114 | lineasPagoProveedor con metodoPago=efectivo → credita CAJA | lib/contabilidad | unit |
| U-115 | lineasPagoProveedor con metodoPago=transferencia → credita BANCO | lib/contabilidad | unit |
| U-116 | crearAsiento reintenta con numero_asiento recalculado ante colisión UNIQUE (23505) y tiene éxito en el 2do intento | lib/contabilidad | unit |
| U-117 | crearAsiento retorna null tras agotar reintentos si el conflicto de numero_asiento persiste | lib/contabilidad | unit |
| U-118 | crearAsiento NO reintenta ante errores que no sean de colisión de unicidad | lib/contabilidad | unit |
| U-119 | REGRESIÓN: dos crearAsiento() concurrentes para la misma tienda (venta + COGS) no pierden ningún asiento por colisión de numero_asiento — causa raíz confirmada del bug "venta sin asiento de ingreso, solo aparece COGS" | lib/contabilidad | unit |
| U-124 | REGRESIÓN: crearAsiento reintenta el ciclo completo (nuevo numero_asiento + insert) cuando journal_detail falla en el 1er intento y tiene éxito en el 2do — causa raíz real confirmada contra producción: venta 20260707-9CE8F125 con asiento COGS pero sin asiento de ingreso, sin colisión de numero_asiento ni venta concurrente | lib/contabilidad | unit |
| U-125 | crearAsiento retorna null y hace rollback (delete) tras agotar los reintentos si journal_detail falla en todos los intentos | lib/contabilidad | unit |
| U-126 | crearAsiento loguea el número de intentos agotados cuando journal_detail falla persistentemente | lib/contabilidad | unit |
| U-127 | isClerkDevKey / checkClerkEnv — detecta claves dev de Clerk (pk_test_/sk_test_) y advierte en producción | lib/clerk-env | unit |
| U-127l | REGRESIÓN: isClerkDevKey también detecta el formato legacy "test_" (sin pk_/sk_) que @clerk/shared todavía reconoce | lib/clerk-env | unit |
| U-127m | isClerkDevKey NO detecta "live_" (formato legacy) como desarrollo | lib/clerk-env | unit |
| U-128 | REGRESIÓN (ticket Trello 6a5e9486a242880262f9556f): SALDOS_FAVOR es PASIVO, no ACTIVO — el saldo es una obligación con clientes (notas de crédito pendientes), no un recurso | lib/contabilidad | unit |
| U-129 | getCuentaTipo resuelve tipo desde CUENTAS por código (110502→PASIVO, 110101→ACTIVO, etc.) | lib/contabilidad | unit |
| U-130 | getCuentaTipo usa fallback cuando el código no está en CUENTAS | lib/contabilidad | unit |
| U-131 | lineasAnulacionVentaConNc con NC total: balanceado, acredita Saldos a Favor y NO toca Caja ni Banco (ticket Trello 6a5f9ad3fbf979e68251d40e) | lib/contabilidad | unit |
| U-132 | lineasAnulacionVentaConNc mixta: Saldos a Favor por el crédito y Banco solo por el resto con tarjeta | lib/contabilidad | unit |
| U-133 | lineasAnulacionVentaConNc mixta con resto en efectivo: el resto revierte a Caja, no a Banco | lib/contabilidad | unit |
| U-133b | lineasAnulacionVentaConNc es el inverso exacto de lineasVentaConNc (Dr/Cr espejo por cuenta) | lib/contabilidad | unit |
| U-134 | REGRESIÓN (ticket Trello 6a61a41b75e6c54191f0c2c2): crearAsiento retorna null cuando el período tiene un asiento CIERRE_MES — protege contra nuevos asientos en períodos ya cerrados | lib/contabilidad | unit |
| U-135 | REGRESIÓN (ticket Trello 6a61a41b75e6c54191f0c2c2): crearAsiento permite asiento CIERRE_MES aunque el período ya tenga cierre (el propio cierre se salta la validación) | lib/contabilidad | unit |
| U-136 | REGRESIÓN (ticket 6a61a8b2792efeb5e59de96a): requireSystemAdminConsistent lanza Error si admin es null | lib/admin-check | unit |
| U-136b | requireSystemAdminConsistent lanza Error si isSystemAdmin es false | lib/admin-check | unit |
| U-137 | REGRESIÓN (ticket 6a61a8b2792efeb5e59de96a): requireSystemAdminConsistent lanza Error si DB no confirma system_admin (stale JWT) | lib/admin-check | unit |
| U-138 | requireSystemAdminConsistent pasa si DB confirma system_admin | lib/admin-check | unit |
| U-139 | REGRESIÓN (ticket 6a61a8b2792efeb5e59de96a): resolveAdminContext corrige JWT stale (JWT systemAdmin, DB storeAdmin) | lib/admin-check | unit |
| U-139b | resolveAdminContext NO corrige si DB confirma system_admin | lib/admin-check | unit |
| U-139c | resolveAdminContext retorna admin sin cambios si no es systemAdmin (no consulta DB) | lib/admin-check | unit |
| U-139d | resolveAdminContext retorna null si input es null | lib/admin-check | unit |
| U-140 | REGRESIÓN (encontrada al revisar ticket 6a61a41b75e6c54191f0c2c2): crearAsiento permite ANULACION_VENTA aunque el período ya tenga cierre — el reverso de una anulación se fecha en el período de la venta original, no debe bloquearse igual que un movimiento nuevo | lib/contabilidad | unit |
| U-141 | REGRESIÓN (encontrada al revisar ticket 6a61a41b75e6c54191f0c2c2): crearAsiento permite asiento con creadoPor='backfill' aunque el período ya tenga cierre — el backfill reconcilia asientos faltantes de transacciones ya ocurridas, no debe bloquearse igual que un movimiento nuevo | lib/contabilidad | unit |
| U-142 | Nuevo mecanismo (ticket Trello 6a61195cfc6f97edc3c0a3b0): lineasAporteCapital crea líneas balanceadas Dr Caja / Cr Capital (PATRIMONIO) | lib/contabilidad | unit |
| U-143 | Nuevo mecanismo: lineasAporteCapital con cuentaDestino=banco debita BANCO en vez de CAJA | lib/contabilidad | unit |
| U-144 | Nuevo mecanismo: la cuenta CAPITAL es de tipo PATRIMONIO en el plan de cuentas | lib/contabilidad | unit |
| U-145 | REGRESIÓN (ticket Trello 6a77e779e5698ef7e7e3afda): crearAsiento loguea el rollback de journal_entries fallido que dejaría un asiento huérfano (sin lanzar) — el rollback ya no es silencioso; defensa preventiva (no se confirmaron huérfanos reales en producción al revisar este ticket) | lib/contabilidad | unit |
| U-146 | withErrorLogging llama a logError con endpoint, error, store_id y user_id al fallar el handler (la causa de un 500 real queda registrada en error_logs) | lib/audit | unit |
| U-147 | withErrorLogging: cuando el handler devuelve una respuesta con status >= 500 sin lanzar excepción, también hace INSERT en error_logs y retorna la respuesta original intacta (mismo status/body, no la reemplaza por el 500 genérico) | lib/audit | unit |
| U-148 | withErrorLogging NO loguea cuando el handler responde con status < 500 (ej. 403) — un error esperado no contamina error_logs | lib/audit | unit |
| U-149 | withErrorLogging: si getStoreId() falla en el path de error, el 500 no se rompe y el registro en error_logs igual se escribe (best-effort del contexto) | lib/audit | unit |
| U-120 | generateBoletaPDF — sin descuento, Subtotal = neto (total − impuesto); no diferencia el código pre-fix (coincide matemáticamente cuando descuento=0), es cobertura de no-regresión | lib/reports/pdf-generator | unit |
| U-121 | REGRESIÓN: generateBoletaPDF — con descuento, Subtotal + IVA sigue sumando exactamente Total (antes daba neto del bruto pre-descuento, no del total) | lib/reports/pdf-generator | unit |
| U-122 | buildBoletaEmailHTML — sin descuento, Subtotal = neto (total − impuesto); no diferencia el código pre-fix (coincide matemáticamente cuando descuento=0), es cobertura de no-regresión | lib/email | unit |
| U-123 | REGRESIÓN: buildBoletaEmailHTML — con descuento, Subtotal + IVA sigue sumando exactamente Total (antes daba neto del bruto pre-descuento, no del total) | lib/email | unit |
| S-40 | REGRESIÓN: calcularTotalCarrito(items, descuento) coincide con state.total() tras el merge real de rehidratación de Zustand persist | stores/pos | unit |
| S-41 | Múltiples set() síncronos consecutivos (addItem en tanda) no pierden mutaciones — el total final refleja todos los items | stores/pos | unit |
| S-42 | Re-aplicar el merge de rehidratación con el mismo contenido (nueva referencia de objeto) es idempotente — no duplica items ni altera el total | stores/pos | unit |
| S-43 | REGRESIÓN (ticket Trello 6a619fafd0aa9aa5ad06b1dd): metodoPago, numeroTransaccion y pagoNc NO se persisten en localStorage (partialize los excluye a propósito) | stores/pos | unit |
| S-44 | REGRESIÓN (ticket Trello 6a619fafd0aa9aa5ad06b1dd): tras guardar con NC activo y rehidratar vía persist.rehydrate() real, metodoPago vuelve a 'efectivo' y pagoNc queda undefined | stores/pos | unit |

## IVA — extracción canónica (IVA-01 a IVA-12)

Archivo: `tests/unit/lib/iva-calculo.test.ts`. Testean los helpers reales
`extraerIva()`/`netoDesdeBruto()` de `src/lib/tax.ts` (fuente única de la regla
"precios brutos, IVA extraído"). Reemplaza la versión anterior del archivo, que
afirmaba la fórmula aditiva obsoleta contra una réplica local.

| ID | Requisito | Lib | Tipo |
|----|-----------|-----|------|
| IVA-01 | REGRESIÓN: $15.458 bruto → IVA $2.468 (extracción), no $2.937 (aditiva) — caso real Whiskas | lib/tax | unit |
| IVA-02 | REGRESIÓN: $23.458 bruto → IVA $3.745, no $4.457 — caso real Whiskas+Bravery 20260622-0E91ECC3 | lib/tax | unit |
| IVA-03 | $119.000 bruto → IVA $19.000, neto $100.000 (valores exactos) | lib/tax | unit |
| IVA-04 | $0 → IVA $0, neto $0 | lib/tax | unit |
| IVA-05 | $1 → IVA $0, neto $1 (fracción descartada, neto absorbe) | lib/tax | unit |
| IVA-06 | IVA y neto enteros para cualquier bruto entero | lib/tax | unit |
| IVA-07 | PROPIEDAD (fast-check): extraerIva(t) + netoDesdeBruto(t) === t ∀ t entero ≥ 0 | lib/tax | property |
| IVA-08 | PROPIEDAD (fast-check): IVA extraído = 19% del neto ±1 peso ∀ t entero ≥ 0 | lib/tax | property |
| IVA-09 | IVA se extrae del total post-descuento ($10.000 −10% → IVA $1.437) | lib/tax | unit |
| IVA-10 | REGRESIÓN: $45.208 → IVA $7.218 siempre, nunca $8.590 (consistencia mayo vs junio) | lib/tax | unit |
| IVA-11 | brutoDesdeNeto: $27.303 neto → $32.491 bruto; redondea decimales antes | lib/tax | unit |
| IVA-12 | PROPIEDAD (fast-check): netoDesdeBruto(brutoDesdeNeto(n)) === n ∀ n entero ≥ 0 | lib/tax | property |

## Margen de ganancia (MRG-01 a MRG-05)

| ID | Descripción | Módulo | Tipo |
|----|-------------|--------|------|
| MRG-01 | margen = (precio − costo) ÷ precio (sobre el precio, no el costo); negativo si pierde, 0 si costo = precio | lib/margen | unit |
| MRG-02 | con oferta activa y precio_oferta > 0 usa el precio de oferta; sin precio de oferta, el normal | lib/margen | unit |
| MRG-03 | granel: precio por kilo vs costo del saco ÷ kilos; margenMinimo toma el menor de unidad y granel | lib/margen | unit |
| MRG-04 | sin costo (null/0) o sin ningún precio → sin margen (null) | lib/margen | unit |
| MRG-05 | precioParaMargen = ⌈costo ÷ (1 − m)⌉ ($10.000 al 30% → $14.286); m fuera de [0, 100) → null; siempre alcanza el margen | lib/margen | unit |


## IVA — cobertura en otras capas (S-20 a S-27, I-405, I-REC-10 a I-REC-12)

Mismo bug de IVA-01/02 (fórmula aditiva vs. extracción), cubierto además en las
capas que consumen `extraerIva()`/`netoDesdeBruto()` en vez de recalcular:
carrito POS, persistencia de la venta y HTML del recibo. IDs ya existían en el
código desde los commits 779a68f/866c60a pero no estaban registrados aquí.

| ID | Requisito | Componente | Tipo |
|----|-----------|------------|------|
| S-20 | impuesto() extrae IVA del subtotal (precio ya incluye IVA) | stores/pos | unit |
| S-21 | impuesto() extrae IVA del total con descuento | stores/pos | unit |
| S-23 | impuesto() coincide con la fórmula del ModalPago (sub − desc) × (0.19/1.19) | stores/pos | unit |
| S-27 | REGRESIÓN: Whiskas 1kg $15.458 con IVA incluido → IVA extraído = $2.468, no $2.937 (aditiva) | stores/pos | unit |
| I-405 | REGRESIÓN: producto $15.458 con IVA incluido → p_impuesto persistido = $2.468, no $2.937 (aditiva) | POST /api/ventas | integration |
| I-REC-10 | Descuento 10% sobre $44.800 muestra "(10%)" y "-$4.480" en el HTML del recibo, no "-$10" | GET /api/recibos/[ventaId] | integration |
| I-REC-11 | Sin descuento el recibo muestra "Neto (sin IVA)" correcto y no duplica TOTAL como Subtotal | GET /api/recibos/[ventaId] | integration |
| I-REC-12 | Con descuento el recibo muestra subtotal c/IVA, descuento, neto y total coherentes | GET /api/recibos/[ventaId] | integration |

---

## Redirects (RD-01 a RD-16)

| ID | Requisito |
|----|-----------|
| RD-01 | /inventario redirige a /inventory (308) |
| RD-02 | /inventario/:path* redirige a /inventory/:path* (308) |
| RD-03 | /clientes redirige a /customers (308) |
| RD-04 | /clientes/:path* redirige a /customers/:path* (308) |
| RD-05 | /ventas redirige a /sales (308) |
| RD-06 | /ventas/:path* redirige a /sales/:path* (308) |
| RD-07 | /proveedores redirige a /suppliers (308) |
| RD-08 | /proveedores/:path* redirige a /suppliers/:path* (308) |
| RD-09 | /compras redirige a /purchases (308) |
| RD-10 | /configuracion redirige a /settings (308) |
| RD-11 | /ajustes redirige a /settings (308) |
| RD-12 | /cuentas-pagar redirige a /payables (308) |
| RD-13 | /cuentas-por-pagar redirige a /payables (308) |
| RD-14 | /reportes redirige a /reports (308) |
| RD-15 | /reportes/prediccion NO debe redirigirse (existe como ruta real) |
| RD-16 | /workers redirige a /vendedores (307, redirect preexistente) |

## Dashboard / Stock Alertas (I-90 a I-93)

| ID | Requisito | Route | Tipo |
|----|-----------|-------|------|
| I-91 | stock === stock_minimo se considera alerta (regresión operador < vs <=) | GET /api/dashboard/stock-alertas | integration |
| I-92 | stock=0, mínimo=0 se considera alerta | GET /api/dashboard/stock-alertas | integration |
| I-93 | REGRESIÓN: con >10 productos bajo mínimo, el campo `total` refleja el conteo real (11), no el largo de `items` recortado a 10 — evita que el dashboard subestime el conteo frente a Inventario | GET /api/dashboard/stock-alertas | integration |

## Dashboard Alerts Component (DA-01 a DA-06)

| ID | Requisito | Componente | Tipo |
|----|-----------|------------|------|
| DA-01 | Sin alertas → widget muestra "Todo el stock sobre mínimo" | AnaliticaTab | component |
| DA-02 | Con alertas → lista productos y contador | AnaliticaTab | component |
| DA-03 | stock === stock_minimo se considera alerta (regresión) | AnaliticaTab | component |
| DA-04 | stock=0, mínimo=0 se considera alerta | AnaliticaTab | component |
| DA-05 | fetch de stock-alertas falla → widget vacío sin error | AnaliticaTab | component |
| DA-06 | REGRESIÓN: con >10 alertas, el contador del badge usa `total` (conteo real) y no `items.length` (lista recortada a 10) | AnaliticaTab | component |
| DA-07 | REGRESIÓN (ticket Trello 6a77edec41f13cebd89d3d1e): los KPICard reales muestran las métricas corregidas del endpoint — "Transacciones" neta (1) y "Ticket promedio" ($8.990) consistente con "Ventas hoy" en el escenario del ticket (3 ventas, 2 devueltas) | AnaliticaTab | component |
| DA-08 | Con N transacciones, la tarjeta muestra el conteo y el promedio formateado según el payload del endpoint | AnaliticaTab | component |
| DA-09 | Sin ventas (0/0/$0) la UI no muestra NaN | AnaliticaTab | component |
| DA-11 | REGRESIÓN (ticket 6a77ef3a0ed45ac54505c62a): vencimiento de producto muestra la fecha almacenada sin desfase de 1 día ("vence 01-05-2026", no "30-04-2026" por parseo UTC) | AnaliticaTab | component |
| DA-12 | REGRESIÓN (ticket 6a77ef3a0ed45ac54505c62a): lote que vence HOY muestra "vence en 0 días" (no "-1 días" por desfase UTC en el parseo de `lotes.proximos`) | AnaliticaTab | component |
| DA-13 | Top 5 productos hoy: cantidad con coma decimal y hasta 2 decimales (1,02); enteros sin decimales; vacío "Sin ventas hoy" | TopProductos | component |

## POS Page Cache y auto-asignación de vendedor (PP-05 a PP-11)

PP-07 a PP-11: regresión "Ventas hoy $0" — el useEffect de pos/page.tsx que
auto-asigna workerClerkId al userId de la sesión (ver también I-68, I-409,
I-410). Archivo: tests/components/pos-worker-auto-assign.test.tsx.
Renombrados desde PC-01..05: ese prefijo está reservado para tests de
Carrito (ver sección siguiente) y colisionaba con PC-05 ya registrado ahí.

| ID | Requisito | Componente | Tipo |
|----|-----------|------------|------|
| PP-05 | Completar venta invalida ["productos"] y ["ventas"] con refetchType "all" (actualizado 2026-11-25: ["inventario"] y ["productos"] sin refetchType "all", ver C-119) | POSPage | component |
| PP-06 | REGRESIÓN: el botón Cobrar computa el total con calcularTotalCarrito(items, descuento) del mismo render, coincide con la suma de subtotales menos descuento | POSPage | component |
| PP-07 | useEffect asigna workerClerkId al userId cuando el componente monta | POSPage | component |
| PP-08 | useEffect no asigna worker cuando userId es null (Clerk loading) | POSPage | component |
| PP-09 | useEffect asigna worker cuando userId cambia de null a un valor (Clerk carga después) | POSPage | component |
| PP-10 | useEffect no sobreescribe workerClerkId si ya se inicializó para el mismo userId (preserva selección manual) | POSPage | component |
| PP-11 | REGRESIÓN: useEffect resetea worker cuando un usuario diferente se loguea (cambio de turno) | POSPage | component |
| PP-12 | El stock en la grilla de productos (SearchProductos real, no mockeado) se actualiza automáticamente tras una venta exitosa, sin recargar la página — investigado como reporte de bug, no reprodujo contra el código actual; test agregado como regresión permanente | POSPage | component |
| PP-13 | clearCart se llama tras venta exitosa y botón Cobrar cambia a Carrito vacío (regresión: carrito no se limpiaba tras venta) | POSPage | component |
| PP-14 | REGRESIÓN: Procesar venta invalida ["inventario"], ["productos"] y ["lotes"] (stock descontado debe reflejarse en inventario/lotes sin recargar) (actualizado 2026-11-25: ["inventario"] y ["productos"] sin refetchType "all", ver C-119) | POSPage | component |
| PP-15 | REGRESIÓN (ticket Trello 6a61a067a9350a401550e770): dos intentos de "Cobrar" sin reabrir el modal envían la misma idempotencyKey | POSPage | component |
| PP-16 | reabrir el modal de cobro genera una idempotencyKey distinta a la anterior | POSPage | component |
| PP-17 | REGRESIÓN (ticket Trello 6a76cba663fe913460f537d0): la popup del recibo tras el cobro se abre con "noopener" para que window.print() no bloquee el renderer del POS (freeze 10-60s) | POSPage | component |

## POS Carrito — footer tras rehidratación (PC-05 a PC-15)

Regresión: el footer del carrito (Subtotal/Descuento/IVA/Total) mostraba "$0"
tras recargar /pos con un carrito persistido en localStorage, porque
Carrito.tsx llamaba a los getters `subtotal()`/`impuesto()`/`total()` del store
(que leen `get()` en el momento de la invocación) en vez de derivarlos de los
`items`/`descuento` ya destructurados en el mismo render — ver la invariante
documentada en `src/stores/pos.ts`. PC-13 usa el mecanismo real de rehidratación
de Zustand persist en vez de simular el estado con `setState()` — verificado que
`hydrate()` es SÍNCRONO para `localStorage` (no asíncrono, corrección sobre la
suposición original — ver comentario en el archivo). PC-14/PC-15 reproducen,
con `renderToString` + `hydrateRoot` + `act` reales, el mecanismo que sí puede
desincronizar servidor y cliente: `useSyncExternalStore`'s `getServerSnapshot`
fijado al estado pre-hidratación de `persist`.

| ID | Requisito | Componente | Tipo |
|----|-----------|------------|------|
| PC-05 | Muestra subtotal neto (sin IVA) cuando hay items en el carrito | Carrito | component |
| PC-06 | Subtotal neto se actualiza al agregar múltiples items | Carrito | component |
| PC-07 | Subtotal neto con descuento muestra neto correcto | Carrito | component |
| PC-08 | Footer correcto en el primer render con el carrito ya rehidratado (simulado), sin interacción del usuario | Carrito | component |
| PC-09 | Escenario adyacente "crear": tras rehidratar, addItem recalcula el total con el item nuevo incluido | Carrito | component |
| PC-10 | Escenario adyacente "editar": tras rehidratar, updateQuantity recalcula el total del item persistido | Carrito | component |
| PC-11 | Escenario adyacente "requests concurrentes": múltiples addItem síncronos tras rehidratar no pierden ninguna mutación | Carrito | component |
| PC-12 | Escenario adyacente "re-guardado sin cambios": re-aplicar la misma rehidratación (nueva referencia, mismos datos) mantiene el total correcto | Carrito | component |
| PC-13 | REGRESIÓN (rehidratación REAL de Zustand persist, no simulada): con carrito persistido en localStorage, el footer converge al total real tras la rehidratación real de persist | Carrito | component |
| PC-14 | REGRESIÓN (SSR + hydrateRoot reales): servidor sin localStorage (carrito vacío) + hidratación con carrito persistido converge al total real ($15.458) sin waitFor | Carrito | component |
| PC-15 | Sin carrito persistido, SSR + hydrateRoot reales mantienen el estado vacío coherente (no inventa contenido) | Carrito | component |
| PC-16 | MEJORA (ticket Trello 6a62eb2efd10640e778299af): descuento manual sin cliente con fidelización → etiqueta genérica "Descuento (X%)" | Carrito | component |
| PC-17 | MEJORA: descuento subido manualmente por sobre el nivel de fidelización auto-aplicado → etiqueta genérica, no "Descuento fidelización" | Carrito | component |

## Devolución Modal Cache (DV-14)

| ID | Requisito | Componente | Tipo |
|----|-----------|------------|------|
| DV-14 | Confirmar devolución invalida ["venta", id], ["ventas"], ["notas-credito", id], ["saldo", clienteId], ["inventario"], ["productos"] y ["lotes"] con refetchType "all" (actualizado 2026-11-25: ["inventario"] y ["productos"] sin refetchType "all", ver C-119) | DevolucionModal | component |

## Devolución Modal Motivo (DV-15 a DV-17)

Regresión: el ModalOverlay llamaba `focus()` en el overlay en cada re-render porque `onClose`
cambiaba de referencia, robando el foco del input de motivo. El fix estabilizó la dependencia
del efecto a solo `[open]`, usando una ref para `onClose` (commit 1270b13; ver también MO-01 a
MO-06 en ModalOverlay.test.tsx e IV-02/IV-03 para la misma regresión en InventoryPage).
DV-15/DV-16 verifican el valor final con un solo `fireEvent.change` (todo el texto de una vez),
lo que no ejercita el mecanismo real (re-render por cada keystroke). DV-17 cierra ese gap
verificando directamente que `ModalOverlay` (real, no mockeado en este archivo) no vuelve a
llamar `focus()` tras un cambio de estado — el mecanismo exacto del bug.

| ID | Requisito | Componente | Tipo |
|----|-----------|------------|------|
| DV-15 | REGRESIÓN: motivo completo con acentos se envía en el body del fetch | DevolucionModal | component |
| DV-16 | REGRESIÓN: motivo vacío se envía como null en el body | DevolucionModal | component |
| DV-17 | REGRESIÓN: escribir en Motivo no vuelve a robar el foco del ModalOverlay real | DevolucionModal | component |
| DV-18 | MEJORA (ticket Trello 6a62eb3057bc5972b4ca8dcc): motivo con menos de 5 caracteres muestra error y bloquea "Confirmar devolución" sin llamar al API | DevolucionModal | component |
| DV-19 | REGRESIÓN (ticket Trello 6a76cc3f6fc812dda0a2ce43): el POST a /api/notas-credito falla (ej. 500 del RPC crear_nota_credito_tx) → el modal muestra el mensaje de error vía role="alert" y permanece abierto para reintentar (antes quedaba en silencio sin feedback) | DevolucionModal | component |
| DV-20 | REGRESIÓN (ticket Trello 6a76cba663fe913460f537d0): la popup de la NC se abre con "noopener" para que window.print() no bloquee el renderer de la pestaña origen | DevolucionModal | component |

## LotesPanel — formulario de Lote, Notas (LP-01 a LP-03)

Tercera superficie con el mismo bug de raíz (ModalOverlay, commit 1270b13):
`onClose={() => { setShowForm(false); setEditando(null); }}` es una función
inline con referencia nueva en cada render, igual que DevolucionModal e
InventoryPage. LotesPanel nunca tuvo test de componente propio — este
archivo (`tests/components/LotesPanel.test.tsx`) es nuevo. LP-01 usa el
mismo mecanismo de verificación que DV-17 (conteo de llamadas a `focus()`
del ModalOverlay real); LP-02/LP-03 son el equivalente a DV-15/DV-16 para el
campo Notas del formulario de Agregar/Editar Lote.

| ID | Requisito | Componente | Tipo |
|----|-----------|------------|------|
| LP-01 | REGRESIÓN: escribir en Notas no vuelve a robar el foco del ModalOverlay real | LotesPanel | component |
| LP-02 | REGRESIÓN: el texto completo de Notas se envía en el body del POST /api/lotes, no truncado | LotesPanel | component |
| LP-03 | Notas vacío se envía como null en el body del POST | LotesPanel | component |
| LP-04 | REGRESIÓN: crear lote invalida ["inventario"] y ["productos"] (actualizado 2026-11-25: ["inventario"] y ["productos"] sin refetchType "all", ver C-119) (inventario y POS reflejan stock recalculado desde lotes sin recargar) | LotesPanel | component |
| LP-05 | REGRESIÓN: editar lote invalida ["inventario"] y ["productos"] (actualizado 2026-11-25: ["inventario"] y ["productos"] sin refetchType "all", ver C-119) | LotesPanel | component |
| LP-06 | REGRESIÓN: desactivar lote invalida ["inventario"] y ["productos"] (actualizado 2026-11-25: ["inventario"] y ["productos"] sin refetchType "all", ver C-119) | LotesPanel | component |

## ModalOverlay — foco y cierre (MO-01 a MO-06)

| ID | Requisito | Componente | Tipo |
|----|-----------|------------|------|
| MO-01 | Renderiza children cuando open=true | ModalOverlay | component |
| MO-02 | No renderiza cuando open=false | ModalOverlay | component |
| MO-03 | Llama onClose al hacer click fuera | ModalOverlay | component |
| MO-04 | NO llama onClose al hacer click dentro | ModalOverlay | component |
| MO-05 | Llama onClose al presionar Escape | ModalOverlay | component |
| MO-06 | Solo enfoca el overlay cuando se abre, no en re-renders con onClose distinto | ModalOverlay | component |

## ModalCliente — fidelización descuento automático (MC-27 a MC-31)

Regresión: al confirmar un cliente existente en el POS, el descuento de fidelización
no se aplicaba automáticamente porque `handleConfirm` leía `fidelizacion?.descuento_actual`
de una TanStack Query que podía no haber completado, pasando `0` en vez del valor real.
Se corrigió usando `await refetchFid()` dentro de `handleConfirm`. A nivel de store,
`setCliente()` guardaba `fidelizacionDescuento` pero nunca escribía `descuento` (el
campo que consume `calcularTotalCarrito`) — corregido en `stores/pos.ts` (ver S-28 a
S-31 en `tests/unit/lib/pos-store.test.ts`). MC-27 a MC-30 prueban la capa de
ModalCliente con `@/stores/pos` mockeado (verifican los argumentos pasados a
`setCliente`); MC-31 cierra el último eslabón: store real (sin mock) + ModalCliente
real + Carrito real, verificando que el total mostrado en pantalla queda descontado
sin ninguna acción manual del vendedor.

| ID | Requisito | Componente | Tipo |
|----|-----------|------------|------|
| MC-27 | REGRESIÓN: confirmar cliente con descuento_actual=10 aplica 10 como fidelizacionDescuento | ModalCliente | component |
| MC-28 | REGRESIÓN: confirmar cliente sin fidelización pasa descuento 0 | ModalCliente | component |
| MC-29 | REGRESIÓN: confirmar cuando fidelización retorna null aplica descuento 0 | ModalCliente | component |
| MC-30 | REGRESIÓN: confirmar con mascota seleccionada y descuento 10% | ModalCliente | component |
| MC-31 | REGRESIÓN (punta a punta, store real): confirmar cliente con 10% de fidelización descuenta el total mostrado en Carrito sin clic manual, con etiqueta "Descuento fidelización (10%)" (ticket Trello 6a62eb2efd10640e778299af) | ModalCliente + Carrito | component |

## Optimizador IA de Vencimientos — integración (I-AI-01 a I-AI-18)

Regresión verificada contra datos reales de producción (26-05-2026): una
recomendación cacheada referenciaba "Alimento Perro Pro Plan 3kg"
(`activo=false` en el catálogo actual) — I-AI-09 cubre exactamente ese caso
(producto inactivo/eliminado). I-AI-13 cubre una variante adyacente
descubierta al revisar la completitud del fix: un producto **activo** cuyo
`fecha_vencimiento` se limpió (seguimiento de vencimiento desactivado) tras
el análisis cacheado — sin este fix, `dias_hasta_vencer` quedaba con el
valor cacheado obsoleto en vez de marcarse como obsoleto igual que un
producto inactivo.

I-AI-14 a I-AI-18 cubren un defecto distinto reportado en Inventario >
Optimizador de Vencimientos: GET refresca Días/Stock contra el catálogo
actual, pero razon/mensaje_whatsapp/urgencia/estrategia/descuento del LLM
no se regeneran — quedan del análisis original. Sin señal por fila, la
misma fila mostraba texto "vence en 1 día, 90 unidades" junto a columnas
Días=105/Stock=101 sin ninguna advertencia visible (el badge global "Puede
estar desactualizado" solo depende de la antigüedad de `created_at`, no de
si esa fila específica cambió). El fix persiste `fecha_vencimiento` junto a
cada recomendación al analizar (I-AI-18) y en GET compara stock/
fecha_vencimiento cacheados contra el catálogo actual para marcar
`datos_desactualizados` por fila (I-AI-14, I-AI-15), sin falsos positivos en
el caso feliz (I-AI-16) ni en análisis cacheados antes de este fix que no
tienen `fecha_vencimiento` persistida (I-AI-17).

| ID | Requisito | Route | Tipo |
|----|-----------|-------|------|
| I-AI-01 | POST rechaza no autenticado con 401 | POST /api/ai/vencimientos/optimizar | integration |
| I-AI-02 | POST rechaza storeWorker con 403 | POST /api/ai/vencimientos/optimizar | integration |
| I-AI-03 | POST retorna 503 si OPENROUTER_API_KEY no configurada | POST /api/ai/vencimientos/optimizar | integration |
| I-AI-04 | POST retorna recomendaciones vacías si no hay productos próximos a vencer | POST /api/ai/vencimientos/optimizar | integration |
| I-AI-05 | POST llama a analizarVencimientosConIA y retorna recomendaciones | POST /api/ai/vencimientos/optimizar | integration |
| I-AI-06 | POST incluye unidades_vendidas_30d en datos al LLM | POST /api/ai/vencimientos/optimizar | integration |
| I-AI-07 | POST retorna 502 si el LLM lanza error | POST /api/ai/vencimientos/optimizar | integration |
| I-AI-08 | POST filtra producto_id que LLM alucinó (no existe en input) | POST /api/ai/vencimientos/optimizar | integration |
| I-AI-09 | GET filtra recomendaciones cacheadas de inactivos y reporta productos_obsoletos | GET /api/ai/vencimientos/optimizar | integration |
| I-AI-10 | Reintenta una vez cuando el primer intento hace timeout y el segundo responde | POST /api/ai/vencimientos/optimizar | integration |
| I-AI-11 | Retorna 502 si ambos intentos (original + reintento) hacen timeout | POST /api/ai/vencimientos/optimizar | integration |
| I-AI-12 | No reintenta cuando el error no es de timeout (ej. API key inválida) | POST /api/ai/vencimientos/optimizar | integration |
| I-AI-13 | REGRESIÓN: GET trata como obsoleta una recomendación de un producto activo sin fecha_vencimiento (seguimiento de vencimiento desactivado) | GET /api/ai/vencimientos/optimizar | integration |
| I-AI-14 | REGRESIÓN: GET marca datos_desactualizados=true cuando el stock cambió desde el análisis | GET /api/ai/vencimientos/optimizar | integration |
| I-AI-15 | REGRESIÓN: GET marca datos_desactualizados=true cuando fecha_vencimiento cambió desde el análisis (nuevo lote) | GET /api/ai/vencimientos/optimizar | integration |
| I-AI-16 | GET no marca datos_desactualizados cuando stock y fecha_vencimiento coinciden con el análisis cacheado | GET /api/ai/vencimientos/optimizar | integration |
| I-AI-17 | Análisis cacheado sin fecha_vencimiento persistida (previo al fix) no genera falso positivo por fecha | GET /api/ai/vencimientos/optimizar | integration |
| I-AI-18 | POST persiste fecha_vencimiento del producto en cada recomendación guardada | POST /api/ai/vencimientos/optimizar | integration |

## OpenRouter — analizarVencimientosConIA (U-OR-01 a U-OR-07)

| ID | Requisito | Lib | Tipo |
|----|-----------|-----|------|
| U-OR-01 | LLamada a OpenRouter incluye Authorization y HTTP-Referer | lib/openrouter | unit |
| U-OR-02 | LLM responde JSON válido → array de recomendaciones | lib/openrouter | unit |
| U-OR-03 | Respuesta envuelta en ```json ... ``` se limpia correctamente | lib/openrouter | unit |
| U-OR-04 | HTTP 401 → error con mensaje "API key inválida" | lib/openrouter | unit |
| U-OR-05 | LLM devuelve texto no parseable → error "no parseable" | lib/openrouter | unit |
| U-OR-06 | Entrada con urgencia inválida se descarta, válidas se conservan | lib/openrouter | unit |
| U-OR-07 | Timeout 20s en fetch a OpenRouter → error "no respondió a tiempo" | lib/openrouter | unit |

## OpenRouter — recomendarProductosEnPOS (U-REC-01 a U-REC-11)

| ID | Requisito | Lib | Tipo |
|----|-----------|-----|------|
| U-REC-01 | LLamada a OpenRouter incluye cabeceras correctas | lib/openrouter | unit |
| U-REC-02 | Retorna exactamente N recomendaciones (máx 3) | lib/openrouter | unit |
| U-REC-03 | Entrada con urgencia inválida se descarta | lib/openrouter | unit |
| U-REC-04 | LLM devuelve texto no parseable → error | lib/openrouter | unit |
| U-REC-05 | Bloques markdown ```json se limpian | lib/openrouter | unit |
| U-REC-06 | Limita a 3 recomendaciones aunque LLM devuelva más | lib/openrouter | unit |
| U-REC-07 | Timeout 20s en fetch a OpenRouter → error "no respondió a tiempo" | lib/openrouter | unit |
| U-REC-08 | El prompt pide {"recomendaciones": [...]} (coherente con response_format json_object), no un array suelto | lib/openrouter | unit |
| U-REC-09 | Acepta la respuesta {recomendaciones: [...]} | lib/openrouter | unit |
| U-REC-10 | REGRESIÓN: una sola recomendación devuelta como objeto raíz se acepta (antes "estructura de respuesta inválida") | lib/openrouter | unit |
| U-REC-11 | Objeto sin array ni recomendación, `null` o primitivo → "estructura de respuesta inválida" (no TypeError) | lib/openrouter | unit |

## OptimizadorVencimientosTab (C-OPT-01 a C-OPT-15)

| ID | Requisito | Componente | Tipo |
|----|-----------|------------|------|
| C-OPT-01 | Botón 'Analizar con IA' e input de días se renderizan | OptimizadorVencimientosTab | component |
| C-OPT-02 | Spinner visible mientras analiza | OptimizadorVencimientosTab | component |
| C-OPT-03 | Tabla con recomendaciones después del análisis | OptimizadorVencimientosTab | component |
| C-OPT-04 | Badge de urgencia 'alta' tiene clase rojo | OptimizadorVencimientosTab | component |
| C-OPT-05 | Botón 'Aplicar descuento' llama PATCH y muestra ✓ Aplicado | OptimizadorVencimientosTab | component |
| C-OPT-06 | Botón WhatsApp copia mensaje al portapapeles | OptimizadorVencimientosTab | component |
| C-OPT-07 | Estado vacío cuando no hay productos próximos a vencer | OptimizadorVencimientosTab | component |
| C-OPT-08 | Servidor retorna HTML en vez de JSON → error amigable (no Unexpected token '<') | OptimizadorVencimientosTab | component |
| C-OPT-09 | Muestra advertencia cuando productos_obsoletos > 0 (recomendaciones filtradas por catálogo obsoleto) | OptimizadorVencimientosTab | component |
| C-OPT-10 | Timeout defensivo del cliente (55s) ante backend que no responde → mensaje amigable | OptimizadorVencimientosTab | component |
| C-OPT-11 | REGRESIÓN: fila muestra aviso "Texto desactualizado" cuando datos_desactualizados=true (texto de análisis viejo junto a columnas Días/Stock en vivo) | OptimizadorVencimientosTab | component |
| C-OPT-12 | Fila NO muestra aviso cuando datos_desactualizados es false/ausente | OptimizadorVencimientosTab | component |
| C-OPT-13 | REGRESIÓN: botón "Aplicar descuento" deshabilitado cuando datos_desactualizados=true (no debe permitir aplicar precio obsoleto) | OptimizadorVencimientosTab | component |
| C-OPT-14 | REGRESIÓN: handleAplicarDescuento no ejecuta PATCH cuando datos_desactualizados=true (muestra error en vez de mutar producto) | OptimizadorVencimientosTab | component |
| C-OPT-15 | REGRESIÓN: botón "Aplicar descuento" en diálogo de detalle deshabilitado cuando datos_desactualizados=true | OptimizadorVencimientosTab | component |

## RecomendacionesIA (C-REC-01 a C-REC-11)

| ID | Requisito | Componente | Tipo |
|----|-----------|------------|------|
| C-REC-01 | No renderiza cuando clienteId es undefined | RecomendacionesIA | component |
| C-REC-02 | Muestra 'Buscando sugerencias' mientras carga | RecomendacionesIA | component |
| C-REC-03 | Muestra nombre, razón y precio de cada recomendación | RecomendacionesIA | component |
| C-REC-04 | Botón + llama a addItem del store | RecomendacionesIA | component |
| C-REC-05 | API retorna error → muestra 'Sin sugerencias disponibles' | RecomendacionesIA | component |
| C-REC-06 | Badges de urgencia con colores correctos | RecomendacionesIA | component |
| C-REC-07 | Botón cambia a ✓ después de agregar producto | RecomendacionesIA | component |
| C-REC-08 | No recarga cuando items cambian (solo clienteId/mascotaId) | RecomendacionesIA | component |
| C-REC-09 | Servidor retorna HTML en vez de JSON → 'Sin sugerencias disponibles' (previene Unexpected token '<') | RecomendacionesIA | component |
| C-REC-10 | REGRESIÓN: muestra 'Buscando sugerencias' inmediatamente al seleccionar cliente, antes del debounce de 800ms — evita layout shift que empuja el botón "Cobrar" en pos/page.tsx | RecomendacionesIA | component |
| C-REC-11 | REGRESIÓN: sin recomendaciones tras cargar → muestra mensaje neutral en vez de desmontarse (evita el salto inverso del layout) | RecomendacionesIA | component |

## DialogContent — scroll en viewports pequeños (DLG-01 a DLG-02)

| ID     | Descripción                                              | Componente       | Tipo      |
|--------|----------------------------------------------------------|------------------|-----------|
| DLG-01 | DialogContent lleva clase `overflow-y-auto`              | `dialog.tsx`     | component |
| DLG-02 | DialogContent lleva clase `max-h-[85vh]`                 | `dialog.tsx`     | component |
| DLG-03 | Un ancho `sm:max-w-*` reemplaza el `sm:max-w-sm` de la base (un `max-w-*` sin prefijo no lo hace); sin className se mantiene `sm:max-w-sm` | `dialog.tsx` | component |

## Convención de IDs

- `I-NNN` — test de integración de ruta API
- `SEC-NN` — test de seguridad
- `U-NN` — test unitario de lib
- `PROP-NN` — test de propiedad (fast-check)
- `COD-NN` — test de componente de orden de compra
- `VS-NN` — test de componente de historial de ventas
- `RD-NN` — test de redirección de ruta
- `DA-NN` — test de componente de dashboard / alertas (AnaliticaTab)
- `IVA-NN` — test de la fórmula canónica de IVA (lib/tax)
- `PP-NN` — test de componente de POSPage
- `PC-NN` — test de componente de Carrito (POS)
- `IV-NN` — test de componente de InventoryPage
- `MC-NN` — test de componente de ModalCliente
- `DV-NN` — test de componente de DevolucionModal
- `S-NN` — test de store (Zustand)
- `I-REC-NN` — test de integración de GET /api/recibos/[ventaId]
- `LP-NN` — test de componente de LotesPanel
- `I-NCC-NN` — test unitario de lineasNotaCreditoCOGS (lib/contabilidad/generador-asientos)
- `I-NCC-INT-NN` — test de integración del reverso de COGS en POST /api/notas-credito
- `I-NCC-BF-NN` — test de integración del reverso de COGS en el backfill de NC
- `I-BF-NN` — test de integración del backfill de pagos a proveedor y liquidaciones de canal
- `I-SRV-NN` — test de integración de las rutas /api/servicios y /api/servicios/[id]/horarios
- `U-SRV-NN` — test unitario de los schemas Zod de servicios (src/lib/validation/servicios.ts)
- `I-CITA-NN` — test de integración de /api/citas, /api/servicios/[id]/disponibilidad y /api/servicios/[id]/excepciones
- `U-CITA-NN` — test unitario de lib/disponibilidad y de los schemas Zod de citas (src/lib/validation/citas.ts)
- `COB-NN` — test de componente de ModalCobroCita (cobro de cita, Fase 4)
- `SRVC-NN` — test de componente de ServiciosTab (campo/badge de precio, Fase 4)

Al agregar un test nuevo, asignar el próximo ID disponible en la categoría correspondiente y registrarlo aquí antes de hacer commit.

## Servicios (I-SRV-01 a I-SRV-29 y I-SRV-57 a I-SRV-65, U-SRV-01 a U-SRV-17, PROP-04)

Servicios agendables (peluquería y similares) — Fase 1 de configuración
administrativa (catálogo + horario semanal). Ver `docs/plan_servicios.md`.

### Integración — /api/servicios

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-SRV-01 | Sin sesión → 401 | GET /api/servicios | integration |
| I-SRV-02 | Autenticado sin rol admin → 200 con array | GET /api/servicios | integration |
| I-SRV-03 | Filtra por store_id y activo=true | GET /api/servicios | integration |
| I-SRV-04 | Error de DB → 500 | GET /api/servicios | integration |
| I-SRV-05 | Sin sesión → 401 | POST /api/servicios | integration |
| I-SRV-06 | Rol worker (sin admin) → 403 | POST /api/servicios | integration |
| I-SRV-07 | duracion_minutos: 0 → 400 | POST /api/servicios | integration |
| I-SRV-29 | duracion_minutos: 45 (entero fuera del enum 30/60/90) → 400 | POST /api/servicios | integration |
| I-SRV-08 | Body con store_id de otra tienda → se ignora, persiste con store_id del contexto → 201 | POST /api/servicios | integration |
| I-SRV-09 | Nombre duplicado → 409 | POST /api/servicios | integration |
| I-SRV-10 | Payload válido → 201 | POST /api/servicios | integration |
| I-SRV-11 | Servicio de otra tienda (PGRST116) → 404 | GET /api/servicios/[id] | integration |
| I-SRV-12 | Servicio existente → 200 con servicio_horarios anidado y ordenado por dia_semana | GET /api/servicios/[id] | integration |
| I-SRV-13 | Sin sesión → 401 | PATCH /api/servicios/[id] | integration |
| I-SRV-14 | Rol worker → 403 | PATCH /api/servicios/[id] | integration |
| I-SRV-15 | Servicio de otra tienda → 404 | PATCH /api/servicios/[id] | integration |
| I-SRV-16 | PATCH sin descripcion no la modifica (solo cambia activo) | PATCH /api/servicios/[id] | integration |
| I-SRV-17 | duracion_minutos inválida → 400 | PATCH /api/servicios/[id] | integration |
| I-SRV-18 | Soft delete — assert update({activo:false}), nunca .delete() | DELETE /api/servicios/[id] | integration |
| I-SRV-19 | Servicio de otra tienda → 404 | DELETE /api/servicios/[id] | integration |
| I-SRV-20 | Servicio de otra tienda → 404 | GET /api/servicios/[id]/horarios | integration |
| I-SRV-21 | Servicio sin horarios configurados → 200 array vacío | GET /api/servicios/[id]/horarios | integration |
| I-SRV-22 | Sin sesión → 401 | PUT /api/servicios/[id]/horarios | integration |
| I-SRV-23 | Rol worker → 403 | PUT /api/servicios/[id]/horarios | integration |
| I-SRV-24 | Algún día con hora_inicio >= hora_fin → 400 | PUT /api/servicios/[id]/horarios | integration |
| I-SRV-25 | Día repetido en el array → 400 | PUT /api/servicios/[id]/horarios | integration |
| I-SRV-26 | Payload válido (7 días) → 200, respuesta ordenada, RPC con p_store_id del contexto | PUT /api/servicios/[id]/horarios | integration |
| I-SRV-27 | Servicio de otra tienda → 404 (RPC error.code P0002) | PUT /api/servicios/[id]/horarios | integration |
| I-SRV-28 | Array vacío → 200 (limpia el horario completo) | PUT /api/servicios/[id]/horarios | integration |
| I-SRV-57 | Precio ausente → 400 (obligatorio desde Fase 4) | POST /api/servicios | integration |
| I-SRV-58 | Precio <= 0 → 400 | POST /api/servicios | integration |

### Unit Zod — schemas de servicios

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| U-SRV-01 | Payload válido → success | ServicioCreateSchema | unit |
| U-SRV-02 | Nombre 1 carácter → fail | ServicioCreateSchema | unit |
| U-SRV-03 | duracion_minutos: 0 → fail | ServicioCreateSchema | unit |
| U-SRV-04 | duracion_minutos: 481 → fail | ServicioCreateSchema | unit |
| U-SRV-05 | duracion_minutos: 45.5 → fail (no está en {30,60,90}) | ServicioCreateSchema | unit |
| U-SRV-13 | duracion_minutos: 45 (entero válido pero fuera del enum) → fail | ServicioCreateSchema | unit |
| U-SRV-14 | duracion_minutos: 60 → success | ServicioCreateSchema | unit |
| U-SRV-15 | duracion_minutos: 90 → success | ServicioCreateSchema | unit |
| U-SRV-16 | Precio ausente → fail (obligatorio desde Fase 4) | ServicioCreateSchema | unit |
| U-SRV-17 | Precio 0 o negativo → fail | ServicioCreateSchema | unit |
| U-SRV-06 | 09:00 → 18:00 → success | ServicioHorarioItemSchema | unit |
| U-SRV-07 | 18:00 → 09:00 (invertido) → fail | ServicioHorarioItemSchema | unit |
| U-SRV-08 | Formatos inválidos (9:00, 25:00, 09:60) → fail | ServicioHorarioItemSchema | unit |
| U-SRV-09 | dia_semana 0 y 8 → fail | ServicioHorarioItemSchema | unit |
| U-SRV-10 | Día repetido → fail | ServicioHorariosReplaceSchema | unit |
| U-SRV-11 | Array de 8 elementos → fail | ServicioHorariosReplaceSchema | unit |
| U-SRV-12 | Array vacío → success | ServicioHorariosReplaceSchema | unit |

### Property — PROP-04

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| PROP-04 | servicio_horarios: invariante hora_inicio < hora_fin (aceptado iff true) | ServicioHorarioItemSchema / property-invariants.test.ts | property |

## Citas — Fase 2/3 (I-CITA-01 a I-CITA-56, U-CITA-01 a U-CITA-28, NCF-01 a NCF-07, CTB-01 a CTB-04, PROP-05)

Citas de clientes contra servicios configurados en Fase 1. Migración
`066_citas.sql`. Decisiones §9 del plan aprobadas por el usuario
(2026-08-02). Crear/cancelar/completar NO requiere admin (§9a); solo las
excepciones son admin-only.

### Integración — /api/citas

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-CITA-01 | Sin sesión → 401 | POST /api/citas | integration |
| I-CITA-02 | cliente_id de otra tienda (RPC P0002) → 404 | POST /api/citas | integration |
| I-CITA-03 | servicio_id de otra tienda o inactivo (RPC P0002) → 404 | POST /api/citas | integration |
| I-CITA-04 | mascota_id que no pertenece al cliente (RPC P0002) → 404 | POST /api/citas | integration |
| I-CITA-05 | Horario fuera de la ventana (RPC PS001) → 422 | POST /api/citas | integration |
| I-CITA-06 | Día sin servicio_horarios configurado (RPC PS001) → 422 | POST /api/citas | integration |
| I-CITA-07 | Excepción cerrado=true ese día (RPC PS001) → 422 | POST /api/citas | integration |
| I-CITA-08 | Conflicto: horario ya ocupado (RPC PS002) → 409 | POST /api/citas | integration |
| I-CITA-09 | Payload válido → 201; p_store_id/p_created_by del contexto, no del body | POST /api/citas | integration |
| I-CITA-10 | hora_inicio formato inválido → 400 | POST /api/citas | integration |
| I-CITA-11 | fecha formato inválido → 400 | POST /api/citas | integration |
| I-CITA-12 | mascota_id ausente → 201 (opcional) | POST /api/citas | integration |
| I-CITA-13 | Sin sesión → 401 | GET /api/citas | integration |
| I-CITA-14 | Filtra por store_id | GET /api/citas | integration |
| I-CITA-15 | Filtros opcionales (fecha/servicio_id/cliente_id/estado) como .eq() adicionales | GET /api/citas | integration |
| I-CITA-16 | Query param con formato inválido → 400 | GET /api/citas | integration |
| I-CITA-17 | Cita de otra tienda → 404 | GET /api/citas/[id] | integration |
| I-CITA-18 | Cita existente → 200 con joins cliente/mascota/servicio | GET /api/citas/[id] | integration |
| I-CITA-19 | Sin sesión → 401 | PATCH /api/citas/[id] | integration |
| I-CITA-20 | cancelar con motivo → 200, estado cancelada; RPC con p_cancelado_por del contexto | PATCH /api/citas/[id] | integration |
| I-CITA-21 | Cancelar cita ya cancelada (RPC PS003) → 409 | PATCH /api/citas/[id] | integration |
| I-CITA-22 | Cancelar cita ya completada (RPC PS003) → 409 | PATCH /api/citas/[id] | integration |
| I-CITA-23 | Cancelar cita de otra tienda (RPC P0002) → 404 | PATCH /api/citas/[id] | integration |
| I-CITA-24 | Cancelar sin motivo → 400 (Zod) | PATCH /api/citas/[id] | integration |
| I-CITA-25 | completar sobre cita confirmada → 200 | PATCH /api/citas/[id] | integration |
| I-CITA-26 | no_show sobre cita confirmada → 200 | PATCH /api/citas/[id] | integration |
| I-CITA-27 | completar sobre cita ya cancelada → 409 | PATCH /api/citas/[id] | integration |
| I-CITA-28 | accion no reconocida → 400 (Zod) | PATCH /api/citas/[id] | integration |
| I-CITA-29 | Cita de otra tienda con completar → 404 | PATCH /api/citas/[id] | integration |
| I-CITA-46 | POST sin encargado_id → 400 (ahora obligatorio, Fase 3) | POST /api/citas | integration |
| I-CITA-47 | POST encargado_id de otra tienda (RPC P0002) → 404 | POST /api/citas | integration |
| I-CITA-48 | POST encargado_id inactivo (RPC P0002) → 404 | POST /api/citas | integration |
| I-CITA-49 | POST mismo encargado, horarios traslapados (RPC PS004) → 409 | POST /api/citas | integration |
| I-CITA-50 | POST mismo encargado, mismo horario, distinto servicio (RPC PS004) → 409 | POST /api/citas | integration |
| I-CITA-51 | POST dos encargados distintos, mismo servicio, mismo horario (RPC PS002) → 409 por límite de servicio_id (diseño confirmado, sin paralelismo) | POST /api/citas | integration |
| I-CITA-52 | GET detalle incluye encargado.nombre vía join | GET /api/citas/[id] | integration |
| I-CITA-53 | GET lista filtra por encargado_id | GET /api/citas | integration |
| I-CITA-56 | POST fecha anterior a hoy → 400 (Zod), no invoca el RPC | POST /api/citas | integration |

### Integración — /api/servicios/[id]/disponibilidad

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-CITA-30 | Servicio de otra tienda → 404 | GET /api/servicios/[id]/disponibilidad | integration |
| I-CITA-31 | fecha ausente o formato inválido → 400 | GET /api/servicios/[id]/disponibilidad | integration |
| I-CITA-32 | Día sin servicio_horarios → 200 array vacío | GET /api/servicios/[id]/disponibilidad | integration |
| I-CITA-33 | Día con excepción cerrado=true → 200 array vacío | GET /api/servicios/[id]/disponibilidad | integration |
| I-CITA-34 | Excepción cerrado=false → usa la ventana de la excepción, no la semanal | GET /api/servicios/[id]/disponibilidad | integration |
| I-CITA-35 | Slots solapados con cita existente no aparecen | GET /api/servicios/[id]/disponibilidad | integration |
| I-CITA-36 | El último slot generado respeta la duración completa dentro de la ventana | GET /api/servicios/[id]/disponibilidad | integration |
| I-CITA-54 | Slots donde el encargado ya tiene otra cita (de cualquier servicio) ese día se excluyen | GET /api/servicios/[id]/disponibilidad | integration |
| I-CITA-55 | Sin encargado_id en query → 400 (ahora obligatorio) | GET /api/servicios/[id]/disponibilidad | integration |

### Integración — /api/servicios/[id]/excepciones

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-CITA-37 | GET sin sesión → 401 | GET /api/servicios/[id]/excepciones | integration |
| I-CITA-38 | GET lista excepciones ordenadas por fecha | GET /api/servicios/[id]/excepciones | integration |
| I-CITA-39 | POST sin rol admin → 403 | POST /api/servicios/[id]/excepciones | integration |
| I-CITA-40 | POST cerrado:true con horas → 400 (Zod refine) | POST /api/servicios/[id]/excepciones | integration |
| I-CITA-41 | POST cerrado:false sin horas → 400 (Zod refine) | POST /api/servicios/[id]/excepciones | integration |
| I-CITA-42 | POST válido → 201 | POST /api/servicios/[id]/excepciones | integration |
| I-CITA-43 | POST fecha duplicada (23505) → 409 | POST /api/servicios/[id]/excepciones | integration |
| I-CITA-44 | DELETE excepción de otra tienda/servicio → 404 | DELETE /api/servicios/[id]/excepciones/[excepcionId] | integration |
| I-CITA-45 | DELETE válido → 204 (hard delete) | DELETE /api/servicios/[id]/excepciones/[excepcionId] | integration |

### Unit — lib/disponibilidad

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| U-CITA-01 | rangosSuperponen: solape parcial → true | lib/disponibilidad | unit |
| U-CITA-02 | rangosSuperponen: rangos contiguos → false | lib/disponibilidad | unit |
| U-CITA-03 | sumarMinutos("09:00", 90) → "10:30" | lib/disponibilidad | unit |
| U-CITA-04 | Cruce de medianoche no contemplado — limitación documentada, sin comportamiento definido | lib/disponibilidad | unit |
| U-CITA-05 | Ventana 09:00-11:00, 30min, sin ocupados → 4 slots | lib/disponibilidad | unit |
| U-CITA-06 | Con ocupado 09:30-10:00 → quedan 3 slots | lib/disponibilidad | unit |
| U-CITA-07 | Duración no entera en ventana → último slot no excede hora_fin | lib/disponibilidad | unit |

### Unit Zod — schemas de citas

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| U-CITA-08 | Payload válido → success | CitaCreateSchema | unit |
| U-CITA-09 | mascota_id ausente → success (opcional) | CitaCreateSchema | unit |
| U-CITA-10 | fecha formato inválido → fail | CitaCreateSchema | unit |
| U-CITA-27 | fecha anterior a hoy → fail | CitaCreateSchema | unit |
| U-CITA-28 | fecha == hoy → success (límite inclusivo) | CitaCreateSchema | unit |
| U-CITA-11 | {accion:"cancelar", motivo} → success | CitaAccionSchema | unit |
| U-CITA-12 | {accion:"cancelar"} sin motivo → fail | CitaAccionSchema | unit |
| U-CITA-13 | {accion:"completar"}/{accion:"no_show"} → success | CitaAccionSchema | unit |
| U-CITA-14 | {accion:"invalida"} → fail | CitaAccionSchema | unit |
| U-CITA-15 | cerrado:true sin horas → success | ServicioExcepcionCreateSchema | unit |
| U-CITA-16 | cerrado:true con horas → fail | ServicioExcepcionCreateSchema | unit |
| U-CITA-17 | cerrado:false sin horas → fail | ServicioExcepcionCreateSchema | unit |
| U-CITA-18 | cerrado:false, hora_inicio >= hora_fin → fail | ServicioExcepcionCreateSchema | unit |
| U-CITA-19 | autoFormatRUT: 1-2 dígitos sin formato | app/(app)/citas/components/rut-format | unit |
| U-CITA-20 | autoFormatRUT: 3° dígito agrega punto entre 2° y 3° (ancla del usuario) | app/(app)/citas/components/rut-format | unit |
| U-CITA-21 | autoFormatRUT: 4-5 dígitos completan 2° grupo sin 2° punto | app/(app)/citas/components/rut-format | unit |
| U-CITA-22 | autoFormatRUT: 6° dígito agrega punto entre 5° y 6° (ancla del usuario) | app/(app)/citas/components/rut-format | unit |
| U-CITA-23 | autoFormatRUT: 7-8 dígitos del cuerpo sin guion | app/(app)/citas/components/rut-format | unit |
| U-CITA-24 | autoFormatRUT: 9 car. (8 cuerpo + DV) separa DV con guion | app/(app)/citas/components/rut-format | unit |
| U-CITA-25 | autoFormatRUT: ruido y max 9 car. | app/(app)/citas/components/rut-format | unit |
| U-CITA-26 | formatRUTMiles: 1-3 sin formato, 4-8 miles, 9 con guion DV | app/(app)/citas/components/rut-format | unit |

### Componentes — NuevaCitaForm y CitasTab

Cerrado el vacío de cobertura frontend detectado en revisión (0% en
`CitasTab.tsx`/`NuevaCitaForm.tsx` hasta esta fecha).

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| NCF-01 | Sin fechaInicial, el campo Fecha se precarga con hoy | NuevaCitaForm | component |
| NCF-02 | Con fechaInicial futura, el campo Fecha se precarga con ese valor | NuevaCitaForm | component |
| NCF-03 | Con fechaInicial pasada, el campo Fecha se precarga con hoy (clamp), no con la fecha pasada | NuevaCitaForm | component |
| NCF-04 | El input de fecha tiene min=hoy (bloquea fechas pasadas en el date picker) | NuevaCitaForm | component |
| NCF-05 | No consulta disponibilidad hasta tener servicio + encargado + fecha (no solo servicio+fecha) | NuevaCitaForm | component |
| NCF-06 | 'Agendar cita' permanece deshabilitado sin encargado, aunque haya cliente/servicio/fecha | NuevaCitaForm | component |
| NCF-07 | Al agendar, el body de POST /api/citas incluye encargado_id | NuevaCitaForm | component |
| CTB-01 | Fila con encargado asignado muestra su nombre | CitasTab | component |
| CTB-02 | Fila sin encargado (encargado_id NULL) muestra 'Sin asignar' | CitasTab | component |
| CTB-03 | Cambiar el filtro Encargado agrega encargado_id a la URL de /api/citas | CitasTab | component |
| CTB-04 | '+ Nueva cita' pasa la fecha del filtro del listado como fechaInicial al formulario | CitasTab | component |

### Property — PROP-05

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| PROP-05 | calcularSlotsDisponibles: ningún slot generado excede la ventana | lib/disponibilidad / property-invariants.test.ts | property |

## Encargados — Fase 3 (I-ENC-01 a I-ENC-10, U-ENC-01 a U-ENC-04, ENC-01 a ENC-06)

Encargados de servicio asignados a cada cita. Migración `067_encargados.sql`.
Plan `docs/plan_sirvientes.md`. CRUD solo storeAdmin/systemAdmin (§8); GET
abierto a cualquier staff autenticado. `citas.encargado_id` NULLABLE en BD
(5 citas históricas quedan "Sin asignar"), obligatorio a nivel de schema de
aplicación.

### Integración — /api/encargados

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-ENC-01 | POST crea encargado (storeAdmin) → 201; store_id del contexto, no del body | POST /api/encargados | integration |
| I-ENC-02 | POST sin sesión → 401 | POST /api/encargados | integration |
| I-ENC-03 | POST rol insuficiente (storeWorker) → 403 | POST /api/encargados | integration |
| I-ENC-04 | POST nombre duplicado en la misma tienda → 409 | POST /api/encargados | integration |
| I-ENC-05 | GET lista solo encargados activos de la tienda propia (aislamiento tenant) | GET /api/encargados | integration |
| I-ENC-06 | GET incluye citas_totales/citas_completadas correctos | GET /api/encargados | integration |
| I-ENC-07 | PATCH actualiza nombre/activo (storeAdmin) → 200 | PATCH /api/encargados/[id] | integration |
| I-ENC-08 | PATCH encargado de otra tienda → 404 (IDOR) | PATCH /api/encargados/[id] | integration |
| I-ENC-09 | DELETE hace soft delete (activo=false), nunca .delete() → 204 | DELETE /api/encargados/[id] | integration |
| I-ENC-10 | DELETE id inexistente → 404 | DELETE /api/encargados/[id] | integration |

### Unit Zod — schemas de encargados

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| U-ENC-01 | EncargadoCreateSchema: nombre < 2 chars → fail | lib/validation/encargados | unit |
| U-ENC-02 | EncargadoCreateSchema: nombre válido → pass | lib/validation/encargados | unit |
| U-ENC-03 | EncargadoUpdateSchema: todos los campos opcionales → {} pasa | lib/validation/encargados | unit |
| U-ENC-04 | CitaCreateSchema: sin encargado_id → fail (regresión del cambio a obligatorio) | lib/validation/citas | unit |

### Componentes — EncargadosTab

Cerrado el vacío de cobertura frontend detectado en revisión (0% en
`CitasTab.tsx`, `NuevaCitaForm.tsx`, `EncargadosTab.tsx`, `date-utils.ts` —
patrón preexistente compartido con `ServiciosTab.tsx` de Fase 1, nunca
cerrado hasta ahora).

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| ENC-01 | Usuario sin rol admin no ve el formulario CRUD, solo el mensaje | EncargadosTab | component |
| ENC-02 | Usuario admin ve la lista con citas_totales/citas_completadas | EncargadosTab | component |
| ENC-03 | Crear encargado llama a POST /api/encargados con el nombre ingresado | EncargadosTab | component |
| ENC-04 | 'Editar' precarga el formulario; 'Guardar cambios' llama a PATCH /api/encargados/[id] | EncargadosTab | component |
| ENC-05 | 'Desactivar' pide confirmación; confirmar llama a DELETE /api/encargados/[id] | EncargadosTab | component |
| ENC-06 | 'Cancelar' en el modal de confirmación NO llama a DELETE | EncargadosTab | component |

## Valor de servicios — Fase 4 (I-CITA-57 a I-CITA-72, U-CITA-29 a U-CITA-33, I-SRV-57 a I-SRV-65, U-SRV-16/17, I-475, COB-01 a COB-08, CTB-05, NCF-08, SRVC-01 a SRVC-04)

Precio en `servicios`, cobro al completar la cita (crea `ventas`), pago
mixto/NC, asiento contable que acredita `VENTAS_SERVICIOS` (410103) y reverso
con NC. Migración `068_valor_servicio.sql` (NO aplicada; §11.1/§11.2).
Plan `docs/plan_valorServicio.md`. RPC `completar_cita_tx`. Los precios son
brutos (IVA incluido) — `extraerIva`/`netoDesdeBruto` de `src/lib/tax.ts`.

### Integración — completar con cobro (PATCH /api/citas/[id])

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-CITA-57 | Cita con precio completada SIN metodoPago → 400 (el cobro es obligatorio) | PATCH /api/citas/[id] | integration |
| I-CITA-58 | Cita con precio + efectivo → 200, RPC con impuesto extraído y asiento VENTA_SERVICIOS | PATCH /api/citas/[id] | integration |
| I-CITA-59 | pagoNc de NC inexistente → 404 antes de abrir la transacción | PATCH /api/citas/[id] | integration |
| I-CITA-60 | pagoNc de NC usada/inactiva → 409 | PATCH /api/citas/[id] | integration |
| I-CITA-61 | pagoNc de NC vencida → 410 | PATCH /api/citas/[id] | integration |
| I-CITA-62 | pagoNc.monto mayor al monto_total de la NC → 400 | PATCH /api/citas/[id] | integration |
| I-CITA-63 | NC que cubre TODO el total → RPC recibe p_pago_nc, asiento ConNc sin resto | PATCH /api/citas/[id] | integration |
| I-CITA-64 | NC parcial (mixto) → asiento ConNc con montoResto > 0 | PATCH /api/citas/[id] | integration |
| I-CITA-65 | completar sobre cita ya completada (RPC PS003) → 409 | PATCH /api/citas/[id] | integration |
| I-CITA-66 | Cita borrada entre el SELECT y el RPC (RPC P0002) → 404 | PATCH /api/citas/[id] | integration |
| I-CITA-67 | RPC PS005 (cita legado con precio) → 400 defensivo | PATCH /api/citas/[id] | integration |
| I-CITA-68 | completar con débito SIN numeroTransaccion → 400 (Zod superRefine) | PATCH /api/citas/[id] | integration |
| I-CITA-69 | Cita legado (precio NULL) con body de pago → 200, UPDATE simple, sin RPC | PATCH /api/citas/[id] | integration |
| I-CITA-70 | REGRESIÓN (revisión completar_cita_tx): pagoNc.monto mayor al TOTAL de la cita (aunque no exceda la NC) → 400 sin llamar al RPC | PATCH /api/citas/[id] | integration |
| I-CITA-71 | REGRESIÓN: RPC PS006 (NC reclamada por otra operación concurrente — reclamo atómico) → 409 | PATCH /api/citas/[id] | integration |
| I-CITA-72 | RPC PS007 (defensa en profundidad, monto NC excede el total) → 400 | PATCH /api/citas/[id] | integration |

### Integración — precio de servicios (POST /api/servicios)

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-SRV-57 | Precio ausente → 400 (obligatorio desde Fase 4) | POST /api/servicios | integration |
| I-SRV-58 | Precio <= 0 → 400 | POST /api/servicios | integration |

### Unit Zod — schemas de servicios y citas (precio/cobro)

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| U-SRV-16 | Precio ausente → fail (obligatorio) | ServicioCreateSchema | unit |
| U-SRV-17 | Precio 0 o negativo → fail | ServicioCreateSchema | unit |
| U-CITA-29 | completar con metodoPago efectivo → success | CitaAccionSchema | unit |
| U-CITA-30 | completar con débito/crédito/transferencia SIN numeroTransaccion → fail | CitaAccionSchema | unit |
| U-CITA-31 | completar con débito + numeroTransaccion → success | CitaAccionSchema | unit |
| U-CITA-32 | completar con pagoNc válido → success | CitaAccionSchema | unit |
| U-CITA-33 | completar con pagoNc.monto <= 0 → fail | CitaAccionSchema | unit |

### Unit — asiento contable del cobro de cita

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| I-SRV-59 | lineasVentaServicio: asiento balanceado (débito = crédito = total) | lib/contabilidad/generador-asientos | unit |
| I-SRV-60 | lineasVentaServicio acredita VENTAS_SERVICIOS (410103), no VENTAS ni COGS | lib/contabilidad/generador-asientos | unit |
| I-SRV-61 | lineasVentaServicio: Caja para efectivo, Banco para débito | lib/contabilidad/generador-asientos | unit |
| I-SRV-62 | lineasVentaServicio no incluye Saldos a Favor (sin NC) | lib/contabilidad/generador-asientos | unit |
| I-SRV-63 | lineasVentaServicioConNc NC total: debita Saldos a Favor, sin Caja/Banco, balanceado | lib/contabilidad/generador-asientos | unit |
| I-SRV-64 | lineasVentaServicioConNc mixto NC + efectivo: Saldos a Favor por la NC, Caja por el resto | lib/contabilidad/generador-asientos | unit |
| I-SRV-65 | lineasVentaServicioConNc acredita VENTAS_SERVICIOS e IVA, sin COGS | lib/contabilidad/generador-asientos | unit |

### Componentes — cobro de cita y precio de servicio

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| COB-01 | Muestra el desglose neto/IVA/total derivado del precio bruto | ModalCobroCita | component |
| COB-02 | Con efectivo (default) 'Cobrar' dispara PATCH completar con metodoPago efectivo | ModalCobroCita | component |
| COB-03 | Débito SIN número de transacción mantiene 'Cobrar' deshabilitado | ModalCobroCita | component |
| COB-04 | Al validar una NC se consulta GET /api/notas-credito?numero_nc y el monto aplicado es min(monto_total, total) | ModalCobroCita | component |
| COB-05 | NC que cubre el total → PATCH incluye pagoNc completo y metodoPago nota_credito | ModalCobroCita | component |
| COB-06 | NC con monto menor al total → muestra la diferencia y exige método para el resto | ModalCobroCita | component |
| COB-07 | NC inexistente → mensaje de error y no deja cobrar | ModalCobroCita | component |
| COB-08 | Fallo del PATCH → muestra el error de la API en pantalla y no llama onSuccess | ModalCobroCita | component |
| CTB-05 | Cita con precio muestra 'Completar y cobrar'; sin precio muestra 'Completar' (y el clic hace el PATCH correcto) | CitasTab | component |
| NCF-08 | Servicio sin precio deshabilita 'Agendar cita' | NuevaCitaForm | component |
| SRVC-01 | Servicio con precio muestra badge con el monto; sin precio muestra 'Sin precio' | ServiciosTab | component |
| SRVC-02 | Crear servicio sin precio → botón deshabilitado (precio obligatorio) | ServiciosTab | component |
| SRVC-03 | Crear servicio con precio → POST /api/servicios incluye precio bruto | ServiciosTab | component |
| SRVC-04 | Editar servicio legado sin precio permite guardar sin precio, y enviar precio lo completa | ServiciosTab | component |
| SRVC-05 | Servicio inactivo muestra badge 'Inactivo' y botón 'Activar' (reactivable desde la UI) | ServiciosTab | component |
| SRVC-06 | Click en 'Activar' → PATCH /api/servicios/:id con activo:true (reactiva) | ServiciosTab | component |
| SRVC-07 | 'Desactivar' exige confirmación y envía activo:false; 'Cancelar' no envía nada | ServiciosTab | component |

## Estado activo/inactivo de servicios — ticket 6a715e6005cad9d6e925659b (I-SRV-66/67, SRVC-05 a SRVC-07)

Bug reportado el 2026-08-04: no existía campo de precio ni control para desactivar
un servicio desde la UI. La parte de precio ya quedó resuelta por la Fase 4
(precio en servicios, cobro al completar la cita); el defecto pendiente era que
un servicio desactivado (`activo=false`) desaparecía del listado (`GET /api/servicios`
filtra `activo=true`) sin forma de reactivarlo desde la UI — trampa de una vía.

Fix: `GET /api/servicios?incluir_inactivos=true` (admin-only) lista inactivos para
reactivar; `ServiciosTab` usa el param, muestra badge de estado y toggle
Desactivar/Activar vía PATCH `{activo}`. El DELETE soft queda como API de
compatibilidad. Verificado: `crear_cita_tx` (066) y disponibilidad ya validan
`activo=true` — un servicio inactivo no se agendable ni cobrable.

### Integración — GET /api/servicios con incluir_inactivos

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-SRV-66 | incluir_inactivos=true con admin → 200, sin filtro activo (lista inactivos para reactivar) | GET /api/servicios | integration |
| I-SRV-67 | incluir_inactivos=true sin admin → 403 | GET /api/servicios | integration |

### Componentes — toggle activo/inactivo

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| SRVC-05 | Servicio inactivo muestra badge 'Inactivo' y botón 'Activar' | ServiciosTab | component |
| SRVC-06 | Click en 'Activar' → PATCH activo:true | ServiciosTab | component |
| SRVC-07 | 'Desactivar' exige confirmación y envía activo:false | ServiciosTab | component |

## Error de validación de horario no visible — ticket 6a715eb4198366506a54cb9f (HSR-01 a HSR-04, I-SRV-24)

Bug reportado el 2026-08-04: al guardar el horario semanal de un servicio con
`hora_inicio >= hora_fin`, el backend respondía 400 con 'La hora de inicio debe
ser anterior a la hora de fin' pero la UI no daba feedback del fallo.

Verificación a fondo: el mensaje sí se mostraba vía `alert()` nativo
(`onError: (e) => alert(e.message)`) — el repro literal no era reproducible en
`develop`. Pero `alert()` es frágil (puede bloquearse por el navegador, iframes,
móvil) e inconsistente con el patrón del resto del módulo (error inline rojo en
`ServiciosTab`/`ExcepcionesEditor`), y la ruta tenía 0 tests de componente.

Fix: el modal renderiza el mensaje del backend inline (`setError` + `<p
class="text-red-500">`), el modal permanece abierto para corregir los valores.
I-SRV-24 se reforzó para afirmar el mensaje exacto que la UI despliega.

### Componentes — HorarioSemanalEditor

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| HSR-01 | Carga los horarios existentes del servicio (Lunes 10:00 a 18:00) | HorarioSemanalEditor | component |
| HSR-02 | hora_fin antes de hora_inicio → PUT 400 y el error del backend se muestra en el modal (queda abierto) | HorarioSemanalEditor | component |
| HSR-03 | Guardado exitoso → PUT 200 con la grilla y se cierra el modal | HorarioSemanalEditor | component |
| HSR-04 | Servicio sin horarios → todos los días desmarcados | HorarioSemanalEditor | component |

## Detalle de cita y fecha de cancelación — ticket 6a7160fe621dcf1dba95b92f (I-CITA-73/74, U-CITA-34 a U-CITA-37, CTB-06/07, DET-01 a DET-04)

Bug reportado el 2026-08-04: `/citas` no ofrecía ninguna vista de detalle de la
cita (click en la tarjeta no hacía nada) y `cancelado_at` (fecha de
cancelación) — que el backend sí guarda — nunca se desplegaba en la UI; la
tarjeta de una cita cancelada solo mostraba `motivo_cancelacion`.

Fix: nuevo componente `DetalleCita` (modal con estado, fecha/hora, cliente,
mascota, servicio, encargado, precio, venta, notas y — para canceladas —
motivo + fecha de cancelación); `CitasTab` agrega el botón "Ver detalle" por
fila y muestra "Cancelada el …" en la tarjeta. Nuevo helper `formatFechaHora`
(DD/MM/YYYY HH:MM determinista, sin depender del locale/ICU del runtime).
El backend (GET lista y detalle) ya devolvía los campos vía `select("*", …)`;
I-CITA-73/74 fijan ese contrato.

### Integración — GET /api/citas y GET /api/citas/[id]

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-CITA-73 | Listado incluye cancelado_at/motivo_cancelacion de citas canceladas (select con `*`) | GET /api/citas | integration |
| I-CITA-74 | Detalle de cita cancelada devuelve motivo_cancelacion y cancelado_at | GET /api/citas/[id] | integration |

### Unit — formatFechaHora

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| U-CITA-34 | Timestamp ISO → DD/MM/YYYY HH:MM en zona local | formatFechaHora | unit |
| U-CITA-35 | null/undefined/vacío → cadena vacía | formatFechaHora | unit |
| U-CITA-36 | ISO inválido → cadena vacía (no 'Invalid Date') | formatFechaHora | unit |
| U-CITA-37 | hoyLocal devuelve la fecha local en YYYY-MM-DD | hoyLocal | unit |

### Componentes — CitasTab y DetalleCita

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| CTB-06 | Click en 'Ver detalle' abre el modal DetalleCita y Cerrar lo cierra | CitasTab | component |
| CTB-07 | Cita cancelada muestra motivo y fecha de cancelación en la tarjeta | CitasTab | component |
| DET-01 | Cita confirmada muestra el detalle completo (cliente, mascota, servicio, encargado, precio) | DetalleCita | component |
| DET-02 | Cita cancelada muestra motivo y fecha de cancelación | DetalleCita | component |
| DET-03 | Cita sin encargado ni precio muestra 'Sin asignar' y omite la fila de precio | DetalleCita | component |
| DET-04 | Click en Cerrar llama a onClose | DetalleCita | component |

## "Hoy" del negocio (Chile) vs UTC al rechazar fechas pasadas — ticket 6a7161b4c5a35c889231c8a0 (I-CITA-75/76, U-CITA-38/39, NCF-09)

Ticket reportado el 2026-08-04: POST /api/citas permitía agendar citas en
fechas pasadas (ej. '2020-01-06'). El bug literal ya estaba resuelto en HEAD:
el commit a9bcd33 (2026-08-05) añadió `.refine((d) => d.fecha >= hoyISO())` a
CitaCreateSchema con tests U-CITA-27/28 e I-CITA-56 — un repro dirigido
confirma que '2020-01-06' es rechazada.

**Corrección de un fix previo de este mismo ticket (revisión posterior):**
un primer intento cambió `hoyISO()` de `toISOString().split("T")[0]` (UTC) a
getters "locales" del proceso (`getFullYear/getMonth/getDate`), asumiendo que
reflejarían la hora de Chile — con tests que fijaban `process.env.TZ =
"America/Santiago"` en tiempo de ejecución para demostrarlo. Esa premisa es
**incorrecta en producción**: las Vercel Functions corren siempre con
`TZ=UTC` — `TZ` es una variable de entorno **reservada** por Vercel, no
configurable desde project settings
(https://vercel.com/docs/environment-variables/reserved-environment-variables),
heredada de AWS Lambda (infraestructura subyacente), sin excepción sin
importar la región del deployment. "Hora local del proceso" == UTC en el
deploy real, así que ese primer fix no cambiaba absolutamente nada: el
rechazo espurio de "hoy" (Chile) durante la franja nocturna seguía ocurriendo
en producción — verificado empíricamente simulando el proceso con `TZ=UTC`
real (`TZ=UTC npx jest ...`), que es el único mecanismo confiable para esa
simulación (ver hallazgo siguiente).

**Fix real:** `hoyISO()` usa `Intl.DateTimeFormat` con `timeZone` fijo
(`America/Santiago`, huso del negocio — single-tenant Chile, sin columna de
timezone por tienda en `stores`), que ignora `process.env.TZ` por completo y
calcula la fecha correcta sin importar dónde ni con qué huso corra el
servidor. Mismo criterio de negocio que `hoyLocal()` del frontend (que sí es
correcto porque corre en el navegador del usuario chileno).

**Hallazgo adicional — `process.env.TZ` reasignado en tiempo de ejecución no
es confiable:** V8/ICU cachea el offset de zona horaria tras la primera
operación `Date` del proceso; reasignar `process.env.TZ` a mitad de un
proceso ya iniciado no garantiza que los getters "locales" reflejen el nuevo
valor (confirmado empíricamente: el mismo test bajo `TZ=UTC` fijado al
arrancar Node falla con el código anterior y pasa con el fix; el mismo test
reasignando `process.env.TZ` dentro de `beforeAll` da resultados
inconsistentes según qué TZ tenía el proceso al arrancar). Por eso los tests
de este fix ya NO manipulan `process.env.TZ` — no lo necesitan, porque
`Intl.DateTimeFormat` con `timeZone` explícito no lo consulta.

**NCF-09 (NuevaCitaForm, frontend) — fragilidad conocida, no corregida en
este pase:** ese test todavía reasigna `process.env.TZ` dentro de `beforeAll`
para simular la franja nocturna en el date picker. Confirmado que **falla en
aislamiento bajo `TZ=UTC` real** (`TZ=UTC npx jest ... -t NCF-09`), por el
mismo problema de caché de V8/ICU — pasa en este entorno solo porque la
máquina de desarrollo ya está en huso America/Santiago. El código de
producción que prueba (`hoyLocal()` en el date picker, vía getters locales
del **navegador** del usuario) es correcto y no requiere cambios: el
problema es exclusivamente la técnica de simulación del test, que no tiene
un equivalente confiable a `Intl.DateTimeFormat` con `timeZone` explícito
para "simular el huso de un navegador" dentro de Jest/jsdom sin introducir
mocking de `Date.prototype` (fuera de alcance de este cambio — no hay CI
configurado en el repo que lo habría atrapado; queda como riesgo residual
documentado, no como regresión oculta).

**Hallazgo separado — mismo patrón, módulo distinto:** `tests/integration/api/license-control.test.ts`
(`LC-05`, cálculo de vencimiento de licencia) también depende de fechas
"locales" del servidor y falla bajo `TZ=UTC` real. No forma parte de este
ticket (módulo de licencias, no de citas) y no se modificó — requiere su
propia revisión y decisión de alcance.

Mismo patrón UTC queda vigente (impacto cosmético, no bloqueante — decisión
de alcance aparte) en: Carrito.tsx `isVencido`, dashboard/vencimientos,
reports (vencimientos).

### Unit — CitaCreateSchema

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| U-CITA-38 | Agendar para hoy de Chile en franja nocturna (UTC ya cruzó la medianoche) → success | CitaCreateSchema | unit |
| U-CITA-39 | Ayer de Chile → fail con mensaje de fecha pasada (validación sigue activa) | CitaCreateSchema | unit |

### Integración — POST /api/citas

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-CITA-75 | Agendar para hoy de Chile en franja nocturna (UTC ya cruzó la medianoche) → 201, no 400 | POST /api/citas | integration |
| I-CITA-76 | Ayer de Chile en la misma franja → 400 'No se pueden agendar citas en fechas pasadas', sin RPC | POST /api/citas | integration |

### Componentes — NuevaCitaForm

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| NCF-09 | min y precarga del date picker usan la fecha local aunque UTC ya sea el día siguiente (guardia: el frontend ya era correcto; test frágil bajo TZ=UTC real — ver nota arriba) | NuevaCitaForm | component |

## Alta de cliente desde "Nueva cita" (NCF-10 a NCF-13)

"+ Nuevo cliente" abre en línea el formulario de `/customers` (`ClienteCreateForm`, extraído de `ModalClienteCreate`) sin un modal sobre otro. El backend no cambia: `POST /api/clientes` asigna la tienda desde la sesión (cubierto en `clientes.post.test.ts`).

| ID | Descripción | Archivo | Tipo |
|----|-------------|---------|------|
| NCF-10 | Crear cliente envía POST /api/clientes (rut, nombre) y el id nuevo es el `cliente_id` de la cita | NuevaCitaForm | component |
| NCF-11 | El texto de la búsqueda prellena el alta (nombre o RUT) | NuevaCitaForm | component |
| NCF-12 | Error de la API en el alta se muestra y no deja cliente seleccionado | NuevaCitaForm | component |
| NCF-13 | RUT inválido no llega a la API; Cancelar vuelve a la búsqueda | NuevaCitaForm | component |

## Completar cita → venta generada (verificación + regresión) — ticket 6a716208e49a7be4739d1c73 (I-CITA-77, DET-05, DET-06)

Hallazgo reportado el 2026-08-04: completar una cita (PATCH /api/citas/{id}
accion:'completar') no generaba ninguna venta en /sales. La Fase 4
(migración 068 + completar_cita_tx, commits 7750fba/8de87fe/f750e84, tres
días después del reporte) lo resolvió: completar una cita CON precio exige
metodoPago y llama al RPC completar_cita_tx, que atómicamente crea la venta
+ venta_items (servicio_id) + pagos y hace UPDATE citas SET venta_id. Las
citas legacy (precio NULL, pre-068) completan sin venta por decisión del
plan §3g (inventar un precio retroactivamente no sería correcto); y
crear_cita_tx v3 rechaza (P0002) agendar un servicio sin precio, así que
toda cita nueva lleva snapshot de precio y al completar genera venta.

Verificación contra infraestructura real (read-only, §11.4): las columnas
citas.precio, citas.venta_id y servicios.precio existen en el proyecto real
(PostgREST, select limit 0 → 200 incl. esas columnas) y la función
completar_cita_tx está presente en el schema cache (PGRST202 "sin
parámetros" = existe firmada). El cuerpo funcional de la función no se
ejecutó (sería escritura en el DB real de producción, §7.2) — inferido del
schema + de las pruebas de Fase 4 ya aplicadas.

Regresión para evitar recaer: el contrato observable "completar generó
venta" se afirma en dos superficies — el body del PATCH con venta_id
(I-CITA-77) y la fila 'Venta #…' visible en el detalle (DET-05); DET-06
cubre el negativo (sin venta_id no se falsea que la cita generó una venta).

### Integración — PATCH /api/citas/[id] completar

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-CITA-77 | Cita con precio + efectivo → 200, body devuelve estado 'completada' y venta_id no nulo (vínculo cita→venta) | PATCH /api/citas/[id] | integration |

### Componentes — DetalleCita

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| DET-05 | Cita completada con venta_id muestra la fila 'Venta #…' (vínculo con la venta generada) | DetalleCita | component |
| DET-06 | Cita sin venta_id no muestra la fila 'Venta' (negativo: no falsear 'generó venta') | DetalleCita | component |

## Fotografías de productos — R2 + WebP (I-513 a I-518, U-152 a U-158, FP-13/14, IMG-VAL-01 a IMG-VAL-11, IMG-01 a IMG-12, CMP-IMG-01 a CMP-IMG-06)

Hasta 2 fotos por producto (`imagen_url`, `imagen_url_2` — migración
`072_imagen_url_2_producto.sql`), optimizadas a WebP server-side (`sharp`)
antes de subirse a Cloudflare R2 (S3 API, `@aws-sdk/client-s3`). Diseño en
`docs/product-images.md`. `imagen_url` existía desde `033_imagen_url_producto.sql`
pero no tenía escritor real hasta este cambio.

Los IDs `IMG-*`/`IMG-VAL-*`/`CMP-IMG-*` se crearon en la implementación
original sin registrar aquí (gate §2.3 incumplido); se registran ahora en
retrospectiva junto con los agregados en la revisión (`I-513` a `I-516`,
`U-152` a `U-158`, `FP-13/14`). La primera versión de `CMP-IMG-06` se eliminó
del archivo de test (duplicaba `CMP-IMG-02`, no probaba lo que su nombre
afirmaba); el ID se reutilizó después para un test real.

**Cambio posterior (mismo día)**: la key en R2 pasó de
`productos/{storeId}/{uuid}.webp` a
`productos/{storeId}/{productoId}/{uuid}.webp` — mejor administración manual
del bucket (fotos agrupadas por producto). Requirió generar el `id` del
producto en el cliente (`crypto.randomUUID()`) *antes* de crear la fila,
porque la foto se sube desde el formulario "Nuevo producto" antes de que el
producto exista. `ProductoCreateSchema` acepta ahora un `id` opcional; si
viene, `POST /api/productos` lo usa como PK en el insert en vez del default
de la base. Agregó `IMG-11/12`, `IMG-VAL-09/10/11`, `I-517/518` y reescribió
`U-155`.

### Unit Zod — imagen_url/imagen_url_2 en ProductoCreateSchema/ProductoUpdateSchema

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| IMG-VAL-01 | Acepta imagen_url válida bajo R2_PUBLIC_URL | lib/validation/inventario | unit |
| IMG-VAL-02 | Rechaza imagen_url de dominio no permitido | lib/validation/inventario | unit |
| IMG-VAL-03 | Acepta imagen_url null | lib/validation/inventario | unit |
| IMG-VAL-04 | Acepta sin imagen_url (undefined) | lib/validation/inventario | unit |
| IMG-VAL-05 | Rechaza imagen_url con formato no URL | lib/validation/inventario | unit |
| IMG-VAL-06 | Acepta ambas imágenes (imagen_url e imagen_url_2) válidas | lib/validation/inventario | unit |
| IMG-VAL-07 | REGRESIÓN: rechaza cualquier imagen_url si R2_PUBLIC_URL no está configurada (el refine original hacía `v.startsWith("")`, fail-open) | lib/validation/inventario | unit |
| IMG-VAL-08 | Rechaza si R2_PUBLIC_URL está configurada como string vacío | lib/validation/inventario | unit |
| IMG-VAL-09 | ProductoCreateSchema acepta un id UUID válido (generado en el cliente antes de crear el producto) | lib/validation/inventario | unit |
| IMG-VAL-10 | ProductoCreateSchema acepta sin id (la base de datos genera uno, comportamiento previo) | lib/validation/inventario | unit |
| IMG-VAL-11 | ProductoCreateSchema rechaza un id que no es un UUID válido | lib/validation/inventario | unit |

### Integración — POST/DELETE /api/productos/imagenes

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| IMG-01 | POST sin sesión → 401 | POST /api/productos/imagenes | integration |
| IMG-02 | POST sin archivo → 400 | POST /api/productos/imagenes | integration |
| IMG-03 | POST con tipo de archivo no permitido → 400 | POST /api/productos/imagenes | integration |
| IMG-04 | POST con archivo > 8 MB → 400 | POST /api/productos/imagenes | integration |
| IMG-05 | POST válido → 201, URL bajo R2_PUBLIC_URL con prefijo productos/{storeId}/{productoId}/ | POST /api/productos/imagenes | integration |
| IMG-06 | POST cuando sharp falla (archivo corrupto) → 400, no sube a R2 | POST /api/productos/imagenes | integration |
| IMG-07 | DELETE sin sesión → 401 | DELETE /api/productos/imagenes | integration |
| IMG-08 | DELETE sin URL en el body → 400 | DELETE /api/productos/imagenes | integration |
| IMG-09 | DELETE URL que no pertenece al storeId → 403 | DELETE /api/productos/imagenes | integration |
| IMG-10 | DELETE válido → 204 | DELETE /api/productos/imagenes | integration |
| IMG-11 | POST sin productoId → 400, no sube a R2 | POST /api/productos/imagenes | integration |
| IMG-12 | POST con productoId que no es un UUID válido → 400, no sube a R2 | POST /api/productos/imagenes | integration |

### Unit — src/lib/r2-storage.ts (ejecuta la implementación real, no mockeada)

Cierra el vacío de cobertura detectado en revisión: `IMG-09` mockeaba
`eliminarImagenProducto` por completo y nunca ejercitaba el chequeo real de
aislamiento por prefijo de tenant.

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| U-152 | createR2Client lanza si falta alguna variable de entorno de R2 | lib/r2-storage | unit |
| U-153 | optimizarImagenProducto redimensiona a 1200px máx. y convierte a WebP | lib/r2-storage | unit |
| U-154 | optimizarImagenProducto no agranda una imagen más chica que el máximo (withoutEnlargement) | lib/r2-storage | unit |
| U-155 | subirImagenProducto sube con key productos/{storeId}/{productoId}/{uuid}.webp y retorna la URL pública | lib/r2-storage | unit |
| U-156 | eliminarImagenProducto borra cuando la URL pertenece a la tienda (prefijo correcto) | lib/r2-storage | unit |
| U-157 | eliminarImagenProducto rechaza y NO llama al cliente S3 si la URL es de otra tienda (IDOR, implementación real) | lib/r2-storage | unit |
| U-158 | createR2Client no lanza cuando todas las variables están presentes | lib/r2-storage | unit |

### Integración — limpieza de imágenes en R2 desde /api/productos/[id]

Cierra el vacío de cobertura de la Fase 10 del plan: la lógica de limpieza
fire-and-forget en PATCH y la invariante de que el soft delete no borra
imágenes no tenían ningún test.

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-513 | PATCH que reemplaza imagen_url dispara eliminarImagenProducto con la URL anterior | PATCH /api/productos/[id] | integration |
| I-514 | PATCH que limpia imagen_url a null dispara eliminarImagenProducto con la URL anterior | PATCH /api/productos/[id] | integration |
| I-515 | PATCH que no envía imagen_url NO dispara ningún borrado en R2 | PATCH /api/productos/[id] | integration |
| I-516 | DELETE que solo desactiva (producto con historial) NO borra sus fotos en R2 (se preservan para reactivarlo) | DELETE /api/productos/[id] | integration |
| I-517 | POST /api/productos con id → el insert en productos usa ese id (no el default de la base) | POST /api/productos | integration |
| I-518 | POST /api/productos sin id → el insert no incluye la clave id (la base genera el default, comportamiento previo) | POST /api/productos | integration |

### Componentes — ProductoImagenesField e InventoryPage

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| CMP-IMG-01 | Renderiza ambos slots vacíos con botón de selección | ProductoImagenesField | component |
| CMP-IMG-02 | Renderiza miniatura cuando hay URL existente | ProductoImagenesField | component |
| CMP-IMG-03 | Seleccionar archivo dispara POST a /api/productos/imagenes | ProductoImagenesField | component |
| CMP-IMG-04 | Error de API se muestra en el slot, no en formError | ProductoImagenesField | component |
| CMP-IMG-05 | Eliminar slot con URL llama a DELETE y limpia el campo | ProductoImagenesField | component |
| CMP-IMG-06 | La subida incluye productoId en el FormData (organización por producto en R2) | ProductoImagenesField | component |
| FP-13 | Guardar producto nuevo con foto subida incluye imagen_url en el body real del POST a /api/productos | InventoryPage | component |
| FP-14 | Editar producto con foto existente: la miniatura se prellena y imagen_url viaja intacta en el PATCH | InventoryPage | component |
| FP-15 | Editar producto: el popup muestra su código de barra y lo conserva en el PATCH | InventoryPage | component |
| FP-16 | Borrar el código de barra al editar manda `""` en el PATCH (el servidor lo deja en null); antes mandaba undefined y no se podía borrar | InventoryPage | component |
| FP-17 | El campo costo del formulario de producto se rotula "Costo c/IVA" al crear y al editar (los costos se anotan con IVA, como el precio) | InventoryPage | component |

---

## Fase 1 — Integridad de stock (plan `docs/canales-stock/stock_canales_externos.md`)

Migraciones 074 (primitivas de stock estrictas), 075 (devoluciones y
anulaciones vuelven a los lotes) y 076 (registrar_lote / conteo físico /
merma por vencimiento). Los tests de esta sección usan mocks de las RPC: la
semántica en BD se verifica con `docs/canales-stock/stock_canales_fase1_verificacion.sql`
(BEGIN … ROLLBACK, AGENTS.md §11.4) una vez aplicadas las migraciones.

### Integración — PATCH /api/inventario/[id] (S7, S11)

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-531 | Sin sesión → 401 sin tocar la BD | PATCH /api/inventario/[id] | integration |
| I-532 | storeWorker → 403 sin leer ni escribir stock | PATCH /api/inventario/[id] | integration |
| I-533 | storeAdmin de otra tienda → 403 | PATCH /api/inventario/[id] | integration |
| I-534 | systemAdmin → 200 | PATCH /api/inventario/[id] | integration |
| I-535 | Salida que la BD rechaza por stock insuficiente (carrera) → 422, sin movimiento | PATCH /api/inventario/[id] | integration |
| I-536 | Entrada rechazada por la BD porque el producto ya tiene lotes → 409 | PATCH /api/inventario/[id] | integration |
| I-431b | Refetch del producto tras el ajuste falla → 500 | PATCH /api/inventario/[id] | integration |

I-53, I-54, I-431 e I-436 se actualizaron al contrato atómico (increment_stock /
decrement_stock en vez de escribir `productos.stock` desde JS); ninguna
expectativa se eliminó.

### Integración — POST /api/lotes (D11, S6, S11)

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-537 | Sin sesión → 401 | POST /api/lotes | integration |
| I-538 | storeWorker → 403 sin llamar a la BD | POST /api/lotes | integration |
| I-539 | Primer lote con stock suelto → envía vencimiento del existente y audita el LOTE-0 | POST /api/lotes | integration |
| I-540 | store_id malicioso en el body se ignora | POST /api/lotes | integration |
| I-541 | Falta el vencimiento del stock existente → 422 | POST /api/lotes | integration |
| I-542 | cantidad_actual > cantidad_inicial → 400 | POST /api/lotes | integration |
| I-543 | Error genérico de la RPC → 500 sin filtrar el mensaje interno | POST /api/lotes | integration |

### Integración — PATCH /api/productos/[id] (S11, D11)

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-544 | storeWorker → 403 sin tocar la BD | PATCH /api/productos/[id] | integration |
| I-545 | Activar vencimiento con stock → RPC convertir_stock_suelto_a_lote, sin INSERT directo | PATCH /api/productos/[id] | integration |
| I-546 | PATCH sin fecha_vencimiento no convierte stock a lote | PATCH /api/productos/[id] | integration |

### Integración — recepción de OC (D11, IDOR)

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-547 | producto_id de otra tienda → 404 sin escribir nada (IDOR cerrado) | PATCH /api/ordenes-compra/[id] | integration |
| I-548 | Producto con lotes recibido sin vencimiento → 422 sin escribir | PATCH /api/ordenes-compra/[id] | integration |
| I-549 | Primer lote con stock suelto sin vencimiento conocido → 422 | PATCH /api/ordenes-compra/[id] | integration |
| I-550 | 100 sueltas + lote de 50 → registrar_lote con vencimiento del existente, numeración LOTE-1 | PATCH /api/ordenes-compra/[id] | integration |
| I-551 | Mismo producto con y sin vencimiento en la misma OC → 422 sin escribir | PATCH /api/ordenes-compra/[id] | integration |

### Integración — POST /api/inventario/[id]/conteo (D22)

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-552 | Admin fija el stock contado → 200, RPC con tenant de la sesión, auditoría y sync | POST /api/inventario/[id]/conteo | integration |
| I-553 | Conteo por lote → lote_id enviado al RPC | POST /api/inventario/[id]/conteo | integration |
| I-554 | Sin sesión → 401 | POST /api/inventario/[id]/conteo | integration |
| I-555 | storeWorker → 403 | POST /api/inventario/[id]/conteo | integration |
| I-556 | Sesión sin publicMetadata → 403 | POST /api/inventario/[id]/conteo | integration |
| I-557 | storeAdmin de otra tienda → 403 | POST /api/inventario/[id]/conteo | integration |
| I-558 | Producto de otra tienda → 404 genérico | POST /api/inventario/[id]/conteo | integration |
| I-559 | store_id malicioso en el body se ignora | POST /api/inventario/[id]/conteo | integration |
| I-560 | Entradas inválidas (motivo, negativo, >3 decimales, tipo, lote_id) → 400 | POST /api/inventario/[id]/conteo | integration |
| I-561 | Producto con lotes sin lote_id → 409 | POST /api/inventario/[id]/conteo | integration |
| I-562 | id no UUID → 404 | POST /api/inventario/[id]/conteo | integration |
| I-563 | Error inesperado del RPC → 500 genérico + auditoría de fallo | POST /api/inventario/[id]/conteo | integration |
| I-563b | ~~Acepta 3 decimales (1.005)~~ — reemplazado por I-730 (contrato anterior a 077) | POST /api/inventario/[id]/conteo | integration |
| I-730 | REGRESIÓN (QA 2026-09-27): `stock_contado` con decimales (1.5, 1.005, granel 2.5 + gramos) → 400 sin RPC; granel entero + gramos sigue OK | POST /api/inventario/[id]/conteo | integration |

### Integración — POST /api/lotes/[id]/merma (D23)

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-564 | Admin da de baja un lote vencido → 200, RPC con tenant y usuario, auditoría | POST /api/lotes/[id]/merma | integration |
| I-565 | Sin body (motivo opcional) → 200 | POST /api/lotes/[id]/merma | integration |
| I-566 | Sin sesión → 401 | POST /api/lotes/[id]/merma | integration |
| I-567 | storeWorker → 403 | POST /api/lotes/[id]/merma | integration |
| I-568 | Lote de otra tienda → 404 genérico | POST /api/lotes/[id]/merma | integration |
| I-569 | Lote no vencido → 409 | POST /api/lotes/[id]/merma | integration |
| I-570 | Lote ya dado de baja → 409 | POST /api/lotes/[id]/merma | integration |
| I-571 | id no UUID → 404; motivo > 255 → 400 | POST /api/lotes/[id]/merma | integration |

### Unitarios — src/lib/stock-errors.ts

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| U-159 | Cada prefijo de error SQL se traduce a su código HTTP con el mensaje de la BD | lib/stock-errors | unit |
| U-160 | 404 no repite el UUID del mensaje | lib/stock-errors | unit |
| U-161 | Mensaje no reconocido → 500 genérico | lib/stock-errors | unit |
| U-162 | null/undefined/vacío → 500 genérico | lib/stock-errors | unit |

### Componentes — ConteoFisicoModal, LotesPanel, InventoryPage

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| CF-01 | Sin lotes: POST a /api/inventario/[id]/conteo con body correcto y cierre | ConteoFisicoModal | component |
| CF-02 | Con lotes: exige elegir lote y envía lote_id | ConteoFisicoModal | component |
| CF-03 | Motivo < 5 caracteres: error visible y envío bloqueado | ConteoFisicoModal | component |
| CF-04 | Cantidad vacía o negativa bloquea el envío | ConteoFisicoModal | component |
| CF-05 | Error de la API se muestra y el modal no se cierra | ConteoFisicoModal | component |
| CF-06 | Estados de carga y de error al cargar lotes | ConteoFisicoModal | component |
| CF-07 | Éxito invalida inventario, productos y lotes | ConteoFisicoModal | component |
| LP-07 | Sin lotes con stock → aviso de LOTE-0 con vencimiento prellenado | LotesPanel | component |
| LP-08 | Vencimiento del stock existente obligatorio y enviado en el POST | LotesPanel | component |
| LP-09 | Con lotes activos (aunque en 0) → sin aviso de LOTE-0 | LotesPanel | component |
| LP-10 | Lote vencido → "Dar de baja (merma)" llama a POST /api/lotes/[id]/merma | LotesPanel | component |
| LP-11 | Error al dar de baja se muestra | LotesPanel | component |
| LP-12 | Lote vigente sin botón de merma; solo lectura sin acciones | LotesPanel | component |
| IV-15 | storeWorker no ve ajuste +/−, Conteo ni "Con decimales" (gate de UX, no de seguridad) | InventoryPage | component |
| IV-16 | Admin abre Conteo y registra el conteo con el POST real | InventoryPage | component |
| IV-17 | Filtro "Con decimales" muestra solo stock fraccionario | InventoryPage | component |
| IV-18 | Admin ve ajuste +/− por producto | InventoryPage | component |

---

## Fase 1b — Granel: saco abierto (plan `docs/canales-stock/stock_canales_externos.md` §4.6)

Migraciones 077 (sacos_abiertos, venta_item_sacos, stock = cerrados +
ROUND(gramos/peso, 3), RPCs de saco, conteo con gramos) y 078
(crear_venta_tx / anular_venta_tx / crear_nota_credito_tx en gramos). Los
tests de esta sección usan mocks de las RPC: la semántica en BD se verifica
con `docs/canales-stock/stock_canales_fase1b_verificacion.sql` (G1–G17,
BEGIN … ROLLBACK, AGENTS.md §11.4) una vez aplicadas las migraciones.

Nota (corregido 2026-09-24): `tests/unit/components/*.test.tsx` no coincidía con
ningún proyecto de Jest y nunca se ejecutaba. `jest.config.ts` ahora toma todo
`tests/**/*.test.tsx` en el proyecto `components`; `StoreLocationPicker.test.tsx`
(UI-01..UI-14) se movió a `tests/components/` y los placeholders GR-U-05..10 se
reemplazaron por tests reales en `tests/components/SearchProductosGranel.test.tsx`.

### Integración — POST /api/productos/[id]/saco (D18, G2, G6)

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-572 | storeWorker abre saco → 200, RPC con tenant y usuario de la sesión, auditoría, sin sync | POST /api/productos/[id]/saco | integration |
| I-573 | Merma con motivo → RPC cerrar_saco_merma con usuario, auditoría y sync del stock | POST /api/productos/[id]/saco | integration |
| I-574 | storeAdmin deshace la apertura → 200 | POST /api/productos/[id]/saco | integration |
| I-575 | storeWorker intenta deshacer → 403 sin tocar la BD | POST /api/productos/[id]/saco | integration |
| I-576 | storeAdmin de otra tienda intenta deshacer → 403 | POST /api/productos/[id]/saco | integration |
| I-577 | Sin sesión → 401 | POST /api/productos/[id]/saco | integration |
| I-578 | Producto de otra tienda → 404 genérico (IDOR) | POST /api/productos/[id]/saco | integration |
| I-579 | store_id / user_id en el body se ignoran | POST /api/productos/[id]/saco | integration |
| I-580 | Acción desconocida / sin acción / merma sin motivo o corto / body inválido → 400 | POST /api/productos/[id]/saco | integration |
| I-581 | id no UUID → 404 sin BD | POST /api/productos/[id]/saco | integration |
| I-582 | Abrir con gramos en el saco abierto → 409 (merma primero) | POST /api/productos/[id]/saco | integration |
| I-583 | Deshacer un saco con ventas → 409 | POST /api/productos/[id]/saco | integration |
| I-584 | Merma sin saco abierto → 409; producto no granel → 400 | POST /api/productos/[id]/saco | integration |
| I-585 | Error inesperado → 500 genérico + auditoría de fallo | POST /api/productos/[id]/saco | integration |

### Integración — POST /api/ventas granel (D20, G1, G5, G8)

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-586 | Cantidad granel derivada de gramos (se ignora la del cliente) | POST /api/ventas | integration |
| I-587 | abrir_saco viaja al RPC solo si el POS lo confirmó | POST /api/ventas | integration |
| I-588 | p_user_id = usuario de la sesión (no workerClerkId) | POST /api/ventas | integration |
| I-589 | 'Saco abierto insuficiente' → 409 REQUIERE_ABRIR_SACO | POST /api/ventas | integration |
| I-590 | COGS granel = gramos / peso × costo del saco | POST /api/ventas | integration |
| I-591 | Granel sin peso_gramos → 400 sin RPC | POST /api/ventas | integration |
| I-592 | Venta por unidad con cantidad fraccionaria → 400 (Zod) | POST /api/ventas | integration |
| I-593 | 'Producto no habilitado para granel' / 'Cantidad inválida' de la BD → 400 | POST /api/ventas | integration |
| I-742 | REGRESIÓN: error inesperado de `crear_venta_tx` → 500 genérico al cliente y `error_logs` guarda el mensaje real de la BD (antes solo "HTTP 500 en POST /api/ventas") | POST /api/ventas | integration |
| I-743 | REGRESIÓN: excepción no controlada → 500 genérico y `error_logs` guarda mensaje + stack; error de stock (I-743b) sigue en 422 sin registrarse como error de sistema | POST /api/ventas | integration |
| I-744 | GET /api/tienda/nombre devuelve `{ name, rut }` (RUT de la tienda para el ticket de venta); tienda sin RUT → `rut: null` | GET /api/tienda/nombre | integration |
| I-745 | CSV de ventas (`tipo=ventas`) incluye la columna Vendedor (nombre de `clerk_users`, nunca el email) tras Fecha, con una sola consulta por los `worker_clerk_id` de ventas ya filtradas por tienda; sin vendedor → vacío; sin ventas con vendedor no consulta `clerk_users` (I-745b) | GET /api/reports/export | integration |
| I-746 | GET /api/reports/export solo para storeAdmin de la tienda o systemAdmin: storeWorker, storeAdmin de otra tienda o sesión sin metadata → 403 sin consultar datos (ventas e inventario); storeAdmin y systemAdmin → 200 CSV | GET /api/reports/export | integration |
| I-747 | Recepción: una línea con `lotes[]` (varias fechas de vencimiento) crea un lote por fecha con `registrar_lote`, todos vinculados a la OC; la línea queda con la cantidad total | PATCH /api/ordenes-compra/[id] | integration |
| I-748 | REGRESIÓN: varios lotes del mismo producto con stock suelto se numeran LOTE-1, LOTE-2 (antes el +1 del LOTE-0 se aplicaba a cada lote y saltaba a LOTE-3) | PATCH /api/ordenes-compra/[id] | integration |
| I-749 | `lotes[]` que no suman `cantidad_recibida` → 400 sin escribir | PATCH /api/ordenes-compra/[id] | integration |
| I-750 | `lotes[]` junto a `fecha_vencimiento` de la línea, lote con cantidad 0 o fecha inválida → 400 | PATCH /api/ordenes-compra/[id] | integration |
| I-751 | IDOR: `lotes[]` de un producto de otra tienda → 404 sin escribir | PATCH /api/ordenes-compra/[id] | integration |
| I-752 | Recibir con `lotes[]` sin sesión → 401 sin consultar la BD | PATCH /api/ordenes-compra/[id] | integration |
| I-753 | REGRESIÓN: a las 22:30 de Chile "Ventas hoy" filtra `created_at` en [00:00, 24:00) de Chile expresado en UTC, no el día UTC | GET /api/dashboard | integration |
| I-754 | REGRESIÓN: el recibo muestra fecha y hora de Chile de la venta (antes la hora UTC del servidor: 22:30 salía 01:30 del día siguiente) | GET /api/recibos/[ventaId] | integration |
| I-755 | REGRESIÓN: una NC es válida todo su día de vencimiento en hora de Chile y vencida (410) desde el día siguiente (antes vencía a las ~21:00 del día anterior) | GET /api/notas-credito?numero_nc= | integration |
| I-756 | El envío masivo de alertas por correo es solo para admin: storeWorker → 403 sin enviar ni auditar | POST /api/email/send-alerts | integration |
| I-757 | Usuario deshabilitado → 403 sin enviar | POST /api/email/send-alerts | integration |
| I-758 | El envío del admin queda en auditoría (CREATE `envio_alertas`, canal email, enviadas/omitidas, IP) | POST /api/email/send-alerts | integration |
| I-759 | WhatsApp: storeWorker → 403 sin consultar alertas, sin enviar ni auditar | POST /api/whatsapp/send-alerts | integration |
| I-760 | WhatsApp: todo envío del admin queda en auditoría, también el que no tenía alertas | POST /api/whatsapp/send-alerts | integration |
| I-761 | Anular una venta queda en auditoría (UPDATE `venta`, quién, venta y monto) | PATCH /api/ventas/[id] | integration |
| I-762 | Un intento de anulación rechazado (ya anulada, 409) queda en auditoría como `failure` con el motivo | PATCH /api/ventas/[id] | integration |
| I-763 | storeWorker que intenta anular → 403: queda el acceso denegado en `audit_logs` y ninguna anulación | PATCH /api/ventas/[id] | integration |
| I-764 | Abrir el recibo registra una consulta (VIEW) de esa venta; venta inexistente/otra tienda (404) no registra | GET /api/ventas/[id] | integration |
| I-765 | Generar el recibo HTML registra una consulta (VIEW) de esa venta; 404 no registra | GET /api/recibos/[ventaId] | integration |
| I-766 | El filtro `action=VIEW` es aceptado (antes 400) y llega a la query con el `store_id` propio | GET /api/audit-logs | integration |
| I-767 | REGRESIÓN: el listado de inventario incluye `codigo_barra` (el popup de edición de /inventory lo mostraba vacío) | GET /api/inventario | integration |
| I-768 | Cambio de contraseña sin sesión → 403 sin tocar Clerk | POST /api/admin/users/[id]/password | integration |
| I-769 | storeAdmin, storeWorker o sin rol → 403 sin tocar Clerk ni auditar (solo systemAdmin cambia contraseñas) | POST /api/admin/users/[id]/password | integration |
| I-770 | JWT con systemAdmin que la BD ya no confirma → 403 | POST /api/admin/users/[id]/password | integration |
| I-771 | systemAdmin: la contraseña va a Clerk (`updateUser`) y se cierran las sesiones del usuario | POST /api/admin/users/[id]/password | integration |
| I-772 | El cambio queda en auditoría (admin, usuario afectado, tienda del usuario) sin la contraseña | POST /api/admin/users/[id]/password | integration |
| I-773 | Contraseña corta, ausente o no string → 400 sin tocar Clerk | POST /api/admin/users/[id]/password | integration |
| I-774 | Usuario inexistente → 404 sin tocar Clerk | POST /api/admin/users/[id]/password | integration |
| I-775 | Clerk rechaza la contraseña (filtrada) → 422 con su mensaje y auditoría failure sin la contraseña | POST /api/admin/users/[id]/password | integration |
| I-776 | REGRESIÓN: editar usuario queda en auditoría sin entity_id (el id de Clerk no es uuid y la fila se perdía), con clerk_id, antes/después y la tienda del usuario | PATCH /api/admin/users/[id] | integration |
| I-777 | Clerk rechaza la edición → 422 con su mensaje y auditoría failure; I-777b: falla el guardado en la base → 500 y failure | PATCH /api/admin/users/[id] | integration |
| I-778 | REGRESIÓN: eliminar quita tienda y roles en Clerk, bloquea al usuario y recién entonces borra la fila (antes solo borraba la fila y el usuario seguía entrando); queda en auditoría | DELETE /api/admin/users/[id] | integration |
| I-779 | Si Clerk no puede bloquearlo → 502, la fila no se borra y auditoría failure | DELETE /api/admin/users/[id] | integration |
| I-780 | Usuario que ya no existe en Clerk (404) → se borra la fila igual | DELETE /api/admin/users/[id] | integration |
| I-781 | Bloqueado en Clerk pero falla el borrado en la base → 500 y auditoría failure que lo explica | DELETE /api/admin/users/[id] | integration |
| I-782 | El systemAdmin no puede eliminarse a sí mismo (400 sin tocar Clerk) | DELETE /api/admin/users/[id] | integration |
| I-783 | Usuario inexistente → 404 sin tocar Clerk | DELETE /api/admin/users/[id] | integration |
| I-784 | storeAdmin y storeWorker no pueden eliminar (403 sin bloquear ni borrar) | DELETE /api/admin/users/[id] | integration |
| I-785 | Asignar usuario queda en auditoría sin entity_id y con clerk_id; falla del guardado → 500 y failure (antes se ignoraba) | POST /api/admin/users | integration |
| I-786 | Editar vendedor queda en auditoría sin entity_id y con clerk_id; vendedor inexistente u otra tienda → 404 sin auditar | PATCH /api/workers | integration |
| CG-16 | Abrir la ficha de un cliente registra una consulta (VIEW) sin datos personales en la descripción; 404 no registra. CG-01…CG-15 viven en el mismo archivo y no estaban registrados | GET /api/clientes/[id] | integration |

### Integración — conteo, NC, GET productos/inventario, PATCH productos

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-594 | gramos_saco_abierto viaja al RPC y a la auditoría | POST /api/inventario/[id]/conteo | integration |
| I-595 | Gramos negativos / decimales / no numéricos → 400; producto no granel → 400 (I-595b) | POST /api/inventario/[id]/conteo | integration |
| I-596 | Devolución granel en kg (0.4) se acepta y viaja al RPC | POST /api/notas-credito | integration |
| I-597 | Más de 3 decimales, 0 o negativo → 400 sin RPC | POST /api/notas-credito | integration |
| I-598 | 'Cantidad inválida' de la BD → 400 | POST /api/notas-credito | integration |
| I-599 | Productos granel traen saco_abierto_gramos (tenant, saco abierto) | GET /api/productos | integration |
| I-600 | Sin productos granel no consulta sacos_abiertos | GET /api/productos | integration |
| I-601 | Inventario trae saco_abierto_gramos (null sin saco) | GET /api/inventario | integration |
| I-602 | Cambiar peso_gramos con saco abierto → 409 | PATCH /api/productos/[id] | integration |
| I-603 | CHECK granel sin peso → 400 | PATCH /api/productos/[id] | integration |

### Unitarios — src/lib/stock-errors.ts, src/lib/granel.ts

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| U-163 | Prefijos de error de las funciones de saco → 409/400 con el mensaje | lib/stock-errors | unit |
| U-164 | 9,967 con 14 500 g de 15 000 → 9 cerrados | lib/granel | unit |
| U-165 | Sin saco, recién abierto, redondeo a 3 decimales, fracción > 1, sin peso | lib/granel | unit |
| U-166 | Formato "N sacos + X kg" (G11) | lib/granel | unit |

### Componentes — POS granel, conteo, devolución, inventario

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| GR-U-11 | Muestra "N sacos + X kg" y gramos del saco abierto | SearchProductos | component |
| GR-U-12 | Gramos suficientes → addItem sin abrir_saco | SearchProductos | component |
| GR-U-13 | Gramos que exceden el saco exigen confirmar; al confirmar viaja abrir_saco (G1) | SearchProductos | component |
| GR-U-14 | Gramos granel ya en el carrito cuentan para la apertura; cancelar no agrega | SearchProductos | component |
| GR-U-15 | Más gramos que el stock total → error, no agrega | SearchProductos | component |
| GR-U-16 | "Abrí un saco nuevo" sin saco abierto → POST de apertura (D18) | SearchProductos | component |
| GR-U-17 | Con gramos en el saco, pide la merma y no llama a la API (G6) | SearchProductos | component |
| GR-U-18 | Merma exige motivo ≥ 5 y envía accion 'merma' | SearchProductos | component |
| GR-U-19 | Error de la API del saco se muestra | SearchProductos | component |
| GR-U-20 | Sin sacos cerrados no agrega un saco entero (I5) | SearchProductos | component |
| GR-U-21 | createVenta incluye abrir_saco en el body | pos/api | integration |
| CF-08 | Granel: "N sacos + X kg", pide cerrados + gramos del saco abierto | ConteoFisicoModal | component |
| CF-09 | Envía gramos_saco_abierto solo si se contaron | ConteoFisicoModal | component |
| CF-10 | Gramos con decimales bloquean el envío; no granel sin campo (CF-10b) | ConteoFisicoModal | component |
| CF-11 | REGRESIÓN (QA 2026-09-27): cantidad contada con decimales (unidad o sacos cerrados) bloquea el envío con mensaje; input step 1 | ConteoFisicoModal | component |
| DV-21 | Línea granel muestra los gramos a devolver, sin editar cantidad | DevolucionModal | component |
| DV-22 | Confirmar envía la cantidad pendiente en kg | DevolucionModal | component |
| DAB-01 | Clic → POST /api/productos/[id]/saco accion 'deshacer' | DeshacerAperturaButton | component |
| DAB-02 | Éxito invalida inventario, productos y lotes | DeshacerAperturaButton | component |
| DAB-03 | Error del servidor se muestra | DeshacerAperturaButton | component |
| IV-19 | "N sacos + X kg"; "Deshacer apertura" solo admin y con saco abierto (gate de UX) | InventoryPage | component |
| GR-U-05 | Sin precio_venta_kg no muestra "Vender a granel" | SearchProductos | component |
| GR-U-06 | Con precio_venta_kg muestra "Vender a granel" | SearchProductos | component |
| GR-U-07 | "Vender a granel" abre el input de gramos | SearchProductos | component |
| GR-U-08 | Previsualiza el precio mientras se escriben los gramos | SearchProductos | component |
| GR-U-09 | 500 g → addItem con cantidad 0.5 y subtotal correcto | SearchProductos | component |
| GR-U-10 | "Agregar" deshabilitado con gramos vacío o 0 | SearchProductos | component |

### Componentes — StoreLocationPicker (movido a tests/components/, 2026-09-24)

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| UI-01..UI-14 | Tests existentes de StoreLocationPicker; nunca se ejecutaban (ver nota). UI-13 destapó que el refactor b83f545 (ModalOverlay) perdió `aria-labelledby="pin-moved-title"` — corregido con la prop `labelledBy` de ModalOverlay | StoreLocationPicker | component |

---

## Fase 2 — Núcleo común de canales (plan `docs/canales-stock/stock_canales_externos.md` §6)

Migración 079 (UNIQUE por tienda en canal_ordenes, ciclo de vida, CHECK de
estados, canal_outbox, recargo_pct). Semántica en BD verificada con
`docs/canales-stock/stock_canales_fase2_verificacion.sql` (K1–K7). Fixtures de
Rappi en `tests/fixtures/canales/rappi/` (basados en la documentación pública).
`canales-webhook-idempotency.test.ts` se reemplazó por
`canales-webhook.test.ts`: probaba el formato anterior (event_type en el
cuerpo), contradicho por la documentación de Rappi; sus 3 casos siguen
cubiertos por I-609, I-613/I-614 e I-617.

### Integración — POST /api/canales/webhook/[canal]

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-604 | Canal fuera de ENABLED_CHANNELS → 404 sin BD | POST /api/canales/webhook/[canal] | integration |
| I-605 | PedidosYa/UberEats/pos/desconocido → 404 (integración pendiente) | POST /api/canales/webhook/[canal] | integration |
| I-606 | store_id ausente o no UUID → 400 | POST /api/canales/webhook/[canal] | integration |
| I-607 | Canal deshabilitado global o sin config activa en la tienda → 404 | POST /api/canales/webhook/[canal] | integration |
| I-608 | Config buscada por store_id de la URL, canal y activo (tenant) | POST /api/canales/webhook/[canal] | integration |
| I-609 | Firma inválida / otro secreto / ausente → 401 sin persistir | POST /api/canales/webhook/[canal] | integration |
| I-610 | Replay (timestamp viejo) → 401 | POST /api/canales/webhook/[canal] | integration |
| I-611 | Credenciales con campos anteriores o indescifrables → 503 sin exponerlas | POST /api/canales/webhook/[canal] | integration |
| I-612 | Payload inválido o evento ausente → 400/401 sin persistir | POST /api/canales/webhook/[canal] | integration |
| I-613 | NEW_ORDER → 201, upsert ON CONFLICT DO NOTHING con ítems normalizados | POST /api/canales/webhook/[canal] | integration |
| I-614 | Reentrega → 200 duplicada | POST /api/canales/webhook/[canal] | integration |
| I-615 | Error de BD → 500 genérico | POST /api/canales/webhook/[canal] | integration |
| I-616 | Evento de otra tienda de la plataforma → 403 | POST /api/canales/webhook/[canal] | integration |
| I-617 | PING → {status:"OK", description:"Store on"} | POST /api/canales/webhook/[canal] | integration |
| I-618 | ORDER_EVENT_CANCEL cancela solo la orden pending de la tienda/canal | POST /api/canales/webhook/[canal] | integration |
| I-619 | ORDER_OTHER_EVENT / ignorados → 200 sin escribir (Fase 5: MENU_APPROVED pasó a I-678) | POST /api/canales/webhook/[canal] | integration |
| I-620 | Secreto por evento (webhook_secret_<EVENTO>) | POST /api/canales/webhook/[canal] | integration |

### Integración — /api/canales/config (2.3, 2.7, D8)

| ID | Descripción | Ruta | Tipo |
|----|-------------|------|------|
| I-621 | storeWorker → 403 en POST y PATCH | /api/canales/config | integration |
| I-622 | storeAdmin de otra tienda → 403 | /api/canales/config | integration |
| I-623 | store_id de Rappi → external_store_id (C4) | /api/canales/config | integration |
| I-624 | Activar PedidosYa/UberEats → 409 "Integración pendiente"; guardar sí | /api/canales/config | integration |
| I-625 | Campos anteriores o claves desconocidas no activan; webhook_secret_<EVENTO> sí | /api/canales/config | integration |

### Unitarios — dominio y contrato de adaptadores

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| U-167..U-170 | Máquina de estados de canal_ordenes (§4.3) y paridad con el CHECK de la BD (000_baseline; antes 079) | lib/canales/domain/estados | unit |
| U-171..U-174 | Precio por canal D7/D13/D14 (sin error de float; propiedad) | lib/canales/domain/precio | unit |
| ~~U-175..U-176~~ | Eliminados 2026-10-14 con `lib/canales/domain/disponibilidad.ts` (código sin uso; la regla vive en SQL, migración 082) | — | unit |
| CTR-01..CTR-08 | Contrato parametrizado por adaptador: firma válida/inválida/replay, parseo de fixtures, payload y credenciales inválidas | adapters/* | unit |
| CTR-09..CTR-14 | Rappi: evento por URL, secreto por evento, normalización, llamadas salientes con contexto (C4), token cacheado y URL base de producción (C19) | adapters/rappi | unit |
| MW-30..MW-31 | Webhook de canales es ruta pública; el resto de /api/canales no | middleware | unit |

### Componentes — CanalConfigPage

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| CC-17 | PedidosYa/UberEats: aviso "Integración pendiente" y activar no envía request | CanalConfigPage | component |
| CC-18 | PedidosYa puede guardar credenciales sin activar | CanalConfigPage | component |
| CC-19 | Rappi sin aviso y con los campos de la fuente única | CanalConfigPage | component |

---

## Fase 3 — Aceptación automática y ciclo de vida (plan `docs/canales-stock/stock_canales_externos.md` §6)

Migraciones 080 (`claim_canal_outbox`, FOR UPDATE SKIP LOCKED) y 081 (DROP
`stock_reservas`); verificación real en
`docs/canales-stock/stock_canales_fase3_verificacion.sql` (L1–L7). Tests
retirados: `canales-accept.test.ts` (I-519..I-530, aceptación manual → ahora
I-626..I-637), `RappiOrdenesPage/PedidosYaOrdenesPage/UberEatsOrdenesPage`
(CO-01..CO-12 → PCN-01..09), `cron-stock-reservas-expiry.test.ts`
(I-274..I-276, reservas eliminadas por D6).

### Integración — procesarOrden (3.2, 3.6)

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| I-626 | Orden de otra tienda / no pending → omitida sin efectos | procesarOrden | integration |
| I-627 | Reclamo atómico pending → processing; perdido → omitida | procesarOrden | integration |
| I-628 | crear_venta_tx: SKU de la tienda, precio de la plataforma, IVA extraído, procedencia = canal, idempotency key por tienda | procesarOrden | integration |
| I-629 | accepted + venta_id desde processing; outbox confirm con dedupe | procesarOrden | integration |
| I-630 | Asientos de ingreso y COGS, auditoría y sync al Hub (C18) | procesarOrden | integration |
| I-631 | Reintento idempotente (created=false) sin repetir efectos | procesarOrden | integration |
| I-632 | SKU sin producto activo → rejected ITEM_NOT_FOUND + outbox reject | procesarOrden | integration |
| I-633 | Sin stock físico (D16) → rejected ITEM_OUT_OF_STOCK | procesarOrden | integration |
| I-634 | Confirmación ya encolada (23505) no es error | procesarOrden | integration |
| I-635 | Orden sin ítems → rejected OTHER | procesarOrden | integration |
| I-636 | Error transitorio → pending con ultimo_error | procesarOrden | integration |
| I-637 | Intentos agotados → failed | procesarOrden | integration |

### Integración — cancelación, outbox, rutas y cron

| ID | Descripción | Ruta / dónde | Tipo |
|----|-------------|--------------|------|
| I-638 | pending → cancelled sin venta, tenant + canal + orden | cancelarOrdenCanal | integration |
| I-639 | accepted/ready → anularVenta + cancelled + outbox descartada (C10) | cancelarOrdenCanal | integration |
| I-640 | Venta ya anulada (409) sigue; otro error no cancela | cancelarOrdenCanal | integration |
| I-641 | processing o carrera perdida → en_proceso | cancelarOrdenCanal | integration |
| I-642 | Inexistente, terminal o entregada → ignorada | cancelarOrdenCanal | integration |
| I-643 | claim_canal_outbox + despacho confirm/reject/ready con contexto de la tienda | procesarOutbox | integration |
| I-644 | Error de plataforma → pending con backoff; agotado → dead (C11) | procesarOutbox | integration |
| I-645 | Canal deshabilitado o tipo desconocido → nunca éxito silencioso (Fase 4: ya no usa availability) | procesarOutbox | integration |
| I-646 | Backoff exponencial acotado a 60 min | procesarOutbox | integration |
| I-647 | storeWorker marca lista: accepted → ready atómico + outbox ready (D8) | POST /api/canales/orders/[id]/ready | integration |
| I-648 | Otra tienda / inexistente / no UUID → 404 | POST /api/canales/orders/[id]/ready | integration |
| I-649 | Ya lista u otro estado → 409 sin outbox | POST /api/canales/orders/[id]/ready | integration |
| I-650 | Sin sesión → 401 | POST /api/canales/orders/[id]/ready | integration |
| I-651 | Admin reintenta failed → pending y reprocesa | POST /api/canales/orders/[id]/retry | integration |
| I-652 | storeWorker / admin de otra tienda → 403 | POST /api/canales/orders/[id]/retry | integration |
| I-653 | No failed → 409; inexistente → 404 | POST /api/canales/orders/[id]/retry | integration |
| I-654 | Lista órdenes activas de la tienda; filtros validados (sin reserved) | GET /api/canales/orders | integration |
| I-655 | Sin sesión → 401 | GET /api/canales/orders | integration |
| I-656 | Cron sin Bearer válido o sin CRON_SECRET → 401 | POST /api/cron/canales-outbox | integration |
| I-657 | Cron recupera processing atascadas, procesa pending y corre la outbox | POST /api/cron/canales-outbox | integration |
| I-658 | NEW_ORDER nueva agenda procesarOrden + outbox en after(); duplicada no | POST /api/canales/webhook/[canal] | integration |
| I-659 | Sin CRON_SECRET, "Bearer undefined" → 401 | GET /api/cron/email-alerts | integration |
| I-660 | Sin CRON_SECRET, "Bearer undefined" → 401 | POST /api/cron/audit-cleanup | integration |
| MW-32 | /api/cron/* es ruta pública (auth por CRON_SECRET) | middleware | unit |

### Componentes — pedidos de canales en el POS (3.8)

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| PCN-01 | Muestra canal, número, ítems, total y estado | PedidosCanales | component |
| PCN-02 | Estados de carga y vacío | PedidosCanales | component |
| PCN-03 | Filtro de canal viaja a la API | PedidosCanales | component |
| PCN-04 | "Marcar lista" llama POST .../ready y recarga | PedidosCanales | component |
| PCN-05 | Error de la API visible | PedidosCanales | component |
| PCN-06 | "Reintentar" solo admin (gate de UX) y llama POST .../retry | PedidosCanales | component |
| PCN-07 | processing sin acciones | PedidosCanales | component |
| PCN-08 | Aviso visual de pedido nuevo entre refrescos | PedidosCanales | component |
| PCN-09 | Error de carga visible | PedidosCanales | component |
| PCA-01 | Aviso del POS enlaza a /pos/pedidos con contador | PedidosCanalesAviso | component |
| PCA-02 | Sin conexión: enlace disponible sin contador | PedidosCanalesAviso | component |

## Fase 4 — Catálogo, precios y disponibilidad (plan `docs/canales-stock/stock_canales_externos.md` §6)

Migración 082 (`canal_producto_config.precio_override`, estado publicado,
`unidades_vendibles_canal`, `estado_disponibilidad_canal`,
`cupos_canal_tienda`, `encolar_disponibilidad_canal` y triggers de
disponibilidad); verificación real en
`docs/canales-stock/stock_canales_fase4_verificacion.sql` (M1–M14: el trigger
encola al cruzar el mínimo en ambos sentidos, no encola sin cambio,
coalescencia, lotes vencidos, licencia, tenant, grants).

### Integración — worker, rutas y cron

| ID | Descripción | Ruta / dónde | Tipo |
|----|-------------|--------------|------|
| I-661 | Lee el estado actual por tienda/canal, envía solo cambios y registra lo publicado | publicarDisponibilidad | integration |
| I-662 | Sin cambios → sin llamada ni escritura; completo → republica todo | publicarDisponibilidad | integration |
| I-663 | Criterio de salida: venta al mínimo → 1 "apagar"; OC → 1 "encender" | publicarDisponibilidad + RappiAdapter | integration |
| I-664 | availability → publica y re-verifica cambios ocurridos durante el proceso | procesarOutbox | integration |
| I-665 | catalog → habilitados con precio del canal, marca/retira publicados y encola disponibilidad completa | procesarOutbox | integration |
| I-666 | Catálogo vacío → sin llamada y dead sin reintentos | procesarOutbox | integration |
| I-667 | Lista productos con precio del canal, cupo y estado; todo filtrado por tienda | GET /api/canales/[canal]/productos | integration |
| I-668 | 401 / 403 storeWorker (D8) / 404 canal desconocido o sin configurar | GET /api/canales/[canal]/productos | integration |
| I-669 | Habilitar producto nuevo → INSERT con store_id de la sesión + auditoría | PUT /api/canales/[canal]/productos | integration |
| I-670 | Existente → UPDATE por tienda; override ausente no se toca, null lo quita | PUT /api/canales/[canal]/productos | integration |
| I-671 | Producto de otra tienda (IDOR) → 404 sin escrituras | PUT /api/canales/[canal]/productos | integration |
| I-672 | store_id en body, precio inválido, id inválido → 400; 401; 403 | PUT /api/canales/[canal]/productos | integration |
| I-673 | Encola catalog con dedupe → 202; ya vivo → ya_en_curso | POST /api/canales/catalog | integration |
| I-674 | 401 / 403 / 400 / 409 no desplegado o inactivo / 404 / 422 sin habilitados | POST /api/canales/catalog | integration |
| I-675 | recargo_pct por tienda; rechaza negativo, > 100, > 2 decimales; 403 worker | PATCH /api/canales/config | integration |
| I-676 | Sin Bearer CRON_SECRET → 401 sin tocar la BD | POST /api/cron/canales-reconciliar | integration |
| I-677 | Encola disponibilidad completa por tienda/canal publicada, activa y desplegada | POST /api/cron/canales-reconciliar | integration |

### Unitarios

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| U-177 | Modo toggle: solo cambios; completo → todo; sin cantidad | itemsAPublicar | unit |
| U-178 | Modo quantity: envía cupo, 0 si no disponible; cambio de cupo cuenta | itemsAPublicar | unit |
| U-179 | Precio: override ?? base (oferta) × recargo, hacia arriba a la decena | armarCatalogo | unit |
| U-180 | Omite sin precio, inactivo y producto de otra tienda | armarCatalogo | unit |
| U-181 | Sin CRON_SECRET siempre rechaza; solo el Bearer exacto | cronAutorizado | unit |

### Componentes — catálogo por canal (4.4)

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| CTC-01 | Carga y muestra stock, mínimo, cupo, precios y estado publicado | CatalogoCanal | component |
| CTC-02 | Sin productos: vacío y "Publicar" deshabilitado | CatalogoCanal | component |
| CTC-03 | Toggle "Vender" → PUT con habilitado y recarga | CatalogoCanal | component |
| CTC-04 | Precio fijo → PUT con override; vacío → null; inválido → error sin request | CatalogoCanal | component |
| CTC-05 | "Publicar catálogo" → POST /api/canales/catalog y aviso | CatalogoCanal | component |
| CTC-06 | "Guardar recargo" → PATCH config; fuera de rango → error sin request | CatalogoCanal | component |
| CTC-07 | 403 al cargar → mensaje de solo administradores (UX) | CatalogoCanal | component |
| CTC-08 | Error de la API en una mutación visible | CatalogoCanal | component |
| CTC-09 | Las tres páginas de catálogo usan el componente con su canal | canales/*/catalogo | component |
| CC-20 | Enlace "Catálogo y precios" solo con canal configurado e integración disponible | CanalConfigPage | component |

## Fase 5 — Seguridad, contabilidad y operación (plan `docs/canales-stock/stock_canales_externos.md` §6)

Migración 083 (CHECK/UNIQUE de `canal_liquidaciones`, `canal_config.menu_estado`);
verificación real en `docs/canales-stock/stock_canales_fase5_verificacion.sql` (N1–N4).

### Integración

| ID | Descripción | Ruta / dónde | Tipo |
|----|-------------|--------------|------|
| I-678 | MENU_APPROVED / MENU_REJECTED firmados → estado del menú de la tienda; sin firma nada | POST /api/canales/webhook/[canal] | integration |
| I-679 | Rechazo automático y falla definitiva auditados como sistema; reintento transitorio no | procesarOrden | integration |
| I-680 | Todo /api/canales/** sin sesión → 401 sin tocar la BD | /api/canales/** | integration |
| I-681 | Usuario deshabilitado → 403 sin tocar la BD | /api/canales/** | integration |
| I-682 | storeWorker o admin de otra tienda → 403 en rutas de admin (D8) | /api/canales/** | integration |
| I-683 | storeWorker sí lista pedidos y marca lista | GET /api/canales/orders, POST .../ready | integration |
| I-684 | Liquidación: store de sesión, neto calculado, asiento D24 balanceado y vinculado, auditoría | POST /api/canales/liquidacion | integration |
| I-685 | store_id/monto_neto del cliente, comisión > bruto, período invertido, decimales → 400 | POST /api/canales/liquidacion | integration |
| I-686 | Período cerrado → 409 sin insertar; duplicada (UNIQUE) → 409 sin asiento | POST /api/canales/liquidacion | integration |
| I-687 | Asiento falla → compensación (DELETE por tienda) y 500 | POST /api/canales/liquidacion | integration |
| I-688 | Lista por tienda con filtro de canal validado | GET /api/canales/liquidacion | integration |
| I-689 | Alertas desde outbox/pedidos/menú de la tienda | GET /api/canales/alertas | integration |
| I-690 | Reintento de una llamada dead: tenant, 404, 409, 400 | POST /api/canales/alertas | integration |
| I-691 | Catálogo publicado → menu_estado enviado | procesarOutbox | integration |

### Unitarios

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| U-182 | Asiento D24 (ejemplo del usuario) y CxC por canal | lineasLiquidacionCanal | unit |
| U-183 | Siempre balanceado, sin líneas en cero, IVA extraído | lineasLiquidacionCanal | unit |
| U-184 | Límite de confianza de la liquidación | LiquidacionCanalSchema | unit |
| U-185 | Clasificación de errores de credenciales/token | esErrorCredenciales | unit |
| U-186 | Una alerta de credenciales por canal; dead reintentable | armarAlertas | unit |
| U-187 | is_disabled, sin fila, error → fail-closed | usuarioDeshabilitado | unit |
| U-188 | Estado del menú por tienda/canal, auditoría, no lanza | registrarEstadoMenu | unit |
| U-189 | 401 invalida el token cacheado (token expirado) | rappiFetch | unit |

### Componentes

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| ALC-01 | Alertas con detalle y enlaces de acción | AlertasCanales | component |
| ALC-02 | Sin alertas o 403 → nada (UX) | AlertasCanales | component |
| ALC-03 | "Reintentar" → POST con id y recarga | AlertasCanales | component |
| ALC-04 | Error del reintento visible | AlertasCanales | component |
| ALC-05 | Error de carga visible | AlertasCanales | component |
| LQC-01 | Lista liquidaciones del canal | LiquidacionesCanal | component |
| LQC-02 | Vacío | LiquidacionesCanal | component |
| LQC-03 | Registrar → POST con montos enteros y previsualización del depositado | LiquidacionesCanal | component |
| LQC-04 | Incompleto o comisión > bruto → error sin request | LiquidacionesCanal | component |
| LQC-05 | Error de la API visible | LiquidacionesCanal | component |
| CC-21 | Sección de liquidaciones solo con canal configurado | CanalConfigPage | component |

## Fase 6 — Salida a producción por canal (plan `docs/canales-stock/stock_canales_externos.md` §6)

Migraciones 084 (`canal_config.ultimo_evento_*`, `estado_cron_canales`) y 085
(pg_cron + pg_net, aplicar tras el despliegue). Runbook:
`docs/canales-stock/rappi_salida_produccion.md`.

### Integración

| ID | Descripción | Ruta / dónde | Tipo |
|----|-------------|--------------|------|
| I-692 | Evento con firma válida registra último evento de la tienda/canal; sin firma no | POST /api/canales/webhook/[canal] | integration |
| I-693 | Checklist con datos de la tienda y URLs del webhook por evento | GET /api/canales/[canal]/preparacion | integration |
| I-694 | Nunca expone credenciales, secretos ni valores de env | GET /api/canales/[canal]/preparacion | integration |
| I-695 | Credenciales inválidas, sin config, sin pg_cron → estados, no 500 | GET /api/canales/[canal]/preparacion | integration |
| I-696 | 401 / 403 deshabilitado o worker / 404 / 409 sin adaptador | GET /api/canales/[canal]/preparacion | integration |

### Unitarios

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| U-190 | Todo configurado → listo | evaluarPreparacion | unit |
| U-191 | Webhook: sin eventos / reciente / más de 15 min | evaluarPreparacion | unit |
| U-192 | Menú enviado/rechazado; stock mínimo 0 con nombres | evaluarPreparacion | unit |
| U-193 | Entorno (prod vs dev), credenciales, crons, outbox, catálogo | evaluarPreparacion | unit |
| U-194 | El simulador firma y arma eventos que el adaptador real acepta | scripts/canales/simular-rappi.mjs | unit |

### Componentes

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| PRC-01 | Ítems con estado, "Faltan pasos" y URLs del webhook | PreparacionCanal | component |
| PRC-02 | Todo ok → "Listo" | PreparacionCanal | component |
| PRC-03 | Copiar URL y "Volver a verificar" | PreparacionCanal | component |
| PRC-04 | Error de la API visible | PreparacionCanal | component |
| PRC-05 | Respuesta con otra forma → error sin romper el render | PreparacionCanal | component |
| CC-22 | La página del canal muestra la preparación | CanalConfigPage | component |

## Auditoría de cobertura de feat/stockCanales (2026-09-26)

Cruce de las líneas cambiadas en la rama (vs `main`) con la cobertura real de
`jest --coverage`: ramas de error y caminos alternativos que ningún test
ejecutaba. `tests/integration/api/canales-instagram.test.ts` tenía 8
placeholders `expect(true).toBe(true)` (sin ID) que no ejecutaban ninguna ruta:
se reemplazaron por I-722..I-729.

Regresión incluida: `esCanalConfigurable` y `canalImplementado` usaban `in`,
que acepta claves del prototipo ("toString", "__proto__", "constructor");
corregido con `hasOwnProperty` (U-195, U-196 fallan sin el fix).

### Integración

| ID | Descripción | Ruta / dónde | Tipo |
|----|-------------|--------------|------|
| I-697 | Canal desconocido en la orden → reintento/fallida, nunca venta ni rechazo | procesarOrden | integration |
| I-698 | Error leyendo productos → reintento sin venta | procesarOrden | integration |
| I-699 | CHECK de procedencia (23514) → reintento + error de configuración logueado | procesarOrden | integration |
| I-700 | Costo 0 → sin asiento COGS; asiento de ingreso no creado se loguea; sin Hub si no hay productos | procesarOrden | integration |
| I-701 | COGS no creado se loguea; productos actualizados → Hub sincronizado | procesarOrden | integration |
| I-702 | Orden accepted/ready sin venta → cancela, descarta outbox y audita sin anular | cancelarOrdenCanal | integration |
| I-703 | Error inesperado en contexto o parseo se propaga (no se convierte en 4xx) | recibirEventoWebhook | integration |
| I-704 | Falla al registrar el último evento no bloquea el evento autenticado | recibirEventoWebhook | integration |
| I-705 | GET: error de BD → 500; sin precio → precio_canal null | GET /api/canales/[canal]/productos | integration |
| I-706 | PUT: update falla → 500; insert 23505 → 409; otro → 500; sin auditoría | PUT /api/canales/[canal]/productos | integration |
| I-707 | GET con error de BD → 500; POST con error ≠ 23505 → 500 | /api/canales/alertas | integration |
| I-708 | GET filtra por canal y tienda; error → 500 | GET /api/canales/liquidacion | integration |
| I-709 | Asiento creado pero vínculo falla → 201 + log, sin borrar la liquidación | POST /api/canales/liquidacion | integration |
| I-710 | ?canal= filtra además de la tienda; error → 500 | GET /api/canales/orders | integration |
| I-711 | Error de BD → 500; canal sin flujo externo → lista sin outbox | POST /api/canales/orders/[id]/ready | integration |
| I-712 | Id no UUID → 404 sin BD; error → 500 sin reprocesar | POST /api/canales/orders/[id]/retry | integration |
| I-713 | Error leyendo lo publicado → 500 sin encolar | cron canales-reconciliar | integration |
| I-714 | 23505 no cuenta como encolado; un error al encolar no corta el resto | cron canales-reconciliar | integration |
| I-715 | Error de BD en config o catálogo → 500 sin datos parciales | GET /api/canales/[canal]/preparacion | integration |
| I-716 | increment_stock falla → error mapeado (409/500) sin stock_movements | PATCH /api/ordenes-compra/[id] (recibir) | integration |
| I-717 | Error leyendo sacos_abiertos → 500 | GET /api/inventario | integration |
| I-718 | Error leyendo sacos_abiertos → 500; sin granel no se consulta | GET /api/productos | integration |
| I-719 | Conversión a LOTE-0 falla → 200 + auditoría de fallo | PATCH /api/productos/[id] | integration |
| I-720 | Conversión no-op → sin auditoría de lote; lote creado → auditoría con su id | PATCH /api/productos/[id] | integration |
| I-721 | Producto no releíble tras merma/conteo → responde igual sin sincronizar al Hub | POST saco / POST conteo | integration |
| I-722 | Lista por tienda, filtro status; error → 500 | GET /api/canales/instagram/posts | integration |
| I-723 | store_id de la sesión (body ignorado); published vs scheduled | POST /api/canales/instagram/posts | integration |
| I-724 | Carrusel en orden; errores → 500; payload inválido → 400 sin BD | POST /api/canales/instagram/posts | integration |
| I-725 | Edita post programado (solo campos enviados, por store_id) | PATCH /api/canales/instagram/posts/[id] | integration |
| I-726 | Otra tienda/inexistente → 404 sin escribir; publicado → 409; inválido → 400 | PATCH/DELETE /api/canales/instagram/posts/[id] | integration |
| I-727 | DELETE por id + store_id; error de BD → 500 | PATCH/DELETE /api/canales/instagram/posts/[id] | integration |
| I-728 | Sube bajo la carpeta de la tienda y devuelve URL pública | POST /api/canales/instagram/upload | integration |
| I-729 | Sin archivo / tipo no permitido / > 10 MB → 400; error del Storage → 500 | POST /api/canales/instagram/upload | integration |

### Unitarios

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| U-195 | Solo canales con adaptador; nunca claves del prototipo; sin ENABLED_CHANNELS → null | registry | unit |
| U-196 | Solo ids conocidos (ni prototipo ni no-strings) — regresión `in` | esCanalConfigurable | unit |
| U-207 | `maxRequestsDesdeEnv`: entero positivo de la env; ausente o inválido ("0", "-5", "abc", "1e3") → valor por defecto (un typo no desactiva el límite) | rateLimit | unit |
| U-208 | `apiGeneralLimit`: sin `RATE_LIMIT_API_MAX` sigue en 100/15 min (la 101 → 429); con 150 permite 150; valor inválido vuelve a 100 | rateLimit | unit |
| U-197 | Token 200 sin access_token → PlataformaError, sin caché | rappiFetch | unit |
| U-198 | Error ≠ 401 no invalida el token cacheado | rappiFetch | unit |
| U-199 | Config activa sin credenciales → CredencialesInvalidasError | loadChannelContext | unit |
| U-200 | 23505 idempotente; otro error lanza con código | encolarOutbox | unit |
| U-201 | Nuevo → true; 23505 → false; otro error lanza | encolarTrabajoTienda | unit |
| U-202 | Error al reclamar lanza; canal desconocido → reintento | procesarOutbox | unit |
| U-203 | Re-verificación de disponibilidad falla → sigue contando como hecho | procesarOutbox | unit |
| U-204 | Catálogo: error de lectura sin push; error al registrar publicado/retirado lanza | publicarCatalogo | unit |
| U-205 | Disponibilidad: error del RPC sin push; error al registrar lanza | publicarDisponibilidad | unit |
| U-206 | POST a /api/productos/{id}/saco; errores con mensaje, status o sin JSON | accionSaco (pos/api.ts) | unit |
| CTR-15 | Header Rappi-Signature malformado → false, nunca lanza | firmaRappiValida | unit |
| CTR-16 | Header con espacios/segmentos extra válido; sin secreto o firma truncada → false | firmaRappiValida | unit |
| CTR-17 | ORDER_EVENT_CANCEL / ORDER_OTHER_EVENT sin order_id válido → PayloadInvalidoError | RappiAdapter.parseEvent | unit |
| CTR-18 | El mensaje de error nombra el campo, no el contenido del cuerpo | RappiAdapter.parseEvent | unit |

### Componentes

| ID | Descripción | Dónde | Tipo |
|----|-------------|-------|------|
| CTC-10 | Guardar producto: error de la API visible sin recargar; red → mensaje de red | CatalogoCanal | component |
| CTC-11 | Guardar recargo: error genérico o de red visible; nunca "guardado" | CatalogoCanal | component |
| LQC-06 | Carga de liquidaciones falla (HTTP o red) → mensaje visible | LiquidacionesCanal | component |
| PRC-06 | Falla de red al cargar la preparación → mensaje visible | PreparacionCanal | component |
| PCA-03 | Ignora no-OK; se actualiza por intervalo y se detiene al desmontar | PedidosCanalesAviso | component |
| PCA-04 | Sin canal de pedidos activo el aviso del POS no consulta pedidos (ni por intervalo); el enlace sigue | PedidosCanalesAviso | component |
| PCA-05 | El POS pasa al aviso pedidos_canales de GET /api/tienda/nombre: true → consulta pedidos; false o error → nunca | POSPage | component |
| CNP-01 | Cargando y estado por canal (POS siempre activo) con alertas | CanalesPage (/canales) | component |
| CNP-02 | Navegación a configuración; Instagram activo → publicaciones | CanalesPage (/canales) | component |
| CNP-03 | Config no-lista o falla de red → todos sin configurar, sin romper | CanalesPage (/canales) | component |
| PPD-01 | /pos/pedidos pasa el canal (solo string) y enlaza al POS | pos/pedidos/page | component |
| PPD-02 | Rutas antiguas /canales/*/ordenes redirigen a /pos/pedidos?canal= | canales/*/ordenes/page | component |

## Correcciones de la sesión de QA manual (2026-09-27)

| ID | Descripción | Ruta / dónde | Tipo |
|----|-------------|--------------|------|
| U-209 | REGRESIÓN BUG 2: cada limitador tiene su propio contador; agotar el general no bloquea el webhook de canales y viceversa | rateLimit | unit |
| U-210 | `fetchJson`: 429 → ApiError con Retry-After y "Demasiadas solicitudes…"; 5xx sin mensaje interno; 4xx con mensaje de negocio; `reintentarQuery` no reintenta 429/4xx | api-client | unit |
| IV-20 | REGRESIÓN BUG 2: 429 en /api/inventario muestra "Demasiadas solicitudes. Reintenta en N s." y no "Sin productos" | InventoryPage | component |
| C-69 | REGRESIÓN BUG 2: 429/500 al cargar la venta muestran su mensaje; solo el 404 es "Venta no encontrada." | SalesTicketPage | component |
| AL-06 | REGRESIÓN BUG 2: un 429 no queda en caché como nombre de tienda ni como catálogo precargado del POS | AppLayout | component |
| U-211 | REGRESIÓN BUG 3: `canalActivoEfectivo` — integración pendiente siempre inactiva; sin adaptador para pedidosya/ubereats aunque estén en ENABLED_CHANNELS | campos / registry | unit |
| I-731 | REGRESIÓN BUG 3: GET y PATCH de /api/canales/config informan inactivo un canal pendiente con fila activo=true, sin tocar la columna | /api/canales/config | integration |
| CNP-04 | REGRESIÓN BUG 3: /canales muestra PedidosYa y Uber Eats "Inactivo" aunque la config diga activo=true | CanalesPage | component |
| CC-23 | REGRESIÓN BUG 3: /canales/pedidosya con fila activo=true muestra "Canal inactivo" junto al aviso de integración pendiente | CanalConfigPage | component |
| U-212 | BUG 4: `LiquidacionCanalSchema` rechaza de forma aislada fechas invertidas (path periodo_hasta) y comisión > bruto (path comision); comisión = bruto y período de un día válidos | LiquidacionCanalSchema | unit |
| LQC-07 | REGRESIÓN BUG 4: formulario vacío → mensaje por cada campo requerido (aria-invalid), sin request | LiquidacionesCanal | component |
| LQC-08 | REGRESIÓN BUG 4: período invertido → mensaje en «Período hasta» y sin request; al corregir se envía | LiquidacionesCanal | component |
| C-70 | REGRESIÓN BUG 5: en "Devoluciones registradas" una NC anulada muestra "Anulada" atenuada (no "Saldo a favor"); usada y activa conservan su etiqueta | SalesTicketPage | component |
| LQC-09 | REGRESIÓN BUG 6: "Depositado" muestra "—" con montos inválidos (bruto ≤ 0, comisión > bruto o negativa, decimales), nunca un valor negativo; comisión = bruto → $0 | LiquidacionesCanal | component |
| I-732 | REGRESIÓN BUG 7: PATCH recargo_pct (10.125, -1, 100.01, "10") y PUT precio_override (5990.5, 0, -10, "1000") → 400 con mensaje de negocio en español, no el de zod | /api/canales/config, /api/canales/[canal]/productos | integration |
| U-213 | REGRESIÓN BUG 8: `estadoSacos` informa `residuo` (stock con decimales sin saco abierto, ej. 0.2) y `formatoSacos` lo muestra "(+0,2 saco sin asignar)"; stock consistente sin residuo | granel | unit |
| GR-U-22 | REGRESIÓN BUG 8: fila de gramos con flex-wrap (Cancelar no se sale), motivo de merma en fila propia (w-full), residuo visible en la tarjeta | SearchProductos | component |
| I-733 | REGRESIÓN BUG 8: movimiento de venta sin user_id muestra al vendedor de la venta (buscada con store_id de la sesión); venta de canal sin vendedor y ajustes sin usuario siguen "Sistema" | GET /api/stock-movements | integration |
| IV-21 | REGRESIÓN BUG 8: en el historial el color del tipo sigue el signo de la cantidad (ajuste_conteo positivo verde, salida roja, 0 gris) | InventoryPage | component |
| IV-22 | Filtro "Margen bajo" (5% por defecto) lista solo los bajo el %, de menor a mayor, con margen, granel por kilo, precio sugerido y aviso de productos sin costo | InventoryPage | component |
| IV-23 | Cambiar el % recalcula la lista; un % fuera de 0–99,9 lo avisa; apagar el filtro vuelve a la lista completa | InventoryPage | component |
| IV-24 | Gate de UX: storeWorker no ve el filtro "Margen bajo" (/api/inventario ya es solo admin) | InventoryPage | component |
| IV-25 | "Eliminar" pide confirmación ("¿Está seguro? Esto borrará…"), llama DELETE /api/productos/[id] y avisa "Producto eliminado" | InventoryPage | component |
| IV-26 | Si el servidor solo desactiva, el aviso dice "tiene <motivos>, por lo que no se eliminará y solo se desactivará" | InventoryPage | component |
| IV-27 | Cancelar no llama a la API; un error de DELETE se muestra en la confirmación | InventoryPage | component |
| IV-28 | "Desactivados" pide ?inactivos=1 y "Reactivar" manda PATCH { activo: true } | InventoryPage | component |
| IV-29 | Gate de UX: storeWorker no ve "Eliminar" ni "Desactivados" (el servidor lo exige: I-864, I-873) | InventoryPage | component |
| U-214 | REGRESIÓN: `aplicarRateLimit` — con sesión, límite por usuario (600 / 5 min; dos usuarios de la misma IP no comparten cupo); sin sesión, por IP (100 / 15 min); webhook de canales con su propio límite | rateLimit / middleware | unit |
| SEC-11 | REGRESIÓN (QA 2026-09-27): PATCH /api/ventas/[id] (anular) solo storeAdmin/systemAdmin de la tienda — storeWorker, sin metadata, admin de otra tienda o deshabilitado → 403 sin llamar a anular_venta_tx; admin y systemAdmin → 200 | PATCH /api/ventas/[id] | integration |
| SEC-12 | REGRESIÓN (QA 2026-09-27): POST /api/notas-credito solo storeAdmin/systemAdmin — storeWorker, admin de otra tienda o deshabilitado → 403 sin RPC; sin sesión → 401; admin → 200 | POST /api/notas-credito | integration |
| SEC-13 | REGRESIÓN (QA 2026-09-27): GET /api/inventario (incluye costo) y GET /api/ventas (listado) solo storeAdmin/systemAdmin — storeWorker → 403 sin consultar | GET /api/inventario, GET /api/ventas | integration |
| SEC-14 | QA 2026-09-27: GET /api/ventas/[id] para el worker — venta de hoy (aunque la vendió otro) → 200; antigua suya → 200; antigua de otro o sin vendedor → 404 genérico; worker deshabilitado → 403; admin lee cualquiera de su tienda | GET /api/ventas/[id] | integration |
| U-215 | `fechaNegocioISO`: fecha en America/Santiago sin depender del TZ del proceso (02:00Z → día anterior; invierno UTC-4) | dates | unit |
| MW-33 | REGRESIÓN (QA 2026-09-27): el worker puede abrir /sales/:id (recibo del POS con ?autoPrint=1); /sales, subrutas más profundas, /inventory y /canales siguen negadas | workerAllowedRoutes (middleware) | unit |
| C-71 | QA 2026-09-27: en /sales/[id] el worker ve Imprimir pero no Anular venta ni Devolución parcial (UX; el control real es SEC-11/12); el admin sí | SalesTicketPage | component |
| U-216 | Regla del negocio (QA 2026-09-27): `LiquidacionCanalSchema` rechaza fecha_deposito anterior a periodo_desde (path fecha_deposito); mismo día o dentro del período válido | LiquidacionCanalSchema | unit |
| LQC-10 | QA 2026-09-27: fecha de depósito anterior a «Período desde» → mensaje en el campo y resumen, sin request | LiquidacionesCanal | component |
| I-734 | REGRESIÓN (QA 2026-09-27): GET /api/tienda/nombre → SOLO `{ name }` de la tienda de la sesión para cualquier usuario de la tienda; sin sesión 401, deshabilitado 403, error de BD 500 genérico (/api/settings sigue solo admin, SEC-07) | GET /api/tienda/nombre | integration |
| AL-07 | REGRESIÓN (QA 2026-09-27): el sidebar del worker muestra el nombre de la tienda pidiéndolo a /api/tienda/nombre, sin llamar a /api/settings | AppLayout | component |
| SEC-15 | QA 2026-09-27: GET /api/ventas/[id] — el worker recibe el vendedor solo con nombre (sin email); el admin, con nombre y email | GET /api/ventas/[id] | integration |
| C-72 | QA 2026-09-27: el recibo muestra "Atendido por: {nombre}" o "Vendedor" si no hay nombre ni email (nunca undefined) | SalesTicketPage | component |
| U-217 | REGRESIÓN (QA 2026-09-27): el cliente HTTP del POS (getProductos, getClienteByRUT, getMascotasByCliente, accionSaco) ante 429 lanza ApiError con Retry-After y "Demasiadas solicitudes. Reintenta en N s."; createVenta con 429 rechaza (la venta no se da por hecha) | pos/api | unit |
| U-218 | `useReintentoTrasLimite`: tras un 429 vuelve a pedir al vencer el Retry-After (o la espera por defecto); no para 5xx ni sin error; se cancela al desmontar | hooks | unit |
| GR-U-23 | REGRESIÓN (QA 2026-09-27): el POS con /api/productos en 429 muestra "Demasiadas solicitudes…" (no "Sin resultados"), se recupera solo al vencer el Retry-After, y el escaneo muestra el error sin agregar al carrito | SearchProductos | component |
| GR-U-24 | REGRESIÓN (QA 2026-09-27): en la tarjeta granel del POS el badge lleva solo "N sacos + X kg" y el residuo va en una línea aparte (break-words, title), y la tarjeta tiene min-w-0 (sin scroll horizontal en la grilla); sin residuo no hay línea extra. GR-U-22 actualizado al nuevo diseño | SearchProductos | component |
| U-219 | `textoResiduoSacos`: "+0,2 saco sin asignar" o vacío; `formatoSacos` conserva el texto combinado para Inventario | granel | unit |
| I-735 | REGRESIÓN (2026-10-11): el recibo pedía columnas inexistentes de `stores` (`telefono`, `whatsapp_phone`) y salía "Tienda" / "RUT: N/A"; ahora muestra nombre, RUT y dirección reales | GET /api/recibos/[ventaId] | integration |
| I-736 | (2026-10-11): PATCH /api/settings — RUT y dirección de la tienda se pueden omitir pero no vaciar (`""`, espacios, `null`) ni guardar un RUT inválido → 400 sin escribir; RUT válido se normaliza y la dirección se recorta | PATCH /api/settings | integration |
| I-738 | (2026-10-11): PATCH /api/settings acepta `null` en phone/email/ciudad/resend_from_email (tienda recién creada) y `""` en email/resend_from_email (se guarda `null`); un email mal formado sigue → 400 | PATCH /api/settings | integration |
| I-739 | (2026-10-12): webhook Clerk user.created/user.updated escribe el estado ACTUAL de Clerk (users.getUser), no el del evento: un user.created atrasado sin metadata no pisa store_id/rol; usuario borrado (404) → 200 sin recrear; Clerk caído o upsert fallido → 500 (Svix reintenta) | POST /api/webhooks/clerk | integration |
| I-737 | (2026-10-11): POST /api/onboarding/complete exige RUT válido y dirección → 400 sin crear tienda; inserta solo nombre, RUT normalizado y dirección (campos ajenos ignorados); sin sesión 401 | POST /api/onboarding/complete | integration |
| C-73 | (2026-10-11): /settings marca nombre, RUT y dirección como requeridos (UX), envía rut/address en el PATCH y muestra el error del servidor | SettingsPage | component |
| C-74 | (2026-10-11): /auth/onboarding pide nombre, RUT y dirección; RUT inválido no llama a la API; datos válidos → POST con los tres campos; error de API visible | OnboardingPage | component |
| MW-34 | (2026-10-11): `clerkProdFrontendApi` decodifica el Frontend API de una `pk_live_` (ej. clerk.mascotaspetshop.ammapet.cl); sin clave, `pk_test_`, base64 inválido, sin `$`, host sin punto o con espacios/`;` → null | middleware | unit |
| MW-35 | (2026-10-11): con `pk_live_` el host de Clerk va en script-src y connect-src; con `pk_test_` (demo) el CSP es idéntico al de antes; una clave manipulada no agrega directivas | buildCsp (middleware) | unit |
| MW-36 | (2026-11-27): la licencia de la tienda se guarda 2 min en memoria de la instancia (una consulta a stores por tienda cada 2 min, no una por request); tienda no encontrada o error no se guardan; se guarda la fila y el bloqueo se calcula con la fecha de cada request | licenciaDeTienda (middleware) | unit |
| SEC-16 | REGRESIÓN (auditoría 2026-10-13, hallazgo 3): PATCH /api/error-logs/[id]/resolve — storeAdmin filtra por su store_id; log de otra tienda → 404 sin datos; storeAdmin sin storeId → 403 sin BD; systemAdmin resuelve sin filtro de tienda | PATCH /api/error-logs/[id]/resolve | integration |
| SEC-17 | REGRESIÓN (auditoría 2026-10-13, hallazgo 4): GET /api/audit-logs, /api/audit-logs/summary, /api/error-logs y /api/user-sessions → 403 sin consultar para un storeAdmin sin storeId (antes omitían el filtro y devolvían todas las tiendas) | GET logs (4 rutas) | integration |
| SEC-18 | REGRESIÓN (auditoría 2026-10-13, hallazgo 2): storeWorker, usuario sin rol o storeAdmin de otra tienda → 403 sin tocar la BD en POST /api/contabilidad/asientos, DELETE /api/contabilidad/asientos/[id], PATCH /api/cuentas-pagar, POST /api/productos, POST/DELETE /api/proveedores, PATCH /api/proveedores/[id], POST/DELETE /api/proveedor-productos; storeAdmin de la tienda pasa el guard (`exigirStoreAdmin`) | 9 endpoints de admin | integration |
| SEC-19 | REGRESIÓN (checklist 2026-10-13): la respuesta de PATCH /api/settings enmascara whatsapp_access_token y whatsapp_webhook_verify_token (antes devolvía la fila completa con los tokens en claro) | PATCH /api/settings | integration |
| SEC-20 | REGRESIÓN (checklist 2026-10-13): `logAudit` redacta claves sensibles (token, secret, password, credencial, api_key; también anidadas) antes de insertar en audit_logs | logAudit / redactarSecretos | unit |
| SEC-21 | REGRESIÓN (checklist 2026-10-13): el HTML de los correos (recordatorio, boleta, orden de compra) escapa nombres, notas e ítems — un `<a href>` en un nombre no se renderiza como enlace | lib/email (`esc`) | unit |
| SEC-22 | Guarda: `.gitignore` excluye `.env*`; no hay `.env`, `.pem` ni `.key` versionados | repo | unit |
| SEC-23 | Guarda: ningún archivo versionado contiene un secreto con formato real (Clerk sk_, JWT, sb_secret_, llave privada, OpenRouter, whsec_, Resend, AWS) | repo | unit |
| SEC-24 | Guarda: las únicas `NEXT_PUBLIC_*` usadas en src/ son las públicas por diseño (allowlist) | src/ | unit |
| SEC-25 | Guarda: ningún Client Component lee `process.env` de servidor ni importa supabase/encryption/cron-auth/audit/admin-check/auth | src/ | unit |
| SEC-26 | Guarda: toda `route.ts` de /api usa un guard (getStoreId, auth(), resolveAdminContext, autorizarCanales, cronAutorizado, requireSystemAdmin, exigirStoreAdmin) salvo las públicas declaradas con su autenticación alternativa | src/app/api | unit |
| SEC-27 | Guarda: la lista `publicRoutes` del middleware coincide con la revisada (agregar una ruta pública exige editar el test) | middleware | unit |
| SEC-28 | Guarda: toda tabla creada en migrations/ habilita RLS | migrations/ | unit |
| SEC-29 | Guarda: EXECUTE dinámico solo con format()/USING; toda función SECURITY DEFINER termina con search_path fijo (migración 087 corrige 3) | migrations/ | unit |
| SEC-30 | Guarda: `.or()/.filter()/.textSearch()` de PostgREST solo interpolan variables saneadas con `.replace(/[()%,]/g, "")` | src/ | unit |
| SEC-31 | Guarda: sin dangerouslySetInnerHTML, innerHTML, eval ni new Function en src/ | src/ | unit |
| SEC-32 | Guarda: ninguna respuesta 500 de /api expone `error.message` | src/app/api | unit |
| SEC-33 | Guarda: todo endpoint con `formData()` limita tamaño y tipo de archivo | src/app/api | unit |
| SEC-34 | Guarda: headers globales con HSTS ≥ 1 año, nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy; el middleware agrega el CSP | next.config.ts / middleware | unit |
| SEC-35 | REGRESIÓN (decisión 2026-10-13): storeWorker, usuario sin rol o storeAdmin de otra tienda → 403 sin BD ni R2 en POST/DELETE /api/productos/imagenes, GET /api/contabilidad/asientos y GET de libro-diario, balance-prueba y estado-resultado (+ /excel y /pdf); storeAdmin de la tienda pasa; el storeWorker SÍ puede crear órdenes de compra (POST /api/ordenes-compra) | 12 handlers | integration |
| SEC-36 | REGRESIÓN: el recibo tiene el mismo alcance que GET /api/ventas/[id]: el worker solo obtiene ventas de hoy o propias (otra → 404 genérico sin datos del cliente), sin el email del vendedor; el admin, cualquiera de su tienda; deshabilitado → 403 | GET /api/recibos/[ventaId] | integration |
| I-POS-10 | El recomendador busca el cliente filtrando por la tienda de la sesión | POST /api/ai/pos/recomendar | integration |
| I-POS-11 | REGRESIÓN (IDOR): cliente de otra tienda → 404 sin leer sus mascotas ni llamar al LLM. I-POS-01…09 viven en el mismo archivo y no estaban registrados | POST /api/ai/pos/recomendar | integration |

## Pendientes del informe de seguridad, hallazgo 7 (2026-10-13)

| ID | Descripción | Módulo | Tipo |
|----|-------------|--------|------|
| I-LU-01 | Deshabilitar usuarios: todos OK → 200, ban en Clerk y `is_disabled=true` solo para ellos, auditoría success | POST /api/admin/license/users | integration |
| I-LU-02 | REGRESIÓN: Clerk falla con 1 de 3 → sigue con el resto, `clerk_users` refleja los exitosos, 500 con `actualizados`/`fallidos`, auditoría partial | POST /api/admin/license/users | integration |
| I-LU-03 | Clerk falla con todos → no toca la BD, auditoría failure | POST /api/admin/license/users | integration |
| I-LU-04 | Clerk OK pero falla el update de `clerk_users` → 500 que lo informa | POST /api/admin/license/users | integration |
| I-LU-05 | storeAdmin → 403 sin llamar a Clerk | POST /api/admin/license/users | integration |
| I-LU-06 | JWT systemAdmin desmentido por la BD → 403 sin llamar a Clerk | POST /api/admin/license/users | integration |
| I-LU-07 | Auto-deshabilitarse, lista vacía o acción inválida → 400 sin llamar a Clerk | POST /api/admin/license/users | integration |
| C-75 | Confirmar deshabilitar → POST con `userIds` y `action` | LicenciaCard | component |
| C-76 | REGRESIÓN: el error del endpoint (ban parcial) se muestra con `role="alert"` en vez de tratarse como éxito | LicenciaCard | component |
| I-740 | REGRESIÓN: el tipo y la extensión de la subida a Instagram salen de los bytes (JPEG/PNG/GIF/WebP), no del `file.type` ni del nombre que manda el cliente; un HTML declarado `image/png` → 400 | POST /api/canales/instagram/upload | integration |
| U-220 | REGRESIÓN: el rate limit usa el conteo de la BD (`rate_limit_hit`) con clave `<limitador>:<clave>` y responde 429 con Retry-After de la ventana compartida | middleware/rateLimit | unit |
| U-221 | El conteo de la BD manda aunque la instancia no haya visto requests (cupo gastado en otra instancia) | middleware/rateLimit | unit |
| U-222 | Si la RPC falla o lanza, el limitador cae al contador en memoria y sigue limitando | middleware/rateLimit | unit |
| I-741 | REGRESIÓN: `borrador: true` crea el post de Instagram en `draft` sin `published_at` (antes "Guardar como Borrador" lo dejaba publicado) | POST /api/canales/instagram/posts | integration |

## Cobertura: flujos de UI sin tests (2026-10-13, umbral de funciones 70%)

| ID | Descripción | Módulo | Tipo |
|----|-------------|--------|------|
| SPF-01 | Crear proveedor exige nombre; POST /api/proveedores con el formulario | SupplierHubPage | component |
| SPF-02 | Error del POST de proveedor se muestra en el formulario | SupplierHubPage | component |
| SPF-03 | Editar proveedor: PATCH con datos cargados, error visible, cancelar | SupplierHubPage | component |
| SPF-04 | Eliminar proveedor: DELETE y vuelve a "Selecciona un proveedor" | SupplierHubPage | component |
| SPF-05 | Buscar proveedor consulta /api/proveedores?search= | SupplierHubPage | component |
| SPF-06 | Asociar producto (POST /api/proveedor-productos) y quitarlo (DELETE) | SupplierHubPage | component |
| SPF-07 | Badge de cumplimiento on-time y stats del sidebar | SupplierHubPage | component |
| SPF-08 | OC pendiente: Enviar/Cancelar hacen PATCH con el estado; Editar items abre y refresca | SupplierHubPage | component |
| SPF-09 | OC enviada: cancelar pide confirmación y notifica al proveedor | SupplierHubPage | component |
| SPF-10 | Recibir OC valida precio y vencimiento; PATCH action=recibir con ítems | SupplierHubPage | component |
| SPF-11 | + Nueva OC abre el diálogo y al crear refresca las órdenes | SupplierHubPage | component |
| SPF-12 | Cuentas por pagar: filtros, filtros guardados, exportar y pago múltiple con error parcial | SupplierHubPage | component |
| SPF-13 | Pago individual con error visible; Escape cierra el modal | SupplierHubPage | component |
| SPF-14 | Recibir OC: "Dividir en lotes" valida cantidad/fecha y suma de cada lote; PATCH envía `lotes[]` en vez de `fecha_vencimiento` | SupplierHubPage | component |
| SPF-15 | Quitar lotes hasta uno vuelve a la fecha única conservando su valor; el error del servidor al recibir se muestra en pantalla | SupplierHubPage | component |
| C-77 | Filtros de Actividad entran en la query y vuelven a página 1; systemAdmin ve Store ID | AuditoriaCard | component |
| C-78 | Filtros de Errores y de Sesiones entran en sus queries | AuditoriaCard | component |
| C-79 | Detalle de error (mensaje, stack, context); Cerrar y Escape | AuditoriaCard | component |
| C-80 | Falla de la API de errores o sesiones deja la grilla vacía sin romper | AuditoriaCard | component |
| C-81 | REGRESIÓN: el detalle de un log de auditoría `failure` muestra `error_message` (antes quedaba guardado pero invisible); un `success` no lo muestra | AuditoriaCard | component |
| C-82 | REGRESIÓN: Exportar CSV pagina de a 100 (`limit` nunca > 100, tope de la API) en vez de pedir `limit=500` y recibir 400 | AuditoriaCard | component |
| C-83 | Si la API rechaza el export, el mensaje de error se muestra en pantalla (antes se perdía en silencio) | AuditoriaCard | component |
| C-84 | Ticket de venta muestra `RUT: <rut de la tienda>` entre el nombre y "Comprobante de venta"; sin RUT (null/vacío) no muestra la línea (C-84b) | SalesTicketPage | component |
| C-85 | Ticket de venta fija `@page { margin: 0 }`: el navegador no imprime su encabezado (fecha + título "PetShop POS") | SalesTicketPage | component |
| C-86 | Impresión del ticket en térmica: `zoom` (< 0.75) reduce letra y espacios, fuente sans-serif (Arial), texto en negro (los grises no se ven en papel térmico) y padding lateral para que los montos no se corten | SalesTicketPage | component |
| C-87 | Imprimir no fija `size` en `@page` (solo `margin: 0`): con tamaño propio Chrome centraba el ticket en el papel 58×210 de la XP-58 (blanco arriba/abajo) o lo giraba si quedaba apaisado (2026-10-19). Reemplaza la medición del alto | SalesTicketPage | component |
| C-88 | Letra impresa del ticket = tamaño en pantalla × zoom − 2 px en cada clase (text-lg/base/sm/xs) (en el test de C-86) | SalesTicketPage | component |
| C-89 | Retirado 2026-10-19: el alto mínimo de página quedó sin objeto al eliminar `size` (ver C-87) | SalesTicketPage | component |
| C-90 | "Enviar alertas pendientes" hace POST /api/email/send-alerts y muestra enviadas/omitidas; un 403 o 500 se muestra en pantalla | SettingsPage | component |
| C-91 | Auditoría: filtros `VIEW` y entidad `acceso` entran en la query; filas VIEW y LOGIN_FAILED se muestran con su badge | AuditoriaCard | component |
| C-92 | Crear usuario: el botón ojo alterna la contraseña oculta/visible (aria-label y aria-pressed), no envía el formulario, la contraseña viaja igual y vuelve a quedar oculta al crear | UsuariosCard | component |
| C-93 | Cambiar contraseña: solo el systemAdmin ve 🔑 (UX; el control real es I-769); POST con la nueva, aviso de éxito y campo limpio; el rechazo del servidor se muestra; Cerrar no llama a la API | UsuariosCard | component |
| C-94 | Eliminar usuario pide confirmación (bloquea su acceso); sin confirmar no llama a la API; confirmado → DELETE; el error del servidor se muestra | UsuariosCard | component |
| RC-14 | El storeWorker no ve los botones de export CSV; storeAdmin y systemAdmin sí (conveniencia de UX; el control real es I-746). RC-01…RC-13 viven en el mismo archivo y no estaban registrados | ReportesTab | component |
| RC-15 | "Ventas CSV" llama a /api/reports/export?tipo=ventas y descarga el archivo | ReportesTab | component |
| RC-16 | Export rechazado (403) muestra el error en pantalla y no descarga nada (antes bajaba el error como si fuera el CSV) | ReportesTab | component |
| RC-17…20 | Reportes: tooltip "N ventas" al pasar el mouse por las barras de Top 10 productos y Métodos de pago (singular con 1); con un filtro nuevo muestra el número vigente y se cierra si la barra desaparece; sin conteo en la respuesta no aparece | ReportesTab | component |
| CD-11 | Editar cliente: RUT inválido no llama, autoformato, error visible, PATCH | ClienteDetalle | component |
| CD-12 | Editar mascota: nombre duplicado rechazado sin llamar; PATCH con números | ClienteDetalle | component |
| CD-13 | REGRESIÓN: error del PATCH de mascota se muestra una sola vez (antes en cada fila) | ClienteDetalle | component |
| CD-14 | Error al eliminar mascota visible; Cancelar descarta la confirmación | ClienteDetalle | component |
| CD-15 | Fidelización: descuento actual y monto al próximo nivel | ClienteDetalle | component |
| CD-16 | Alta de mascota: nombres existentes, la nueva aparece, cerrar refresca | ClienteDetalle | component |
| IAC-01 | Muestra el modelo de IA por tienda (openrouter/free por defecto) | IAConfigSection | component |
| IAC-02 | Modelo vacío → error sin llamar a la API | IAConfigSection | component |
| IAC-03 | Guardar hace PATCH /api/admin/ai-config con store_id y modelo recortado | IAConfigSection | component |
| IAC-04 | Errores de la API (con/sin mensaje, red) se muestran | IAConfigSection | component |
| EXC-01 | Lista cierres y horarios especiales; vacío; Cerrar | ExcepcionesEditor | component |
| EXC-02 | Agregar día cerrado: POST con fecha y cerrado | ExcepcionesEditor | component |
| EXC-03 | Horario especial manda horas; inicio ≥ fin deshabilita; error visible | ExcepcionesEditor | component |
| EXC-04 | Eliminar hace DELETE; error con o sin cuerpo visible | ExcepcionesEditor | component |
| IGP-01 | Dashboard Instagram sin configurar lleva a /canales/instagram | Instagram posts | component |
| IGP-02 | Dashboard cuenta programadas/publicadas y navega | Instagram posts | component |
| IGP-03 | Falla de carga no deja la página en "Cargando" | Instagram posts | component |
| IGP-04 | REGRESIÓN: Editar de programadas va a /canales/instagram/posts/editor (antes ruta inexistente); cancelar con confirmación hace DELETE | Instagram posts | component |
| IGP-05 | REGRESIÓN: "Crear una →" de programadas va al editor real | Instagram posts | component |
| IGP-06 | Historial: tiempo relativo, abrir en Instagram, "Crear una →" al editor real | Instagram posts | component |
| IGP-07 | Editor: sube imagen, etiqueta, programa y POST con todo | Instagram editor | component |
| IGP-08 | REGRESIÓN: editar carga el post aunque no sea borrador; PATCH sin `borrador` | Instagram editor | component |
| IGP-09 | REGRESIÓN: "Guardar como Borrador" manda `borrador: true`; errores visibles | Instagram editor | component |
| I-REC-13 | REGRESIÓN: el HTML del recibo escapa nombres de cliente, producto, tienda, vendedor y método de pago (antes se interpolaban crudos) | GET /api/recibos/[ventaId] | integration |
| U-236 | Pago mixto: acepta 1, 2 y 3 medios con suma exacta | validarPagos (src/lib/ventas/pagos.ts) | unit |
| U-237 | Pago mixto: suma menor o mayor al total se rechaza (sin tolerancia ni vuelto) | validarPagos | unit |
| U-238 | Pago mixto: negativos, decimales y $0 junto a otros pagos se rechazan; $0 solo como pago único de una venta de $0 | validarPagos | unit |
| U-239 | Pago mixto: débito/crédito/transferencia exigen número de transacción por fila | validarPagos | unit |
| U-240 | Pago mixto: NC exige notaCreditoId; notaCreditoId solo en NC; máx. 1 NC y 1 saldo; nunca NC + saldo (D8) | validarPagos | unit |
| U-241 | Pago mixto: saldo a favor exige cliente; más de 5 medios o lista vacía se rechazan | validarPagos | unit |
| U-242 | Pago mixto: métodos plataforma, mixto y saldo_favor no se aceptan como pago | validarPagos | unit |
| U-243 | normalizarPagos: formato legado (un método, NC parcial, NC total) → pagos[] | normalizarPagos | unit |
| U-244 | normalizarPagos usa pagos[] tal cual; pagosParaRpc pasa a snake_case sin TRX vacío | normalizarPagos / pagosParaRpc | unit |
| U-245 | calcularMontoBoleta (Res. Ex. SII 176/2020): tarjeta no se boletea; efectivo, transferencia, NC y saldo sí | calcularMontoBoleta | unit |
| U-246 | desgloseBoleta agrupa por método y omite tarjetas | desgloseBoleta | unit |
| U-247 | VentaCreateSchema acepta pagos[] sin metodoPago y el formato legado | VentaCreateSchema | unit |
| U-248 | VentaCreateSchema rechaza pagos[] junto con metodoPago, pagoNc o numeroTransaccion | VentaCreateSchema | unit |
| U-249 | VentaCreateSchema: sin pagos ni metodoPago → error; legado endurecido (mixto, saldo_favor, plataforma, NC sin pagoNc) | VentaCreateSchema | unit |
| U-250 | VentaCreateSchema aplica reglas de forma de pagos[] y rechaza pagos[] en canales externos | VentaCreateSchema | unit |
| U-251 | CitaAccionSchema completar: pagos[], legado o nada (cita sin precio); nunca ambos | CitaAccionSchema | unit |
| U-252 | lineasVentaPagos: efectivo + débito → Caja y Banco por su monto; balanceado | generador-asientos | unit |
| U-253 | lineasVentaPagos: NC + efectivo + crédito → una línea por pago; saldo a favor → Saldos a Favor | generador-asientos | unit |
| U-254 | lineasAnulacionVentaPagos es el inverso exacto de lineasVentaPagos, línea a línea | generador-asientos | unit |
| U-255 | lineasVentaPagos de una cita acredita VENTAS_SERVICIOS | generador-asientos | unit |
| U-256 | PROPIEDAD (fast-check): cualquier partición en 1..5 pagos → Σ debe = Σ haber = total, también en el reverso | generador-asientos | unit |
| I-787 | POST /api/ventas pago mixto: efectivo + débito → p_pagos exactos y asiento con Caja y Banco por su monto | POST /api/ventas | integration |
| I-788 | POST /api/ventas pago mixto: sin sesión → 401 sin RPC | POST /api/ventas | integration |
| I-789 | POST /api/ventas pago mixto: la suma se valida contra el total del servidor; distinta → 400 sin RPC | POST /api/ventas | integration |
| I-790 | POST /api/ventas pago mixto: store_id malicioso en el body se ignora | POST /api/ventas | integration |
| I-791 | POST /api/ventas pago mixto: NC de otra tienda (IDOR) → 404, búsqueda filtrada por tienda, sin RPC | POST /api/ventas | integration |
| I-792 | POST /api/ventas: NC con reembolso directo → 409 sin RPC (D7) | POST /api/ventas | integration |
| I-793 | POST /api/ventas: saldo a favor sin cliente → 400; con cliente → viaja en p_pagos | POST /api/ventas | integration |
| I-794 | POST /api/ventas: errores PV001…PV007 de la RPC se mapean a HTTP (saldo insuficiente no es stock) | POST /api/ventas | integration |
| I-795 | POST /api/ventas: pagos[] + metodoPago, más de 5 medios o NC + saldo → 400 sin RPC | POST /api/ventas | integration |
| I-796 | POST /api/ventas: pagos[] en canal externo → 400 | POST /api/ventas | integration |
| I-797 | POST /api/ventas: legado endurecido (mixto, saldo_favor, plataforma, NC sin pagoNc) → 400 | POST /api/ventas | integration |
| I-798 | POST /api/ventas: el correo lleva el desglose real de pagos (NC con su número) | POST /api/ventas | integration |
| I-799 | POST /api/ventas pago mixto: reintento idempotente no repite asiento ni correo | POST /api/ventas | integration |
| I-800 | REGRESIÓN: anular venta mixta efectivo + débito revierte ambos pagos (antes solo el primero, .find) | anular-venta | integration |
| I-801 | Anulación: pagos que no suman el total o canal externo → reverso de un solo método | anular-venta | integration |
| I-802 | GET /api/notas-credito?numero_nc: NC con reembolso directo → 409 (D7) | GET /api/notas-credito | integration |
| I-803 | GET /api/notas-credito?numero_nc: monto_disponible = mín(NC, saldo del cliente de origen); sin saldo → 409 (D8) | GET /api/notas-credito | integration |
| I-804 | GET /api/notas-credito?numero_nc: no expone store_id ni venta_id | GET /api/notas-credito | integration |
| I-805 | Backfill contable: venta mixta → una línea de cobro por pago; pagos que no cuadran → un cobro por el total | POST /api/contabilidad/backfill | integration |
| I-CITA-78 | Cita con pagos[] efectivo + saldo a favor → p_pagos y asiento con una línea por pago | PATCH /api/citas/[id] | integration |
| I-CITA-79 | Cita: pagos[] que no suman el precio → 400 sin RPC | PATCH /api/citas/[id] | integration |
| I-CITA-80 | Cita: saldo a favor sin cliente → 400; pagos[] + metodoPago → 400 | PATCH /api/citas/[id] | integration |
| I-CITA-81 | Cita: NC con reembolso directo → 409 sin RPC (D7) | PATCH /api/citas/[id] | integration |
| I-CITA-82 | Cita: saldo insuficiente de la RPC (PV006) → 409 | PATCH /api/citas/[id] | integration |
| PMX-SQL-01…15 | RPC real (Postgres local, `bash tests/sql/run.sh`): pagos mixtos, suma exacta, forma, NC (reembolso directo, vencida, usada, otra tienda, saldo gastado), saldo a favor (descuento, insuficiente, sin cliente, otra tienda), anulación reacredita, parámetros legados, idempotencia, venta $0, citas | migración 093 | sql |
| S-07/S-26/S-43/S-44 | (actualizados por pago mixto F7) el store no contiene estado de cobro; un blob antiguo con NC a medio cobrar no se vuelve a persistir | usePOSStore | unit |
| MP-13…MP-15 | (actualizados F7) N° de transacción por fila: débito lo pide, efectivo no, crédito sin TRX bloquea Cobrar | ModalPago | component |
| MP-17…MP-19 | (actualizados F7) apertura neutra: blob viejo con NC heredada se ignora; un pago en efectivo por el total; reabrir tras cobro mixto vuelve a un pago | ModalPago | component |
| MP-26 | Pago mixto: Cobrar envía los pagos elegidos (efectivo + débito con TRX) | ModalPago | component |
| MP-27 | Pago mixto: con resto ≠ 0 Cobrar se deshabilita e informa Falta/Sobra | ModalPago | component |
| MP-28 | Aviso de boleta (Res. 176): efectivo + débito → boletear solo el efectivo; 100 % tarjeta → voucher cubre | ModalPago | component |
| MP-29 | Si cambia el total (descuento), un pago único por el total lo sigue | ModalPago | component |
| MP-30 | Aviso 135 UF solo sobre el umbral configurado; no bloquea | ModalPago | component |
| MP-31 | Saldo a favor no elegible sin cliente (UX; control real I-793) | ModalPago | component |
| SEL-01 | SelectorPagos: validar NC (URL codificada) aplica mín(disponible, lo que falta) | SelectorPagos | component |
| SEL-02 | SelectorPagos: NC mayor a lo que falta se aplica solo por lo que falta | SelectorPagos | component |
| SEL-03 | SelectorPagos: error de la API de NC (reembolso directo) se muestra y la fila queda sin NC | SelectorPagos | component |
| SEL-04 | errorFilas: monto de NC mayor a su disponible se rechaza aunque la suma cuadre | SelectorPagos | component |
| SEL-05 | SelectorPagos: saldo a favor muestra el disponible y rechaza montos mayores | SelectorPagos | component |
| SEL-06 | SelectorPagos: error al consultar el saldo se muestra | SelectorPagos | component |
| SEL-07 | SelectorPagos: con NC, otra fila no puede elegir saldo a favor ni otra NC (D8) | SelectorPagos | component |
| SEL-08 | SelectorPagos: máximo 5 medios | SelectorPagos | component |
| SEL-09 | SelectorPagos: quitar fila recalcula el resto; una sola fila no se puede quitar | SelectorPagos | component |
| SEL-10 | SelectorPagos: cambiar de débito a efectivo descarta el TRX | SelectorPagos | component |
| PP-18 | POS: tras cobrar queda visible "Emitir boleta SII por $X" hasta cerrarlo o abrir otro cobro | POSPage | component |
| COB-01…COB-08 | (reescritos F8) cobro de cita con SelectorPagos: desglose, efectivo, TRX, NC total/parcial/inexistente, error del PATCH | ModalCobroCita | component |
| COB-09 | Cobro de cita efectivo + saldo a favor del cliente de la cita → PATCH con ambos pagos | ModalCobroCita | component |
| COB-10 | Cobro de cita: aviso de boleta (crédito + efectivo → boletear el efectivo) | ModalCobroCita | component |
| C-95 | Detalle de venta: pago mixto → "Emitir boleta SII por $X" con desglose, sin débito | SalesTicketPage | component |
| C-96 | Detalle de venta: 100 % tarjeta → "El voucher Transbank cubre el total" | SalesTicketPage | component |
| C-97 | Detalle de venta: NC y saldo a favor entran en el monto a boletear | SalesTicketPage | component |
| C-98 | Detalle de venta: sin aviso para canales externos ni ventas anuladas | SalesTicketPage | component |
| C-99 | Detalle de venta: sin canal se trata como POS; sin pagos no hay aviso | SalesTicketPage | component |
| C-100 | Ticket: leyenda "No válido como documento tributario" impresa; aviso fuera de lo impreso; sin "boleta" | SalesTicketPage | component |
| C-101 | Ticket: métodos con etiqueta legible (Mixto, Saldo a favor, Débito) | SalesTicketPage | component |
| C-115 | Settings: umbral 135 UF se muestra, se edita en pesos y vaciarlo envía null | SettingsPage | component |
| U-260 | PDF: título "COMPROBANTE DE VENTA" con leyenda, sin "boleta" (D12) | pdf-generator | unit |
| U-261 | PDF: formas de pago con etiquetaMetodo | pdf-generator | unit |
| U-262 | Correo: "Comprobante de venta" + leyenda, sin "boleta" | email | unit |
| U-263 | Correo: métodos con etiquetaMetodo y TRX escapado | email | unit |
| U-264 | Correo: asunto "Comprobante de venta…" y adjunto comprobante-*.pdf | email | unit |
| I-806 | Recibo HTML: título de comprobante y leyenda, sin "boleta" | GET /api/recibos/[ventaId] | integration |
| I-807 | Recibo HTML: métodos legibles (Débito #TRX, Nota de crédito, Saldo a favor) | GET /api/recibos/[ventaId] | integration |
| I-808 | GET /api/ventas/[id] devuelve canal, filtrando por store_id | GET /api/ventas/[id] | integration |
| I-830 | GET /api/tienda/nombre: expone solo nombre, RUT y umbral 135 UF (null si no está configurado) | GET /api/tienda/nombre | integration |
| I-831 | PATCH /api/settings: el admin guarda/limpia el umbral 135 UF; un PATCH que no lo menciona no lo toca | PATCH /api/settings | integration |
| I-832 | PATCH /api/settings: umbral 0, negativo, decimal o texto → 400 sin escribir | PATCH /api/settings | integration |
| U-270 | cargarPagosPorVenta hace UNA query a pagos filtrada por store_id y agrupa por venta | reportes/dashboard (pago mixto) | unit |
| U-271 | sin ventas no consulta la BD | reportes/dashboard (pago mixto) | unit |
| U-272 | solo la venta mixta se reparte; las demás siguen por metodo_pago | reportes/dashboard (pago mixto) | unit |
| U-273 | montoBoleta — tarjeta 100 % = 0; efectivo + débito = solo efectivo | reportes/dashboard (pago mixto) | unit |
| U-274 | venta POS antigua sin filas en pagos usa su metodo_pago por el total; canal externo no boletea | reportes/dashboard (pago mixto) | unit |
| U-275 | ventasConPagos pide pagos de las mixtas y de las POS, no de las de canal no mixtas | reportes/dashboard (pago mixto) | unit |
| I-816 | la venta mixta se reparte entre sus métodos y 'mixto' no aparece | reportes/dashboard (pago mixto) | integration |
| I-817 | montoBoleta = efectivo de la mixta + venta antigua sin pagos; tarjeta y canal no suman | reportes/dashboard (pago mixto) | integration |
| I-818 | la query a pagos es una sola y filtra por el store_id de la sesión | reportes/dashboard (pago mixto) | integration |
| I-819 | sin sesión → 401 sin consultar pagos | reportes/dashboard (pago mixto) | integration |
| I-820 | período sin ventas → montoBoleta 0 y sin query a pagos | reportes/dashboard (pago mixto) | integration |
| I-821 | topMetodo cuenta la mixta en cada método real, nunca 'mixto'; el Dashboard ya no calcula la boleta | reportes/dashboard (pago mixto) | integration |
| I-822 | la query a pagos filtra por store_id de la sesión y solo pide las ventas mixtas | reportes/dashboard (pago mixto) | integration |
| I-823 | storeWorker → la boleta se calcula sobre ventas filtradas por worker_clerk_id | reportes/dashboard (pago mixto) | integration |
| I-824 | sin sesión → 401 | reportes/dashboard (pago mixto) | integration |
| I-825 | CSV con 'Detalle pagos' (escapado) y 'Monto a boletear'; venta antigua usa metodo_pago | reportes/dashboard (pago mixto) | integration |
| I-826 | detalle con coma o comilla se escapa con esc() | reportes/dashboard (pago mixto) | integration |
| I-827 | una sola query a pagos, con store_id de la sesión; storeWorker → 403 sin consultar | reportes/dashboard (pago mixto) | integration |
| C-105 | muestra el total y el desglose por método con etiquetas legibles | reportes/dashboard (pago mixto) | component |
| C-106 | estado vacío (solo tarjeta o sin ventas) → $0 y 'Sin montos a boletear' | reportes/dashboard (pago mixto) | component |
| C-107 | sin el campo en la respuesta no se renderiza (no inventa un $0) | reportes/dashboard (pago mixto) | component |
| C-108 | muestra el total a boletear que devuelve /api/reports | reportes/dashboard (pago mixto) | component |
| C-109 | período sin montos a boletear → estado vacío | reportes/dashboard (pago mixto) | component |
| C-110 | el Dashboard no muestra el total a boletear (solo Reportes) | reportes/dashboard (pago mixto) | component |
| U-257 | REVISIÓN (M1): NC o saldo a favor por $0 se rechazan aunque la venta sea de $0 | validarPagos | unit |
| I-833 | REVISIÓN (M2): suma distinta del total del servidor → 400 con el total real y cómo seguir | POST /api/ventas | integration |
| I-834 | REVISIÓN (B5): la respuesta trae los pagos de la venta (los reales de la BD en un reintento idempotente) | POST /api/ventas | integration |
| PP-19 | REVISIÓN (B5): el aviso de boleta usa los pagos que devuelve el servidor | POSPage | component |
| PMX-SQL-16 | REVISIÓN (C1, CRÍTICO): orden de canal externo con los parámetros exactos de procesar-orden.ts crea la venta con pago 'plataforma'; 'plataforma' sigue prohibido en el POS | migración 093 | sql |
| PMX-SQL-17 | REVISIÓN (M1): NC o saldo a favor por $0 → PV001, la NC queda activa | migración 093 | sql |
| U-236 | (actualizado) acepta 1–3 medios con suma exacta; con NC exige cliente (solo el dueño la usa) | validarPagos | unit |
| I-835 | GET /api/notas-credito?numero_nc: sin cliente en la venta → 400; NC de otro cliente → 409; NC sin dueño → 409 | GET /api/notas-credito | integration |
| I-836 | POST /api/notas-credito: clienteId viaja como p_cliente_id (null si no viene); PV009 → 400; clienteId inválido → 400 | POST /api/notas-credito | integration |
| I-837 | POST /api/ventas: NC sin cliente en la venta → 400; de otro cliente → 409; sin dueño → 409; sin llegar a la RPC | POST /api/ventas | integration |
| I-CITA-83 | Cita: la NC de otro cliente no paga la cita → 409 sin RPC | PATCH /api/citas/[id] | integration |
| SEL-11 | SelectorPagos: sin cliente en la venta, "Nota de crédito" no se puede elegir (UX) | SelectorPagos | component |
| DV-23 | Devolución de venta con cliente: no pide cliente ni envía clienteId | DevolucionModal | component |
| DV-24 | Devolución de venta sin cliente: Confirmar bloqueado hasta buscar el cliente por RUT; el POST lleva su id | DevolucionModal | component |
| DV-25 | Devolución: RUT sin cliente registrado → mensaje y sigue bloqueado | DevolucionModal | component |
| DV-26 | Devolución: RUT sin puntos se autoformatea y la búsqueda usa /api/clientes?rut=<formateado> | DevolucionModal | component |
| DV-27 | Devolución: registrar cliente en línea (POST /api/clientes) lo deja como dueño de la NC | DevolucionModal | component |
| DV-28 | Devolución: error del alta de cliente visible y sin dueño fijado | DevolucionModal | component |
| DV-29 | Devolución: cancelar el alta vuelve al buscador | DevolucionModal | component |
| PMX-SQL-18…22 | Dueño de la NC: otro cliente o venta sin cliente → PV008; NC sin dueño → PV008; crear NC exige cliente (PV009) y suma el saldo al dueño; anular devuelve el crédito al dueño (venta que la usó y venta de origen) | migración 093 | sql |
| I-838 | POST /api/ventas: las notas internas se guardan recortadas, filtrando por venta y tienda; vacías o en blanco no escriben (antes se perdían: la columna no existía) | POST /api/ventas | integration |
| I-839 | POST /api/ventas: si guardar las notas falla, la venta responde 200 y el error queda en el log (antes se ignoraba) | POST /api/ventas | integration |
| I-840 | GET /api/ventas/[id] devuelve las notas internas (columna pedida explícitamente), filtrando por tienda | GET /api/ventas/[id] | integration |
| C-116 | Detalle de venta: notas internas visibles fuera del ticket impreso; sin notas no hay bloque | SalesTicketPage | component |
| C-117 | REGRESIÓN (mascotaspetshop, 2026-11-13): el alta de un systemAdmin envía el storeId de la página (antes undefined, y la cuenta no aparecía en el listado) | UsuariosCard | component |
| C-118 | REGRESIÓN (mascotaspetshop, 2026-11-25): la búsqueda del POS espera a que el texto deje de cambiar (una request con el texto final, no una por carácter); el escaneo busca el código de inmediato y una sola vez | SearchProductos | component |
| C-119 | REGRESIÓN (mascotaspetshop, 2026-11-25): invalidar ["productos"] solo vuelve a pedir la búsqueda en pantalla (antes, con refetchType "all", todas las guardadas: ~100 requests por venta); una búsqueda anterior se refresca con el stock nuevo al volver a ella | SearchProductos | component |
| C-120 | REGRESIÓN (mascotaspetshop, 2026-11-25): el buscador de inventario pide /api/inventario una vez con el texto final, no una por letra | InventoryPage | component |
| C-121 | Buscador del POS: un producto agotado aparece con precio, en gris y marcado "Sin stock", sin poder agregarlo (click, escaneo ni granel); escanearlo avisa "sin stock" con el precio | SearchProductos | component |
| C-122 | Inventario: un producto con stock 0 muestra "Sin stock" en Estado (antes "Bajo stock"), con prioridad sobre "Vencido" | InventoryPage | component |
| C-123 | REGRESIÓN (mascotaspetshop, registro 2026-11-26): la espera de los buscadores (POS e inventario) es 500 ms; letras separadas por 300 ms buscan una sola vez con el texto final (con 250 ms buscaba casi cada letra) | SearchProductos | component |
| U-276 | El primer 429 de cada ventana queda en error_logs (usuario o IP, ruta, conteo, límite); los siguientes no; un insert fallido no cambia el 429 | rateLimit | unit |
| U-277 | urlMiniatura arma la URL de Cloudflare Image Transformations (width, format=auto); URL inválida, http o ya transformada queda igual | src/lib/imagenes.ts | unit |
| NOT-SQL-01…02 | Migración 094: ventas.notas varchar(255) nullable; el UPDATE de la ruta la guarda | migración 094 | sql |
| U-258 | Pago mixto: un medio de pago no se repite (dos en efectivo o dos con débito se rechazan) | validarPagos | unit |
| SEL-12 | SelectorPagos: un medio elegido en una fila queda deshabilitado en las demás, en ambos sentidos | SelectorPagos | component |
| SEL-13 | SelectorPagos: "Agregar" propone el primer medio libre; sin medios libres no aparece | SelectorPagos | component |
| I-841 | POST /api/ventas: dos pagos con el mismo medio → 400 sin RPC | POST /api/ventas | integration |
| VENC-SQL-01…02 | Migración 095: stores.vender_vencidos NOT NULL default false; una sola firma de deducir_stock_fifo | migración 095 | sql |
| VENC-SQL-03 | REGRESIÓN (mascotaspetshop, BOKATO 2026-11-23): stock 1 en lote vencido con la opción desactivada → no vende; mensaje con producto, vigentes y vencidos; sin escritura (aunque otra tienda la tenga activa) | migración 095 | sql |
| VENC-SQL-04…05 | Descuento manual (4 argumentos) y canales externos nunca usan lotes vencidos, aunque la opción esté activa | migración 095 | sql |
| VENC-SQL-06…09 | Opción activa + POS: vende del lote vencido (trazado en venta_item_lotes), consume primero los vigentes, error con disponible total si no alcanza; al desactivarla vuelve a bloquear | migración 095 | sql |
| VENC-I-01 | GET /api/tienda/nombre expone vender_vencidos (solo true es true) | GET /api/tienda/nombre | integration |
| VENC-I-02…04 | GET /api/productos: stock_vencido por producto (tienda de la sesión, lotes activos, fecha de Chile); error de lotes → 500; sin productos no consulta lotes | GET /api/productos | integration |
| VENC-I-05…07 | REGRESIÓN BOKATO: POST /api/ventas devuelve el mensaje de stock de la BD (antes genérico); en el POS con lotes vencidos agrega cómo resolverlo; en canal externo no sugiere Configuración | POST /api/ventas | integration |
| VENC-I-08…11 | PATCH /api/settings vender_vencidos: el admin la activa/desactiva en su tienda (store_id del body ignorado) con auditoría; worker 403 y sin sesión 401; no booleano → 400; GET la incluye | /api/settings | integration |
| VENC-C-01…02 | POS, opción desactivada: tarjeta "N en lote vencido · no se puede vender" bloqueada; con pistola, mensaje claro | SearchProductos | component |
| VENC-C-03…04 | POS: opción activa → aviso "se venderá de un lote vencido"; desactivada con vigentes → límite = vigentes | SearchProductos | component |
| VENC-C-05…07 | POS: última unidad (stock 1, mínimo 1) se vende con aviso "Última unidad"; "Stock bajo" al quedar en el mínimo; sin avisos con stock holgado | SearchProductos | component |
| VENC-C-08…10 | /settings: interruptor "Vender productos vencidos" refleja el valor, envía PATCH con true/false; un 403 se muestra | SettingsPage | component |
| VENC-C-11…12 | REGRESIÓN: editar un producto con lotes reemplaza "Fecha vencimiento" por el aviso y abre Lotes; sin lotes, el campo sigue | InventoryPage | component |
| VSA-SQL-01…03 | Migración 096: sin índice único; abrir otro saco con gramos exige permitir_otro; confirmado, quedan 2 abiertos con nombre, descuenta 1 cerrado y el stock total no cambia; fraccion_saco_abierto suma todos | migración 096 | sql |
| VSA-SQL-04…06 | Venta a granel con 2 sacos: sin saco → "Varios sacos abiertos"; con saco descuenta solo ese (trazado en venta_item_sacos); saco inexistente, de otro producto o de otra tienda → "Saco no disponible", sin cambios | migración 096 | sql |
| VSA-SQL-07…09 | Conteo y merma con 2 sacos exigen el saco y tocan solo ese; deshacer sin saco deshace la apertura más reciente | migración 096 | sql |
| VSA-SQL-10…13 | Saco elegido insuficiente: sin confirmar se rechaza sin escritura, confirmado se agota y sigue en un saco nuevo; devolución al más antiguo; con un solo saco todo igual que antes; producto con lotes cuadra | migración 096 | sql |
| VSA-I-01…04 | POST /api/productos/[id]/saco: permitir_otro y saco_id viajan a la RPC (solo si vienen); tenant de la sesión; no UUID/no booleano → 400; deshacer sigue solo admin; errores de varios sacos → 409 | POST /api/productos/[id]/saco | integration |
| VSA-I-05…07 | POST /api/ventas: saco_id viaja en la línea granel; no UUID → 400 sin RPC; "Varios sacos abiertos"/"Saco no disponible" → 409 ELEGIR_SACO | POST /api/ventas | integration |
| VSA-I-08…09 | REGRESIÓN: GET /api/productos y GET /api/inventario con 2 sacos devuelven la suma y la lista ordenada (antes el Map se quedaba con uno), filtrando por tienda | GET /api/productos, GET /api/inventario | integration |
| VSA-I-10 | Conteo físico: saco_id viaja como p_saco_id solo si viene; no UUID → 400 | POST /api/inventario/[id]/conteo | integration |
| VSA-U-01…03 | granel.ts: fracción redondeada saco por saco; agruparSacosAbiertos suma y ordena; etiquetaSaco con nombre u orden | granel | unit |
| VSA-C-01 | (reemplaza GR-U-17) Con gramos en el saco, "Abrí un saco nuevo" pide confirmar y nombre; envía permitir_otro; cancelar no abre | SearchProductos | component |
| VSA-C-02…05 | POS con 2 sacos: lista en la tarjeta, vender exige elegir el saco (saco_id en la línea), apertura según el saco elegido, merma exige saco, error de la API visible | SearchProductos | component |
| VSA-C-06 | Conteo físico con 2 sacos exige elegir el saco contado y envía saco_id | ConteoFisicoModal | component |
| ACL-SQL-01…04 | Migración 097: con los permisos por defecto de Supabase, ninguna SECURITY DEFINER es ejecutable por anon/authenticated; service_role sí; las funciones de RLS siguen; anon recibe permission denied | tests/sql/097_revocar_execute_anon.test.sql | sql |
| NTX-SQL-01…08 | Migración 098: columna NOT NULL default true y una firma de validar_pagos; habilitada exige número en débito/crédito/transferencia (venta, legado y cita); deshabilitada los acepta (NULL) y guarda el que se escriba; no relaja suma/NC/saldo/método; NULL = exige; otra tienda no afecta | tests/sql/098_numero_transaccion_opcional.test.sql | sql |
| NTX-U-01…03 | validarPagos con trxObligatorio: default true exige; false acepta sin número y no relaja otras reglas | src/lib/ventas/pagos.ts | unit |
| NTX-I-01…06 | POST /api/ventas: opcional según la tienda (BD, nunca el body); habilitada/ilegible → 400 sin RPC; largo máx. 100; PV001 → 400 | POST /api/ventas | integration |
| NTX-I-07 | Cita cobrada sin número con la opción deshabilitada (habilitada o ilegible: I-CITA-68) | PATCH /api/citas/[id] | integration |
| NTX-I-08 | GET /api/tienda/nombre expone numero_transaccion_obligatorio (solo false es opcional) | GET /api/tienda/nombre | integration |
| NTX-I-09…12 | PATCH/GET /api/settings numero_transaccion_obligatorio: tienda propia, auditoría, 403/401, no booleano 400 | /api/settings | integration |
| NTX-C-01…05 | Cobro POS y cita: campo opcional, se cobra sin número y se envía si se escribe; error del servidor visible; configuración tomada de /api/tienda/nombre (si falla, obligatorio) | ModalPago, ModalCobroCita, CitasTab, POSPage | component |
| NTX-C-06…08 | Interruptor "Nro. Transacción en ventas" en /settings: habilitado por defecto, PATCH true/false, error 403 visible | SettingsPage | component |
| DPM-I-01…05 | GET /api/dashboard pagosPorMetodo: cobrado y nº de ventas por medio (mixta repartida, misma regla que Reportes, sin descontar NC), vacío, 401, tienda de la sesión y worker solo lo suyo | GET /api/dashboard | integration |
| DPM-C-01…06 | "Métodos de pago hoy" en el Dashboard: renglones, total, vacío, sin campo, $0 sin NaN, error de la API | PagosPorMetodo, AnaliticaTab | component |
| VGV-SQL-01…10 | Migración 099: venta_granel_por NOT NULL default gramos con CHECK; línea por valor guarda monto y gramos; la NC a granel devuelve lo cobrado (completa, por partes, con descuento); por gramos y por unidad sin cambios; no excede lo vendido; línea repetida rechazada; venta bloqueada (FOR UPDATE) | tests/sql/099_venta_granel_por_valor.test.sql | sql |
| VGV-U-01…06 | gramosDesdeValor, errorLineaGranel y montoDevolucionGranel (propiedades: ≤ medio gramo de diferencia; parciales suman la completa) | src/lib/granel.ts | unit |
| VGV-I-01…07 | POST /api/ventas granel por valor: cobra el monto exacto; gramos deben calzar con el precio de la BD; el modo lo decide la tienda; valores inválidos → 400 sin RPC; descuento | POST /api/ventas | integration |
| VGV-I-08 | GET /api/tienda/nombre expone venta_granel_por (todo lo que no es 'valor' es 'gramos') | GET /api/tienda/nombre | integration |
| VGV-I-09…12 | PATCH/GET /api/settings venta_granel_por: tienda propia, auditoría, 403/401, modo desconocido 400 | /api/settings | integration |
| VGV-C-01…06 | POS granel por valor: gramos a pesar, monto exacto, "2.000" = 2000, inválidos, apertura de saco, stock, modo gramos por defecto | SearchProductos | component |
| VGV-C-07 | El cobro del POS envía el monto de la línea | POSPage | component |
| VGV-C-08 | Devolución de una línea por valor muestra lo cobrado (también con descuento y parcial) | DevolucionModal | component |
| VGV-C-09…10 | Opción "Venta a granel" en /settings: gramos por defecto, PATCH valor/gramos, error 403 visible | SettingsPage | component |
| VGV-I-13 | POST /api/notas-credito con la misma línea repetida → 400 sin RPC | POST /api/notas-credito | integration |
| RHV-U-01…02 | inicioPeriodo: "hoy" = 00:00 de Chile (verano, invierno y de noche); N = últimos N días | src/lib/dates.ts | unit |
| RHV-U-03 | cargarPagosPorVenta por lotes de 100 ventas, siempre con store_id | src/lib/reports/pagos-reporte.ts | unit |
| RHV-I-01…08 | GET /api/reports: período Hoy (hora de Chile, sin predicción), filtro por vendedor solo para admin de la tienda (403 sin consultar), tienda de la sesión, inválidos 400, 401 | GET /api/reports | integration |
| RHV-I-09…14 | GET /api/reports/export: respeta período, canal y vendedor (mismo inicio que la pantalla); anuladas incluidas; REGRESIÓN: más de 1.000 ventas salen completas; error de BD → 500; 403/400; auditoría con filtros | GET /api/reports/export | integration |
| RHV-C-01…09 | ReportesTab: "Hoy" antes de 7 días, selector de vendedor solo admin, CSV con los filtros y su nombre de archivo, inventario sin filtros, errores visibles, respuesta atrasada no pisa la actual | ReportesTab | component |
| RFD-I-01…05 | GET /api/reports y export `?fecha=`: un día de Chile (00:00→00:00, manda sobre periodo, sin predicción), futuro o mal formado → 400 sin consultar, primeraVenta (venta no anulada más antigua de la tienda, día de Chile), worker sin filtro de vendedor, CSV con el mismo día y auditoría | GET /api/reports, GET /api/reports/export | integration |
| RFD-C-01…07 | ReportesTab: "Días" agrupa Hoy/7/30/90 (abre al pasar el mouse o tocar; muestra la opción elegida) y "Fecha" abre el calendario desde el mismo botón (min primera venta, max hoy) y muestra el día elegido; pide el día con los demás filtros, ignora días fuera de rango, CSV con la fecha, error visible; REGRESIÓN: tras elegir en "Días" se puede volver a elegir el mismo día | ReportesTab | component |
| RMP-I-01…04 | GET /api/reports/export?tipo=metodos: total por método (mixta repartida, efectivo/débito/crédito/transferencia siempre, otros solo si se usaron, fila Total), sin anuladas y con los mismos filtros que la pantalla, pagos acotados a la tienda; 403/401, error de BD → 500 sin auditoría | GET /api/reports/export | integration |
| RMP-C-01…03 | ReportesTab: botón "Métodos de Pago" (solo admin) pide tipo=metodos con período/día, canal y vendedor; nombre del archivo; error visible | ReportesTab | component |
| RHV-I-15…17 | GET /api/reports: REGRESIÓN más de 1.000 ventas suman completas; líneas por lotes de 100; error de BD → 500 | GET /api/reports | integration |
| RHV-I-18…19 | GET /api/workers: quien no es admin de la tienda solo recibe clerk_id y nombre (sin ventas, meta, RUT ni correo); admin sin cambios | GET /api/workers | integration |
| RHV-I-20…21 | GET /api/workers/[clerkId]/ventas: ventas de otra persona solo admin (403 sin consultar); cada uno ve las suyas | GET /api/workers/[clerkId]/ventas | integration |
| RHV-C-10…11 | ReportesTab: ícono de carga al cambiar días, canal o vendedor, con los datos anteriores atenuados; desaparece al cargar o fallar | ReportesTab | component |
| I-850…852 | Estado de Resultado con más de 1.000 asientos: REGRESIÓN ingresos en $0 (ids en la URL + tope de 1.000 filas), solo de la tienda; costo incluye el último día en hora de Chile; error de lectura → 500, no $0 | GET /api/contabilidad/estado-resultado | integration |
| I-853…854 | Libro Diario y Balance (pantalla, PDF, Excel) leen todos los asientos y líneas, solo de la tienda | GET /api/contabilidad/libro-diario, GET /api/contabilidad/balance-prueba | integration |
| I-855…856 | Cierre de Mes con más de 1.000 asientos: estima solo el costo faltante; aborta sin crear asiento si no puede leer los existentes | /api/contabilidad/cierre-mes | integration |
| I-857…858 | Backfill: REGRESIÓN no duplica asientos con más de 1.000 ventas; error de lectura → 500 sin crear nada | POST /api/contabilidad/backfill | integration |
| CP-40 | REGRESIÓN: un informe contable que falla muestra un aviso en su pestaña, no montos en $0 | ContabilidadPage | component |
| I-859…861 | REGRESIÓN costo a granel = proporción del saco (no kg × costo del saco), en ventas y devoluciones: Estado de Resultado, Cierre de Mes y Backfill | /api/contabilidad | integration |
| CVD-I-01…06 | Informes contables filtrados por vendedor (`?vendedor=<clerk_id>`/`sin-vendedor`): Libro Diario solo con ventas, anulaciones y devoluciones del vendedor (periodo_cerrado igual); sin filtro no cambia; Estado de Resultado recalcula ingresos, devoluciones y costo; vendedores + sin vendedor = Todos; Balance sin compras ni aportes y cuadrado | GET /api/contabilidad/libro-diario, balance-prueba, estado-resultado | integration |
| CVD-I-07…10 | PDF y Excel filtrados con el nombre del vendedor (escapado en HTML, nunca en el nombre del archivo); vendedor de otra tienda → 404 en los 9 informes sin leer ventas; forma inválida → 400 sin consultar, 401, 403 worker; error al leer las ventas del vendedor → 500 | /api/contabilidad (9 informes) | integration |
| CVD-C-01…05 | ContabilidadPage, filtro "Vendedor": Todos/Sin vendedor/lista; pide las 3 pestañas y exporta con el vendedor; volver a Todos lo quita; período cerrado desde la API; lista de vendedores caída no rompe y un informe filtrado que falla muestra el aviso | ContabilidadPage | component |
| I-862 | Producto nuevo creado al recibir una OC guarda costo = brutoDesdeNeto(precio_unitario) (el precio de la OC es neto; el catálogo, con IVA) | PATCH /api/ordenes-compra/[id] | integration |
| I-863 | DELETE /api/productos/[id] sin sesión → 401 sin tocar la BD | DELETE /api/productos/[id] | integration |
| I-864 | DELETE /api/productos/[id] con storeWorker → 403 sin borrar ni desactivar (antes solo exigía sesión) | DELETE /api/productos/[id] | integration |
| I-865 | DELETE de producto de otra tienda o inexistente → 404 sin borrar ni desactivar | DELETE /api/productos/[id] | integration |
| I-866 | DELETE sin historial ni stock → borrado real filtrado por id, store_id y stock=0; borra sus 2 fotos en R2; hub activo=false | DELETE /api/productos/[id] | integration |
| I-867 | DELETE: si la BD rechaza el borrado por FK (23503, carrera) se desactiva con motivo "registros asociados" | DELETE /api/productos/[id] | integration |
| I-868 | DELETE: si el borrado no afecta filas (stock cambió) se desactiva | DELETE /api/productos/[id] | integration |
| I-869 | DELETE: error al revisar el historial → 500 sin borrar ni desactivar | DELETE /api/productos/[id] | integration |
| I-870 | DELETE: si R2 falla al borrar una foto, el producto igual queda eliminado | DELETE /api/productos/[id] | integration |
| I-871 | DELETE revisa mascotas.alimento_habitual_id y lo informa como motivo | DELETE /api/productos/[id] | integration |
| I-872 | PATCH { activo: true } reactiva (store_id, hub activo=true); { activo: false } → 400 | PATCH /api/productos/[id] | integration |
| I-873 | PATCH { activo: true } con storeWorker → 403 | PATCH /api/productos/[id] | integration |
| I-874 | GET /api/inventario?inactivos=1 filtra activo=false por tienda; sin el parámetro, activo=true | GET /api/inventario | integration |
