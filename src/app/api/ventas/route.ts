import { getStoreId } from "@/lib/auth";
import { NextRequest, NextResponse, after } from "next/server";
import { extraerIva, netoDesdeBruto } from "@/lib/tax";
import { createServiceClient } from "@/lib/supabase";
import { sendWhatsAppText, buildReceiptMessage } from "@/lib/whatsapp";
import { sendBoletaEmail } from "@/lib/email";
import { syncPurchaseToHub, syncProductsToHub } from "@/lib/hub-sync";
import { logAudit, getRequestMetadata, withErrorLogging } from "@/lib/audit";
import { VentaCreateSchema } from "@/lib/validation";
import { autorizarCanales } from "@/lib/canales/infrastructure/autorizacion";
import { crearAsiento, lineasVentaCanal, lineasVentaPagos, lineasVentaCOGS } from "@/lib/contabilidad/generador-asientos";
import { fechaNegocioDeTimestamp, hoyNegocioCompacto, hoyNegocioISO } from "@/lib/dates";
import { errorLineaGranel } from "@/lib/granel";
import { normalizarPagos, validarPagos, pagosParaRpc, estadoHttpErrorPago } from "@/lib/ventas/pagos";
import { prevalidarNotaCredito } from "@/lib/ventas/prevalidar-nc";

export const GET = withErrorLogging(async (req: NextRequest) => {
  // Listado de ventas de la tienda: solo storeAdmin/systemAdmin (QA 2026-09-27). El worker no
  // lo usa en ninguna pantalla y exponía datos que la UI le oculta.
  const ctx = await autorizarCanales({ soloAdmin: true });
  if (!ctx.ok) return ctx.response;
  const { storeId: store_id } = ctx;
  const supabase = createServiceClient();

  const search = req.nextUrl.searchParams.get("search") ?? "";
  const metodo = req.nextUrl.searchParams.get("metodo") ?? "";
  const estado = req.nextUrl.searchParams.get("estado") ?? "";
  const desde = req.nextUrl.searchParams.get("desde") ?? "";
  const hasta = req.nextUrl.searchParams.get("hasta") ?? "";
  const offset = Number(req.nextUrl.searchParams.get("offset") ?? "0");
  const LIMIT = 50;

  // If searching by client name, pre-filter to enable server-side search + correct pagination
  if (search) {
    // Try searching by sale number first
    let query = supabase
      .from("ventas")
      .select("id, total, metodo_pago, estado, created_at, numero_comprobante, clientes(nombre)", { count: "exact" })
      .eq("store_id", store_id)
      .order("created_at", { ascending: false })
      .range(offset, offset + LIMIT - 1);

    // Check if search looks like a sale number (contains -)
    if (search.includes("-")) {
      query = query.ilike("numero_comprobante", `%${search}%`);
    } else {
      // Search by client name
      const { data: matchingClientes } = await supabase
        .from("clientes")
        .select("id")
        .eq("store_id", store_id)
        .ilike("nombre", `%${search}%`);
      const clienteIds = matchingClientes?.map((c) => c.id) ?? [];
      if (clienteIds.length === 0) return NextResponse.json({ data: [], count: 0 });
      query = query.in("cliente_id", clienteIds);
    }

    if (metodo) query = query.eq("metodo_pago", metodo);
    if (estado) query = query.eq("estado", estado);
    if (desde) query = query.gte("created_at", desde);
    if (hasta) query = query.lte("created_at", hasta + "T23:59:59");
    const { data, error, count } = await query;
    if (error) return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
    return NextResponse.json({ data: data ?? [], count: count ?? 0 });
  }

  let query = supabase
    .from("ventas")
    .select("id, total, metodo_pago, estado, created_at, numero_comprobante, clientes(nombre)", { count: "exact" })
    .eq("store_id", store_id)
    .order("created_at", { ascending: false })
    .range(offset, offset + LIMIT - 1);

  if (metodo) query = query.eq("metodo_pago", metodo);
  if (estado) query = query.eq("estado", estado);
  if (desde) query = query.gte("created_at", desde);
  if (hasta) query = query.lte("created_at", hasta + "T23:59:59");

  const { data, error, count } = await query;
  if (error) return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });

  return NextResponse.json({ data: data ?? [], count: count ?? 0 });
}, { endpoint: "GET /api/ventas" });

// Las excepciones suben a withErrorLogging, que guarda mensaje + stack en
// error_logs y responde el mismo 500 genérico. Atraparlas aquí dejaba en
// error_logs solo "HTTP 500 en POST /api/ventas", sin la causa.
export const POST = withErrorLogging(postVenta, { endpoint: "POST /api/ventas" });

async function postVenta(req: NextRequest) {
  const ctx = await getStoreId();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { storeId: store_id } = ctx;
  const supabase = createServiceClient();

  const body = await req.json();
  const parsed = VentaCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  }

  const { items, clienteId, descuentoPct, canal, procedencia, workerClerkId, notas, idempotencyKey } = parsed.data;
  const enviarEmail = body.enviarEmail === true;
  const descuento_pct = descuentoPct ?? 0;

  // Retrieve prices from productos — do not trust client-supplied prices
  const productoIds: string[] = items.map((i: { producto_id: string }) => i.producto_id);
  const uniqueProductoIds = [...new Set(productoIds)];
  const { data: productosDB, error: precioError } = await supabase
    .from("productos")
    .select("id, nombre, precio, precio_oferta, en_oferta, precio_venta_kg, peso_gramos, stock, costo")
    .in("id", uniqueProductoIds)
    .eq("store_id", store_id);

  if (precioError || !productosDB || productosDB.length !== uniqueProductoIds.length) {
    return NextResponse.json({ error: "Uno o más productos no encontrados" }, { status: 400 });
  }

   const precioMap: Record<string, number> = {};
   const precioKgMap: Record<string, number> = {};
   const costoMap: Record<string, number> = {};
   const pesoMap: Record<string, number> = {};
   const granelSinPrecioKg: string[] = [];
   const granelSinPeso: string[] = [];

   // Precio por línea, no por producto: el mismo producto puede venderse por
   // unidad y a granel en la misma venta.
   productosDB.forEach(p => {
     precioMap[p.id] = p.en_oferta && p.precio_oferta ? Number(p.precio_oferta) : Number(p.precio);
     if (p.precio_venta_kg) precioKgMap[p.id] = Number(p.precio_venta_kg);
     costoMap[p.id] = Number(p.costo ?? 0);
     pesoMap[p.id] = Number(p.peso_gramos ?? 0);
     if (items.some(i => i.producto_id === p.id && i.es_granel)) {
       if (!p.precio_venta_kg) granelSinPrecioKg.push(p.id);
       // G8: sin peso del saco no se puede calcular la proporción descontada (D20).
       else if (!(Number(p.peso_gramos) > 0)) granelSinPeso.push(p.id);
     }
   });

   if (granelSinPrecioKg.length > 0) {
     return NextResponse.json(
       { error: "Producto granel sin precio_venta_kg configurado — configure el precio por kg antes de vender a granel" },
       { status: 400 }
     );
   }
   if (granelSinPeso.length > 0) {
     return NextResponse.json(
       { error: "Producto granel sin peso del saco (peso_gramos) — configúrelo antes de vender a granel" },
       { status: 400 }
     );
   }

   // Validar stock antes de abrir la transacción — productos no-granel
   const stockErrors: string[] = [];
   for (const item of items) {
     if (item.es_granel) continue;
     const prod = productosDB.find((p) => p.id === item.producto_id);
     if (prod && item.cantidad > prod.stock) {
       stockErrors.push(`"${prod.nombre}": disponible ${prod.stock}, solicitado ${item.cantidad}`);
     }
   }
   if (stockErrors.length > 0) {
     return NextResponse.json(
       { error: `Stock insuficiente — ${stockErrors.join("; ")}` },
       { status: 422 }
     );
   }

  // Fetch store config (granel y pagos; la RPC la usa para consumo_alertas y fidelizacion)
  const { data: storeConfig } = await supabase
    .from("stores")
    .select("name, email_reminder_dias_aviso, fidelizacion_niveles, numero_transaccion_obligatorio, venta_granel_por, whatsapp_enabled, whatsapp_phone_number_id, whatsapp_access_token, rut, resend_from_email")
    .eq("id", store_id)
    .single();

  // Granel por gramos o por valor (099): la tienda decide; sin configuración
  // legible, por gramos. El precio por kg es el de la BD.
  const granelPorValor = storeConfig?.venta_granel_por === "valor";
  for (const item of items) {
    const errorGranel = item.es_granel ? errorLineaGranel(item, precioKgMap[item.producto_id], granelPorValor) : null;
    if (errorGranel) {
      const nombre = productosDB.find((p) => p.id === item.producto_id)?.nombre;
      return NextResponse.json({ error: nombre ? `${nombre}: ${errorGranel}` : errorGranel }, { status: 400 });
    }
  }

   const itemsConPrecio = items.map((item) => {
     if (item.es_granel) {
       // Granel (D20): los gramos enteros son la fuente de verdad; la
       // cantidad en kg se deriva aquí (y la BD la vuelve a fijar), no se
       // toma del cliente. Subtotal redondeado igual que el POS; por valor
       // (099), el monto pedido, ya validado contra los gramos.
       const gramos = item.gramos as number;
       const precioKg = precioKgMap[item.producto_id];
       return {
         producto_id:     item.producto_id,
         cantidad:        gramos / 1000,
         precio_unitario: precioKg,
         subtotal:        item.monto ?? Math.round((gramos * precioKg) / 1000),
         mascota_id:      item.mascota_id ?? null,
         es_granel:       true,
         gramos,
         abrir_saco:      item.abrir_saco === true,
         // Saco elegido por el cajero con varios abiertos (096). La BD valida
         // que sea de este producto y tienda.
         ...(item.saco_id ? { saco_id: item.saco_id } : {}),
       };
     }
     const precio = precioMap[item.producto_id];
     return {
       producto_id:     item.producto_id,
       cantidad:        item.cantidad,
       precio_unitario: precio,
       subtotal:        precio * item.cantidad,
       mascota_id:      item.mascota_id ?? null,
       es_granel:       false,
       gramos:          null,
     };
   });

  const subtotal: number = itemsConPrecio.reduce((sum: number, i: { subtotal: number }) => sum + i.subtotal, 0);
  // COGS (G5): el costo es por saco/unidad; una línea granel cuesta la
  // proporción vendida del saco (gramos / peso_gramos × costo).
  const costoTotal: number = itemsConPrecio.reduce(
    (sum: number, i) =>
      sum + (i.es_granel
        ? ((i.gramos as number) / pesoMap[i.producto_id]) * (costoMap[i.producto_id] ?? 0)
        : i.cantidad * (costoMap[i.producto_id] ?? 0)),
    0
  );
  const descuentoMonto = (subtotal * descuento_pct) / 100;
  const total = Math.round(subtotal - descuentoMonto);
  const impuesto = extraerIva(total);
  const montoNetoVenta = total - impuesto;

  // Pagos (pago mixto): formato nuevo o legado → una sola lista, validada contra
  // el total que calcula el servidor. La RPC repite todas estas reglas. Sin
  // configuración legible, el número de transacción se exige.
  const pagos = normalizarPagos(parsed.data, total);
  const errorPagos = validarPagos(pagos, total, clienteId, storeConfig?.numero_transaccion_obligatorio !== false);
  if (errorPagos) {
    // El POS arma los montos con los precios del carrito (localStorage); si un
    // precio u oferta cambió mientras tanto, el total del servidor es otro. No
    // se cobra un monto distinto del real: se le dice al cajero cómo seguir.
    const sumaPagos = pagos.reduce((s, p) => s + p.monto, 0);
    const error = sumaPagos !== total
      ? `${errorPagos}. Los precios pueden haber cambiado: quite y vuelva a agregar los productos y cobre de nuevo.`
      : errorPagos;
    return NextResponse.json({ error, total }, { status: 400 });
  }

  // Pre-validación de la NC (mensajes claros antes de abrir la transacción).
  // La autoridad es aplicar_pagos: reclamo atómico con FOR UPDATE.
  const pagoNc = pagos.find((p) => p.metodo === "nota_credito");
  let numeroNc: string | undefined;
  if (pagoNc) {
    const nc = await prevalidarNotaCredito(supabase, store_id, pagoNc.notaCreditoId as string, pagoNc.monto, clienteId);
    if (!nc.ok) return NextResponse.json({ error: nc.error }, { status: nc.status });
    numeroNc = nc.numeroNc;
  }

  const diasAviso = storeConfig?.email_reminder_dias_aviso ?? 5;
  const fidelizacionNiveles = (storeConfig?.fidelizacion_niveles as { monto: number; descuento: number }[] | null) ?? [
    { monto: 50000, descuento: 5 },
    { monto: 150000, descuento: 10 },
    { monto: 300000, descuento: 20 },
  ];

  const numero_comprobante = `${hoyNegocioCompacto()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

  // ── Transacción ACID en una sola llamada RPC ──────────────────────────────
  const { data: ventaResult, error: txError } = await supabase.rpc("crear_venta_tx", {
    p_store_id:             store_id,
    p_items:                itemsConPrecio,
    p_cliente_id:           clienteId ?? null,
    p_worker_clerk_id:      workerClerkId ?? ctx.userId,
    p_subtotal:             subtotal,
    p_descuento_pct:        descuento_pct,
    p_impuesto:             impuesto,
    p_total:                total,
    // Los parámetros antiguos de pago quedan en NULL: la RPC usa p_pagos.
    p_metodo_pago:          null,
    p_canal:                canal,
    p_procedencia:          procedencia,
    p_numero_comprobante:   numero_comprobante,
    p_pago_nc:              null,
    p_numero_transaccion:   null,
    p_pagos:                pagosParaRpc(pagos),
    p_fidelizacion_niveles: fidelizacionNiveles,
    p_dias_aviso:           diasAviso,
    p_idempotency_key:      idempotencyKey ?? null,
    // Usuario autenticado (no el workerClerkId elegido en el POS): queda como
    // abierto_por / cerrado_por de los sacos que abra o agote la venta.
    p_user_id:              ctx.userId,
  });

  if (txError) {
    await logAudit({
      storeId: store_id,
      userId: ctx.userId || "unknown",
      action: "CREATE",
      entityType: "venta",
      newValues: { items, clienteId, workerClerkId, pagos, descuento: descuento_pct },
      ipAddress: (await getRequestMetadata(req)).ipAddress,
      userAgent: (await getRequestMetadata(req)).userAgent,
      result: "failure",
      errorMessage: txError.message,
    });
    // Errores del cobro (validar_pagos / aplicar_pagos, migración 093). Van
    // antes del chequeo de stock: "Saldo a favor insuficiente" no es stock.
    const estadoPago = estadoHttpErrorPago(txError.code);
    if (estadoPago) {
      return NextResponse.json({ error: txError.message }, { status: estadoPago });
    }
    // Granel (G1): el saco abierto no alcanza y el POS no confirmó abrir uno
    // nuevo → 409 con código estable para que el POS pida la confirmación.
    if (txError.message.startsWith("Saco abierto insuficiente")) {
      return NextResponse.json(
        { error: txError.message, code: "REQUIERE_ABRIR_SACO" },
        { status: 409 }
      );
    }
    // Varios sacos abiertos (096): falta elegir el saco, o el elegido ya se
    // cerró (otro punto de venta lo agotó) → 409 con código para que el POS
    // pida elegir de nuevo.
    if (txError.message.startsWith("Varios sacos abiertos") || txError.message.startsWith("Saco no disponible")) {
      return NextResponse.json(
        { error: `${txError.message}. Vuelva a buscar el producto y elija el saco.`, code: "ELEGIR_SACO" },
        { status: 409 }
      );
    }
    if (txError.message.startsWith("Cantidad inválida") || txError.message.startsWith("Producto no habilitado para granel")) {
      return NextResponse.json({ error: txError.message }, { status: 400 });
    }
    // Mensaje de la BD (migración 095): nombra el producto y separa vigentes de
    // vencidos. Antes se reemplazaba por uno genérico y el cajero no sabía que
    // el "Stock: 1" que veía estaba en un lote vencido.
    if (txError.message.startsWith("Stock insuficiente")) {
      const ayuda = canal === "pos" && txError.message.includes("en lotes vencidos")
        ? ". La tienda no permite vender productos vencidos: un administrador puede corregir la fecha del lote (Inventario → Lotes), darlo de baja o activar «Vender productos vencidos» en Configuración."
        : "";
      return NextResponse.json({ error: txError.message + ayuda }, { status: 422 });
    }
    const isStockError = txError.message.toLowerCase().includes("stock") || txError.message.toLowerCase().includes("insuficiente");
    if (isStockError) {
      return NextResponse.json({ error: "Stock insuficiente para completar la venta." }, { status: 422 });
    }
    // Error inesperado de la BD: se lanza para que withErrorLogging guarde el
    // mensaje real en error_logs; el cliente sigue recibiendo el 500 genérico.
    throw new Error(`crear_venta_tx: ${txError.message}`);
  }

  const { venta, created } = ventaResult as { venta: Record<string, unknown>; created: boolean };

  // Idempotencia: esta idempotencyKey ya generó una venta en un intento anterior
  // (la respuesta de ese intento se perdió en la red — ticket Trello
  // 6a61a067a9350a401550e770). Devolver la venta existente SIN repetir ningún
  // efecto secundario (auditoría, hub sync, WhatsApp, email, asientos
  // contables) — todos esos ya se dispararon (o se están disparando) para el
  // intento original.
  if (!created) {
    // Los pagos REALES de esa venta (el cajero pudo cambiar los montos antes
    // de reintentar): el POS arma con ellos el aviso de cuánto boletear.
    const { data: pagosVenta } = await supabase
      .from("pagos")
      .select("metodo, monto")
      .eq("venta_id", venta.id as string)
      .eq("store_id", store_id);
    return NextResponse.json({
      ...venta,
      pagos: (pagosVenta ?? []).map((p) => ({ metodo: p.metodo as string, monto: Math.round(Number(p.monto)) })),
    });
  }

  // Etiqueta decidida por la RPC (validar_pagos): método único o 'mixto'.
  const metodoPagoVenta = venta.metodo_pago as string;

  // Notas internas post-RPC (crear_venta_tx no acepta el campo; columna desde
  // la migración 094). Antes el error se ignoraba y, como la columna no
  // existía, las notas se perdían en silencio. La venta ya está cobrada: un
  // fallo aquí no la revierte, pero queda registrado.
  const notasLimpias = notas?.trim();
  if (notasLimpias) {
    const { error: notasError } = await supabase
      .from("ventas")
      .update({ notas: notasLimpias })
      .eq("id", venta.id as string)
      .eq("store_id", store_id);
    if (notasError) {
      console.error(`[ventas] No se guardaron las notas internas de la venta ${venta.id}: ${notasError.message}`);
    }
  }

  await logAudit({
    storeId: store_id,
    userId: ctx.userId || "unknown",
    action: "CREATE",
    entityType: "venta",
    entityId: venta.id as string,
    newValues: venta,
    changeDescription: `Venta creada por $${venta.total} con ${items.length} items`,
    ipAddress: (await getRequestMetadata(req)).ipAddress,
    userAgent: (await getRequestMetadata(req)).userAgent,
    result: "success",
  });

  // ── Fire-and-forget: hub sync, WhatsApp, email, contabilidad ─────────────

  // Sync stock al hub
  const { data: productosActualizados } = await supabase
    .from("productos")
    .select("id, nombre, marca, codigo_barra, precio, stock, activo, tipo_animal, peso_gramos, en_oferta, precio_oferta, imagen_url, categorias(nombre)")
    .eq("store_id", store_id)
    .in("id", productoIds);

  if (productosActualizados && productosActualizados.length > 0) {
    syncProductsToHub(
      productosActualizados.map((p) => ({
        producto_id: p.id,
        nombre_producto: p.nombre,
        marca: p.marca ?? undefined,
        codigo_barra: p.codigo_barra ?? null,
        precio: Number(p.precio),
        stock: p.stock,
        tipo_animal: p.tipo_animal ?? undefined,
        peso_gramos: p.peso_gramos ?? undefined,
        precio_oferta: p.precio_oferta ? Number(p.precio_oferta) : undefined,
        en_oferta: p.en_oferta ?? false,
        categoria: (p.categorias as unknown as { nombre: string } | null)?.nombre ?? undefined,
        imagen_url: p.imagen_url ?? null,
        activo: p.activo ?? true,
      }))
    );
  }

  // Sync compra al hub si el cliente tiene RUT
  if (clienteId) {
    const { data: clienteRut } = await supabase
      .from("clientes")
      .select("rut")
      .eq("id", clienteId)
      .single();
    if (clienteRut?.rut) syncPurchaseToHub(clienteRut.rut, total);
  }

  // WhatsApp receipt
  if (clienteId && storeConfig?.whatsapp_enabled && storeConfig.whatsapp_phone_number_id && storeConfig.whatsapp_access_token) {
    const { data: cliente } = await supabase
      .from("clientes")
      .select("nombre, telefono")
      .eq("id", clienteId)
      .single();

    if (cliente?.telefono) {
      const { data: ventaItemsWA } = await supabase
        .from("venta_items")
        .select("cantidad, subtotal, productos(nombre)")
        .eq("venta_id", venta.id as string);

      const waItems = (ventaItemsWA ?? []).map((i) => {
        const prod = i.productos as unknown as { nombre: string } | null;
        return { nombre: prod?.nombre ?? "Producto", cantidad: i.cantidad, subtotal: Number(i.subtotal) };
      });

      sendWhatsAppText(
        { phoneNumberId: storeConfig.whatsapp_phone_number_id, accessToken: storeConfig.whatsapp_access_token },
        cliente.telefono,
        buildReceiptMessage({
          storeName: storeConfig.name,
          numeroComprobante: numero_comprobante,
          clienteNombre: cliente.nombre,
          items: waItems,
          total,
          metodoPago: metodoPagoVenta,
        })
      ).catch((e) => console.error("[whatsapp] Error enviando recibo:", e));
    }
  }

  // Email receipt
  if (enviarEmail && clienteId) {
    const { data: clienteParaEmail } = await supabase
      .from("clientes")
      .select("nombre, email, rut")
      .eq("id", clienteId)
      .single();

    if (clienteParaEmail?.email) {
      const { data: itemsParaEmail } = await supabase
        .from("venta_items")
        .select("cantidad, precio_unitario, subtotal, productos(nombre)")
        .eq("venta_id", venta.id as string);

      const pagosEmail = pagos.map((p) => ({
        metodo: p.metodo,
        monto: p.monto,
        numero_transaccion: p.metodo === "nota_credito" ? numeroNc : p.numeroTransaccion,
      }));

      sendBoletaEmail({
        to: clienteParaEmail.email,
        fromEmail: storeConfig?.resend_from_email ?? undefined,
        boleta: {
          numeroComprobante: numero_comprobante,
          fecha: (venta.created_at as string) ?? new Date().toISOString(),
          storeName: storeConfig?.name ?? "Tienda",
          storeRut: storeConfig?.rut ?? undefined,
          cliente: { nombre: clienteParaEmail.nombre, rut: clienteParaEmail.rut ?? undefined },
          items: (itemsParaEmail ?? []).map((i) => ({
            nombre: (i.productos as unknown as { nombre: string } | null)?.nombre ?? "Producto",
            cantidad: i.cantidad,
            precio_unitario: Number(i.precio_unitario),
            subtotal: Number(i.subtotal),
          })),
          subtotal,
          descuentoPct: descuento_pct,
          descuentoMonto: Math.round(descuentoMonto),
          impuesto,
          total,
          pagos: pagosEmail,
        },
      }).catch((e) => console.error("[email] Error enviando boleta:", e));
    }
  }

  // Asiento contable
  const ivaCalc = extraerIva(total);
  const montoNeto = total - ivaCalc;

  // Asiento contable (post-response): after() de next/server garantiza que la
  // plataforma espere a que el callback termine (waitUntil) tras responder — a
  // diferencia del fire-and-forget puro, que podía quedar congelado a mitad de
  // ejecución en serverless y dejar la venta con asiento de ingreso pero sin
  // COGS (ticket Trello 6a77e779358cdccca29dc3e3).
  const fechaVenta = venta.created_at ? fechaNegocioDeTimestamp(venta.created_at as string) : hoyNegocioISO();
  after(async () => {
    try {
      let clienteNombre: string | undefined;
      if (clienteId) {
        const { data: cli } = await supabase.from("clientes").select("nombre").eq("id", clienteId).single();
        clienteNombre = cli?.nombre ?? undefined;
      }

      // Asiento 1: reconocimiento de ingreso
      const asiento1 = await crearAsiento({
        storeId: store_id,
        fecha: fechaVenta,
        tipoMovimiento: "VENTA",
        canal,
        referenciaId: venta.id as string,
        referenciaNomero: venta.numero_comprobante as string,
        descripcion: `Venta ${metodoPagoVenta}${clienteNombre ? ` a ${clienteNombre}` : ""}${canal !== "pos" ? ` (${canal.toUpperCase()})` : ""}`,
        // POS: una línea de cobro por pago. Canal externo: CxC del canal (sin
        // pago mixto, lo valida el schema).
        lineas: canal === "pos"
          ? lineasVentaPagos({ pagos, montoNeto, iva: ivaCalc })
          : lineasVentaCanal({ canal, metodoPago: pagos[0].metodo, montoNeto, iva: ivaCalc, total }),
        usuarioId: ctx.userId ?? undefined,
      });
      if (!asiento1) console.error(`[contabilidad] Asiento de ingreso NO CREADO para venta ${venta.id} (${venta.numero_comprobante})`);

      // Asiento 2: costo de la mercancía vendida (COGS)
      if (costoTotal > 0) {
        const asiento2 = await crearAsiento({
          storeId: store_id,
          fecha: fechaVenta,
          tipoMovimiento: "VENTA",
          canal,
          referenciaId: venta.id as string,
          referenciaNomero: venta.numero_comprobante as string,
          descripcion: `COGS venta${clienteNombre ? ` a ${clienteNombre}` : ""} — costo mercancía`,
          // productos.costo es con IVA; el costo contable es el neto.
          lineas: lineasVentaCOGS(netoDesdeBruto(costoTotal)),
          usuarioId: ctx.userId ?? undefined,
        });
        if (!asiento2) console.error(`[contabilidad] Asiento COGS NO CREADO para venta ${venta.id} (${venta.numero_comprobante})`);
      }
    } catch (e) {
      console.error("[contabilidad] Error en asiento de venta:", e);
    }
  });

  return NextResponse.json({ ...venta, pagos: pagos.map(({ metodo, monto }) => ({ metodo, monto })) });
}
