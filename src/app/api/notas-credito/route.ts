import { getStoreId } from "@/lib/auth";
import { NextRequest, NextResponse, after } from "next/server";
import { createServiceClient } from "@/lib/supabase";
import { NotaCreditoPostSchema } from "@/lib/validation";
import { crearAsiento, lineasNotaCredito, lineasNotaCreditoCOGS } from "@/lib/contabilidad/generador-asientos";
import { logAudit, getRequestMetadata, withErrorLogging } from "@/lib/audit";
import { autorizarCanales } from "@/lib/canales/infrastructure/autorizacion";
import { hoyNegocioCompacto, hoyNegocioISO, sumarDiasISO } from "@/lib/dates";
import { netoDesdeBruto } from "@/lib/tax";

export const GET = withErrorLogging(async (req: NextRequest) => {
  const ctx = await getStoreId();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { storeId: store_id, systemAdmin } = ctx;
  const supabase = createServiceClient();

  // Lookup/validate a single NC by its code (used by POS for NC payment)
  const numeroNc = req.nextUrl.searchParams.get("numero_nc");
  if (numeroNc) {
    // Solo el dueño de la NC la usa (decisión 2026-11-12): el POS envía el
    // cliente de la venta. Sin cliente no hay a quién cobrarle con la NC.
    const clienteVenta = req.nextUrl.searchParams.get("clienteId");
    if (!clienteVenta) {
      return NextResponse.json(
        { error: "La nota de crédito solo la puede usar su dueño: seleccione el cliente de la venta" },
        { status: 400 }
      );
    }

    let ncQuery = supabase
      .from("notas_credito")
      .select("id, store_id, numero_nc, monto_total, fecha_vencimiento, estado, tipo_reembolso, cliente_id")
      .eq("numero_nc", numeroNc);

    if (!systemAdmin) ncQuery = ncQuery.eq("store_id", store_id);

    const { data: nc } = await ncQuery.single();

    if (!nc) return NextResponse.json({ error: "Nota de crédito no encontrada" }, { status: 404 });
    // Reembolso directo: el dinero ya se devolvió al cliente; usarla como pago
    // lo cobraría dos veces (decisión D7, docs/plan_pago_mixto.md).
    if (nc.tipo_reembolso !== "saldo_a_favor") {
      return NextResponse.json(
        { error: "Esta nota de crédito ya se reembolsó directamente al cliente y no se puede usar como pago" },
        { status: 409 }
      );
    }
    if (nc.estado !== "activa") {
      return NextResponse.json(
        { error: nc.estado === "usada" ? "NC ya fue utilizada" : "NC inactiva" },
        { status: 409 }
      );
    }
    if (nc.fecha_vencimiento && nc.fecha_vencimiento < hoyNegocioISO()) {
      return NextResponse.json({ error: "NC vencida" }, { status: 410 });
    }

    if (!nc.cliente_id) {
      return NextResponse.json(
        { error: "Esta nota de crédito no tiene cliente asignado: asígnele su dueño antes de usarla" },
        { status: 409 }
      );
    }
    if (nc.cliente_id !== clienteVenta) {
      return NextResponse.json({ error: "La nota de crédito pertenece a otro cliente" }, { status: 409 });
    }

    // Monto que la NC todavía puede pagar (D8): la NC sumó su monto al saldo a
    // favor de su dueño, y usarla descuenta ese saldo. Si parte ya se gastó
    // como saldo a favor, solo queda lo que resta.
    const { data: saldo } = await supabase
      .from("saldos_a_favor")
      .select("saldo_disponible")
      .eq("cliente_id", nc.cliente_id)
      .eq("store_id", nc.store_id)
      .maybeSingle();
    const montoDisponible = Math.min(Number(nc.monto_total), Math.max(0, Number(saldo?.saldo_disponible ?? 0)));
    if (montoDisponible <= 0) {
      return NextResponse.json(
        { error: "El saldo de esta nota de crédito ya fue utilizado como saldo a favor" },
        { status: 409 }
      );
    }

    return NextResponse.json({
      data: {
        id: nc.id,
        numero_nc: nc.numero_nc,
        monto_total: nc.monto_total,
        monto_disponible: Math.floor(montoDisponible),
        fecha_vencimiento: nc.fecha_vencimiento,
        estado: nc.estado,
      },
    });
  }

  const ventaId = req.nextUrl.searchParams.get("ventaId");
  if (!ventaId) return NextResponse.json({ error: "ventaId required" }, { status: 400 });

  let query = supabase
    .from("notas_credito")
    .select("id, numero_nc, monto_total, motivo, tipo_reembolso, metodo_reembolso, estado, created_at, nota_credito_items(venta_item_id, cantidad_devuelta)")
    .eq("venta_id", ventaId);

  // systemAdmin puede ver notas de crédito de cualquier tienda
  if (!systemAdmin) {
    query = query.eq("store_id", store_id);
  }

  const { data: notas, error } = await query.order("created_at", { ascending: false });

  if (error) return NextResponse.json({ error: "Error al cargar notas de crédito" }, { status: 500 });
  return NextResponse.json({ data: notas ?? [] });
}, { endpoint: "GET /api/notas-credito" });

export const POST = withErrorLogging(async (req: NextRequest) => {
  // Devoluciones: solo storeAdmin/systemAdmin de la tienda (regla del
  // negocio, QA 2026-09-27). Antes bastaba una sesión de la tienda: un worker
  // podía crear NC por API aunque la UI (/sales) le está negada. Mismo helper
  // que /api/canales/** (401 sin sesión, 403 deshabilitado o no admin).
  const ctx = await autorizarCanales({ soloAdmin: true });
  if (!ctx.ok) return ctx.response;
  const { storeId: store_id } = ctx;
  const supabase = createServiceClient();

  const body = await req.json();
  const parsed = NotaCreditoPostSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  }

  const { ventaId, items, tipoReembolso, metodoReembolso, motivo, clienteId: clienteDueno } = parsed.data;

  // Número y vencimiento con la fecha de Chile (el servidor corre en UTC).
  const numero_nc = `NC-${hoyNegocioCompacto()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const fechaVencimiento = sumarDiasISO(hoyNegocioISO(), 30);

  const itemsForRpc = items.map((item) => ({
    venta_item_id: item.ventaItemId,
    cantidad_devuelta: item.cantidadDevuelta,
    restituir_stock: item.restituirStock ?? true,
  }));

  const { data: result, error: rpcError } = await supabase.rpc("crear_nota_credito_tx", {
    p_store_id: store_id,
    p_user_id: ctx.userId,
    p_venta_id: ventaId,
    p_items: itemsForRpc,
    p_numero_nc: numero_nc,
    p_motivo: motivo ?? null,
    p_tipo_reembolso: tipoReembolso,
    p_metodo_reembolso: metodoReembolso ?? null,
    p_fecha_vencimiento: fechaVencimiento,
    // Dueño de la NC si la venta no tenía cliente; la RPC verifica que sea de
    // esta tienda y que no contradiga el cliente de la venta (PV009).
    p_cliente_id: clienteDueno ?? null,
  });

  if (rpcError || !result) {
    const { ipAddress, userAgent } = getRequestMetadata(req);
    logAudit({
      storeId: store_id,
      userId: ctx.userId,
      action: "CREATE",
      entityType: "nota_credito",
      changeDescription: `Error creando nota de crédito para devolución de venta ${ventaId}: ${rpcError?.message ?? "Unknown error"}`,
      ipAddress,
      userAgent,
      result: "failure",
      errorMessage: rpcError?.message ?? "Unknown error",
    }).catch(() => {});
    // Cantidad fuera de contrato (fracción en una línea por unidad, más de 3
    // decimales en granel, migración 078) es error del cliente, no del servidor.
    if (rpcError?.message?.startsWith("Cantidad inválida")) {
      return NextResponse.json({ error: rpcError.message }, { status: 400 });
    }
    // NC sin cliente, cliente de otra tienda o distinto al de la venta (093).
    if (rpcError?.code === "PV009") {
      return NextResponse.json({ error: rpcError.message }, { status: 400 });
    }
    return NextResponse.json(
      { error: `Error creando nota de crédito: ${rpcError?.message}` },
      { status: 500 }
    );
  }

  const {
    id: ncId,
    monto_total: montoTotal,
    costo_total: costoTotalNc,
    venta_cliente_id: clienteId,
  } = result as {
    id: string;
    numero_nc: string;
    monto_total: number;
    costo_total: number;
    venta_cliente_id: string | null;
  };

  const { ipAddress, userAgent } = getRequestMetadata(req);
  logAudit({
    storeId: store_id,
    userId: ctx.userId,
    action: "CREATE",
    entityType: "nota_credito",
    entityId: ncId,
    newValues: { monto_total: montoTotal, motivo: motivo ?? null, tipo_reembolso: tipoReembolso },
    changeDescription: `Nota de crédito creada por devolución de venta ${ventaId}`,
    ipAddress,
    userAgent,
  }).catch(() => {});

  // Asiento contable (post-response): after() de next/server garantiza que la
  // plataforma espere a que el callback termine (waitUntil) tras responder —
  // a diferencia del fire-and-forget puro, que podía quedar congelado a mitad
  // de ejecución en serverless y dejar la NC con el asiento de devolución pero
  // sin el reverso de COGS (mismo patrón que ticket Trello
  // 6a77e779358cdccca29dc3e3, encontrado durante esa revisión).
  after(async () => {
    try {
      let clienteNombre: string | undefined;
      if (clienteId ?? clienteDueno) {
        const { data: cli } = await supabase.from("clientes").select("nombre").eq("id", (clienteId ?? clienteDueno) as string).single();
        clienteNombre = cli?.nombre ?? undefined;
      }

      const fechaNc = hoyNegocioISO();

      const asiento = await crearAsiento({
        storeId: store_id,
        fecha: fechaNc,
        tipoMovimiento: "NOTA_CREDITO",
        canal: "pos",
        referenciaId: ncId,
        referenciaNomero: numero_nc,
        descripcion: `Devolución${clienteNombre ? ` a ${clienteNombre}` : ""}${motivo ? ` — ${motivo}` : ""}`,
        lineas: lineasNotaCredito({ monto: montoTotal, tipoReembolso, metodoReembolso: metodoReembolso ?? undefined }),
        usuarioId: ctx.userId ?? undefined,
      });
      if (!asiento) console.error(`[contabilidad] Asiento NC NO CREADO para ${numero_nc}`);

      if (costoTotalNc > 0) {
        const reversoCogs = await crearAsiento({
          storeId: store_id,
          fecha: fechaNc,
          tipoMovimiento: "NOTA_CREDITO",
          canal: "pos",
          referenciaId: ncId,
          referenciaNomero: numero_nc,
          descripcion: `Reverso COGS devolución${clienteNombre ? ` a ${clienteNombre}` : ""}`,
          lineas: lineasNotaCreditoCOGS(netoDesdeBruto(costoTotalNc)), // costo con IVA → neto
          usuarioId: ctx.userId ?? undefined,
        });
        if (!reversoCogs) console.error(`[contabilidad] Reverso COGS NO CREADO para NC ${numero_nc}`);
      }
    } catch (e) {
      console.error("[contabilidad] Error en asiento NC:", e);
    }
  });

  return NextResponse.json({
    ok: true,
    notaCreditoId: ncId,
    numeroNc: numero_nc,
    montoNc: montoTotal,
    fechaVencimiento,
  });
}, { endpoint: "POST /api/notas-credito" });
