import { getStoreId } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase";
import { logAudit, getRequestMetadata, withErrorLogging } from "@/lib/audit";
import { exigirStoreAdmin } from "@/lib/admin-check";
import { ReportsExportQuerySchema } from "@/lib/validation";
import { hoyNegocioISO, inicioPeriodo, instanteDeTimestamp, rangoDiaNegocio, ZONA_NEGOCIO } from "@/lib/dates";
import { calcularMontoBoleta, etiquetaMetodo, METODOS_PAGO } from "@/lib/ventas/pagos";
import { cargarPagosPorVenta, esVentaPos, metodosParaAgrupar, pagosDeVenta } from "@/lib/reports/pagos-reporte";
import { leerPaginas } from "@/lib/reports/paginas";

export const GET = withErrorLogging(async (req: NextRequest) => {
  const ctx = await getStoreId();
  if (!ctx) return new NextResponse("Unauthorized", { status: 401 });
  const { storeId: store_id } = ctx;
  // Solo storeAdmin de esta tienda o systemAdmin: el CSV trae todas las
  // ventas (clientes, RUT, vendedores) e inventario con costos.
  const denegado = await exigirStoreAdmin(store_id);
  if (denegado) return denegado;
  const supabase = createServiceClient();

  const tipo = req.nextUrl.searchParams.get("tipo") ?? "ventas";
  const desde = req.nextUrl.searchParams.get("desde") ?? "";
  const hasta = req.nextUrl.searchParams.get("hasta") ?? "";
  const qParsed = ReportsExportQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!qParsed.success) return NextResponse.json({ error: qParsed.error.issues[0].message }, { status: 400 });
  const { periodo, canal, vendedor, fecha } = qParsed.data;

  const esc = (v: unknown) => {
    const s = String(v ?? "");
    return s.includes(",") || s.includes('"') || s.includes("\n") ? `"${s.replace(/"/g, '""')}"` : s;
  };

  let csv = "";

  // Mismo rango que la pantalla: un día elegido o el período. El tope "ahora"
  // fija el conjunto: una venta nueva entre una página y otra las correría.
  const dia = fecha ? rangoDiaNegocio(fecha) : null;
  const desdePeriodo = dia ? dia.desde : periodo === undefined ? "" : inicioPeriodo(periodo);
  const ahora = new Date().toISOString();

  if (tipo === "ventas") {
    const { data, error } = await leerPaginas((desdeFila, hastaFila) => {
      let query = supabase
        .from("ventas")
        .select("id, numero_comprobante, created_at, total, subtotal, descuento, impuesto, metodo_pago, canal, estado, worker_clerk_id, clientes(nombre, rut)")
        .eq("store_id", store_id)
        .lte("created_at", ahora);
      if (desdePeriodo) query = query.gte("created_at", desdePeriodo);
      if (dia) query = query.lt("created_at", dia.hasta);
      if (desde) query = query.gte("created_at", desde);
      if (hasta) query = query.lte("created_at", hasta + "T23:59:59");
      if (canal) query = query.eq("canal", canal);
      if (vendedor) query = query.eq("worker_clerk_id", vendedor);
      return query
        .order("created_at", { ascending: false })
        .order("id")
        .range(desdeFila, hastaFila);
    });
    // Un CSV vacío o a medias se confundiría con "no hubo ventas".
    if (error || !data) return NextResponse.json({ error: "Error interno" }, { status: 500 });

    // Vendedor: solo el nombre (como el recibo), nunca el email. Los
    // clerk_id salen de ventas ya filtradas por store_id.
    const workerIds = [...new Set(data.map((v) => v.worker_clerk_id).filter(Boolean))] as string[];
    const nombreVendedor: Record<string, string> = {};
    if (workerIds.length > 0) {
      const { data: workers } = await supabase
        .from("clerk_users")
        .select("clerk_id, nombre")
        .in("clerk_id", workerIds);
      for (const w of workers ?? []) if (w.nombre) nombreVendedor[w.clerk_id] = w.nombre;
    }

    // Pagos de todas las ventas exportadas (store_id de la sesión).
    const pagosPorVenta = await cargarPagosPorVenta(supabase, store_id, data.map((v) => v.id));

    csv = "Comprobante,Fecha,Vendedor,Cliente,RUT,Total,Subtotal,Descuento,IVA,Método,Estado,Detalle pagos,Monto a boletear\n";
    for (const v of data) {
      const cliente = v.clientes as unknown as { nombre: string; rut: string } | null;
      const pagos = pagosDeVenta(v, pagosPorVenta);
      csv += [
        esc(v.numero_comprobante),
        esc(instanteDeTimestamp(v.created_at).toLocaleString("es-CL", { timeZone: ZONA_NEGOCIO })),
        esc(v.worker_clerk_id ? nombreVendedor[v.worker_clerk_id] : ""),
        esc(cliente?.nombre),
        esc(cliente?.rut),
        Math.round(Number(v.total)),
        Math.round(Number(v.subtotal)),
        Math.round(Number(v.descuento)),
        Math.round(Number(v.impuesto)),
        esc(v.metodo_pago),
        esc(v.estado),
        esc(pagos.map((p) => `${etiquetaMetodo(p.metodo)} $${Math.round(p.monto).toLocaleString("es-CL")}`).join("; ")),
        // Solo ventas del POS: las de canal no pasan por el cobro con boleta.
        esVentaPos(v) ? calcularMontoBoleta(pagos) : "",
      ].join(",") + "\n";
    }
  } else if (tipo === "metodos") {
    // Totales por método de pago con los filtros de la pantalla; como el
    // gráfico "Métodos de pago" de /api/reports: sin anuladas y la venta
    // mixta repartida entre sus métodos reales.
    const { data, error } = await leerPaginas((desdeFila, hastaFila) => {
      let query = supabase
        .from("ventas")
        .select("id, total, metodo_pago, canal")
        .eq("store_id", store_id)
        .neq("estado", "anulada")
        .lte("created_at", ahora);
      if (desdePeriodo) query = query.gte("created_at", desdePeriodo);
      if (dia) query = query.lt("created_at", dia.hasta);
      if (canal) query = query.eq("canal", canal);
      if (vendedor) query = query.eq("worker_clerk_id", vendedor);
      return query.order("created_at").order("id").range(desdeFila, hastaFila);
    });
    if (error || !data) return NextResponse.json({ error: "Error interno" }, { status: 500 });

    const mixtas = data.filter((v) => v.metodo_pago === "mixto").map((v) => v.id);
    const pagosPorVenta = await cargarPagosPorVenta(supabase, store_id, mixtas);
    const porMetodo = new Map<string, { monto: number; ventas: number }>(
      // Efectivo, débito, crédito y transferencia siempre, aunque sumen $0.
      ["efectivo", "debito", "credito", "transferencia"].map((m) => [m, { monto: 0, ventas: 0 }]),
    );
    for (const v of data) {
      const pagos = metodosParaAgrupar(v, pagosPorVenta);
      for (const p of pagos) {
        const fila = porMetodo.get(p.metodo) ?? { monto: 0, ventas: 0 };
        fila.monto += p.monto;
        porMetodo.set(p.metodo, fila);
      }
      // Una mixta cuenta una vez en cada uno de sus métodos (como la pantalla).
      for (const m of new Set(pagos.map((p) => p.metodo))) porMetodo.get(m)!.ventas += 1;
    }
    // Orden fijo; otros métodos (nota de crédito, saldo a favor) solo si hubo.
    const orden = (m: string) => { const i = (METODOS_PAGO as readonly string[]).indexOf(m); return i < 0 ? 99 : i; };
    const filas = [...porMetodo].sort(([a], [b]) => orden(a) - orden(b));
    csv = "Método de pago,Monto,Ventas\n";
    for (const [m, f] of filas) csv += [esc(etiquetaMetodo(m)), Math.round(f.monto), f.ventas].join(",") + "\n";
    csv += ["Total", Math.round(filas.reduce((s, [, f]) => s + f.monto, 0)), data.length].join(",") + "\n";
  } else if (tipo === "inventario") {
    const { data } = await supabase
      .from("productos")
      .select("sku, nombre, marca, precio, costo, stock, stock_minimo, activo")
      .eq("store_id", store_id)
      .order("nombre");

    csv = "SKU,Nombre,Marca,Precio,Costo,Stock,Stock Mínimo,Activo\n";
    for (const p of data ?? []) {
      csv += [
        esc(p.sku), esc(p.nombre), esc(p.marca),
        Math.round(Number(p.precio)),
        p.costo ? Math.round(Number(p.costo)) : "",
        p.stock ?? 0, p.stock_minimo ?? 0,
        p.activo ? "Sí" : "No",
      ].join(",") + "\n";
    }
  }

  const { ipAddress, userAgent } = getRequestMetadata(req);
  logAudit({
    storeId: store_id,
    userId: ctx.userId,
    action: "EXPORT",
    entityType: "report_export",
    changeDescription: `Exportación de ${tipo} generada`,
    ...(tipo === "ventas" || tipo === "metodos" ? { newValues: { periodo: periodo ?? "todo", ...(fecha ? { fecha } : {}), canal: canal || "todos", vendedor: vendedor || "todos" } } : {}),
    ipAddress,
    userAgent,
  }).catch(() => {});

  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${tipo}-${hoyNegocioISO()}.csv"`,
    },
  });
}, { endpoint: "GET /api/reports/export" });
