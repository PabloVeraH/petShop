import { getStoreId } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { createServiceClient } from "@/lib/supabase";
import { costoLinea, type ProductoCosto } from "@/lib/granel";
import { leerPaginas } from "@/lib/reports/paginas";
import { crearAsiento, lineasVentaPagos, lineasVentaCOGS, lineasNotaCredito, lineasNotaCreditoCOGS, lineasCompra, lineasPagoProveedor, lineasLiquidacionCanal } from "@/lib/contabilidad/generador-asientos";
import { extraerIva, netoDesdeBruto } from "@/lib/tax";
import { getAdminStatus, requireStoreAdmin } from "@/lib/admin-check";
import { logAudit, getRequestMetadata, withErrorLogging } from "@/lib/audit";
import { fechaNegocioDeTimestamp, hoyNegocioISO } from "@/lib/dates";

type VentaFila = { id: string; created_at: string; total: number; metodo_pago: string; numero_comprobante: string };
type NotaFila = { id: string; created_at: string; monto_total: number; tipo_reembolso: string; numero_nc: string };
type OrdenFila = { id: string; created_at: string; subtotal: number | null; impuesto: number | null; total: number | null; numero: string };
type PagoFila = { id: string; monto: number; metodo_pago: string | null; updated_at: string | null; created_at: string | null; proveedores: { nombre: string } | null };
type LiquidacionFila = { id: string; canal_id: string; periodo_desde: string; periodo_hasta: string; monto_bruto: number; comision: number; referencia: string | null; created_at: string };

// Todas las filas o un error. El backfill crea lo que NO encuentra: con una
// lista cortada a 1.000 filas (o un error leído como lista vacía) duplicaría
// asientos que ya existen.
async function leerTodo<T>(que: string, pagina: Parameters<typeof leerPaginas<T>>[0]): Promise<T[]> {
  const { data, error } = await leerPaginas<T>(pagina);
  if (error || !data) {
    throw new Error(`[backfill] No se pudo leer ${que}: ${(error as { message?: string } | null)?.message ?? "sin datos"}`);
  }
  return data;
}

export const POST = withErrorLogging(async (req: NextRequest) => {
  const ctx = await getStoreId();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { storeId: store_id } = ctx;
  const supabase = createServiceClient();

  const { sessionClaims } = await auth();
  const admin = getAdminStatus(sessionClaims);
  try {
    requireStoreAdmin(admin, store_id);
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Asientos existentes de un tipo: referencia_id → id del asiento.
  const conAsiento = async (tipo: string, filtro?: { prefijo: string; incluir: boolean }) => {
    const filas = await leerTodo<{ id: string; referencia_id: string | null }>(`los asientos ${tipo}`, (a, b) => {
      let query = supabase
        .from("journal_entries")
        .select("id, referencia_id")
        .eq("store_id", store_id)
        .eq("tipo_movimiento", tipo);
      if (filtro) {
        query = filtro.incluir
          ? query.ilike("descripcion", filtro.prefijo)
          : query.not("descripcion", "ilike", filtro.prefijo);
      }
      return query.order("numero_asiento").range(a, b);
    });
    return new Map(filas.map((f) => [f.referencia_id, f.id]));
  };

  const creados: string[] = [];
  const errores: string[] = [];

  // ── Ventas sin asiento contable ──────────────────────────────────────────
  // NOTA: cada venta genera DOS asientos VENTA (ingreso + COGS), ambos con
  // tipo_movimiento="VENTA". La consulta debe filtrar SOLO los de ingreso
  // (descripcion empieza con "Venta") para no saltarse ventas cuyo asiento
  // de COGS existe pero el de ingreso falló.
  //
  // Excluye ventas anuladas: una venta 'anulada' que perdió su asiento de
  // ingreso original NO debe recibir uno nuevo — no hay ingreso que reconocer
  // para una venta sin efecto económico vigente, y crearlo generaría un
  // ingreso fantasma que el Estado de Resultado no debe contar (mismo
  // principio que 685f07a: ventas anuladas fuera de ingresos).
  const ventasBackfill = await leerTodo<VentaFila>("las ventas", (a, b) =>
    supabase
      .from("ventas")
      .select("id, created_at, total, metodo_pago, numero_comprobante")
      .eq("store_id", store_id)
      .neq("estado", "anulada")
      .order("created_at", { ascending: true })
      .order("id")
      .range(a, b)
  );

  const ventasConIngreso = await conAsiento("VENTA", { prefijo: "COGS%", incluir: false });
  const ventasConCogs = await conAsiento("VENTA", { prefijo: "COGS%", incluir: true });

  for (const venta of ventasBackfill) {
    if (ventasConIngreso.has(venta.id) && ventasConCogs.has(venta.id)) continue;

    const total = Number(venta.total);
    const iva = extraerIva(total);
    const montoNeto = total - iva;

    // Fetch client name for description
    const { data: ventaDetalle } = await supabase
      .from("ventas")
      .select("clientes!inner(nombre)")
      .eq("id", venta.id)
      .maybeSingle();
    const ventaCliente = ventaDetalle?.clientes as unknown as { nombre: string } | null;

    if (!ventasConIngreso.has(venta.id)) {
      if (total === 0) {
        errores.push(`VENTA (ingreso):${venta.numero_comprobante} — monto cero`);
      } else {
        // Una línea de cobro por pago (pago mixto), igual que el asiento
        // original. Si los pagos no suman el total (o no hay), se asume un
        // solo pago por el total con ventas.metodo_pago, como antes.
        const { data: pagosVenta } = await supabase
          .from("pagos")
          .select("metodo, monto")
          .eq("venta_id", venta.id)
          .eq("store_id", store_id);
        const pagos = (pagosVenta ?? []).map((p) => ({ metodo: p.metodo as string, monto: Math.round(Number(p.monto)) }));
        const pagosCuadran = pagos.length > 0 && pagos.reduce((s, p) => s + p.monto, 0) === total;

        const id = await crearAsiento({
          storeId: store_id,
          fecha: fechaNegocioDeTimestamp(venta.created_at),
          tipoMovimiento: "VENTA",
          referenciaId: venta.id,
          referenciaNomero: venta.numero_comprobante,
          descripcion: `Venta ${venta.metodo_pago}${ventaCliente?.nombre ? ` a ${ventaCliente.nombre}` : ""}`,
          lineas: lineasVentaPagos({
            pagos: pagosCuadran ? pagos : [{ metodo: venta.metodo_pago, monto: total }],
            montoNeto,
            iva,
          }),
          creadoPor: "backfill",
        });

        if (id) creados.push(`VENTA (ingreso):${venta.numero_comprobante}`);
        else errores.push(`VENTA (ingreso):${venta.numero_comprobante} — error al crear asiento contable`);
      }
    }

    // También backfill asiento COGS faltante
    if (!ventasConCogs.has(venta.id)) {
      const costoTotalVenta = await calcularCostoTotalVenta(venta.id);
      if (costoTotalVenta > 0) {
        const id = await crearAsiento({
          storeId: store_id,
          fecha: fechaNegocioDeTimestamp(venta.created_at),
          tipoMovimiento: "VENTA",
          referenciaId: venta.id,
          referenciaNomero: venta.numero_comprobante,
          descripcion: `COGS venta${ventaCliente?.nombre ? ` a ${ventaCliente.nombre}` : ""} — costo mercancía`,
          lineas: lineasVentaCOGS(costoTotalVenta),
          creadoPor: "backfill",
        });

        if (id) creados.push(`VENTA (COGS):${venta.numero_comprobante}`);
        else errores.push(`VENTA (COGS):${venta.numero_comprobante} — error al crear asiento contable`);
      }
    }
  }

  // ── Notas de crédito sin asiento ─────────────────────────────────────────
  // Igual que VENTA arriba: cada NC puede generar DOS asientos NOTA_CREDITO
  // (reverso de ingreso + reverso de COGS), así que se detectan por separado
  // filtrando la descripción — si no, una NC con solo el asiento de ingreso
  // (el caso que este backfill existe para arreglar) nunca recibiría el de COGS.
  const notas = await leerTodo<NotaFila>("las notas de crédito", (a, b) =>
    supabase
      .from("notas_credito")
      .select("id, created_at, monto_total, tipo_reembolso, numero_nc")
      .eq("store_id", store_id)
      .order("created_at", { ascending: true })
      .order("id")
      .range(a, b)
  );

  const ncConIngreso = await conAsiento("NOTA_CREDITO", { prefijo: "Reverso COGS%", incluir: false });
  const ncConCogs = await conAsiento("NOTA_CREDITO", { prefijo: "Reverso COGS%", incluir: true });

  for (const nc of notas) {
    if (ncConIngreso.has(nc.id) && ncConCogs.has(nc.id)) continue;

    // Fetch client name for description
    const { data: ncDetalle } = await supabase
      .from("notas_credito")
      .select("ventas!inner(clientes!inner(nombre))")
      .eq("id", nc.id)
      .maybeSingle();
    const ncVenta = ncDetalle?.ventas as unknown as { clientes: { nombre: string } } | null;
    const ncCliente = ncVenta?.clientes?.nombre;

    if (!ncConIngreso.has(nc.id)) {
      const montoNc = Number(nc.monto_total);
      if (montoNc === 0) {
        errores.push(`NC (ingreso):${nc.numero_nc} — monto cero`);
      } else {
        const id = await crearAsiento({
          storeId: store_id,
          fecha: fechaNegocioDeTimestamp(nc.created_at),
          tipoMovimiento: "NOTA_CREDITO",
          referenciaId: nc.id,
          referenciaNomero: nc.numero_nc,
          descripcion: `Devolución${ncCliente ? ` a ${ncCliente}` : ""}`,
          lineas: lineasNotaCredito({ monto: montoNc, tipoReembolso: nc.tipo_reembolso }),
          creadoPor: "backfill",
        });

        if (id) creados.push(`NC (ingreso):${nc.numero_nc}`);
        else errores.push(`NC (ingreso):${nc.numero_nc} — error al crear asiento contable`);
      }
    }

    if (!ncConCogs.has(nc.id)) {
      const costoTotalNc = await calcularCostoTotalNc(nc.id);
      if (costoTotalNc > 0) {
        const id = await crearAsiento({
          storeId: store_id,
          fecha: fechaNegocioDeTimestamp(nc.created_at),
          tipoMovimiento: "NOTA_CREDITO",
          referenciaId: nc.id,
          referenciaNomero: nc.numero_nc,
          descripcion: `Reverso COGS devolución${ncCliente ? ` a ${ncCliente}` : ""}`,
          lineas: lineasNotaCreditoCOGS(costoTotalNc),
          creadoPor: "backfill",
        });

        if (id) creados.push(`NC (COGS):${nc.numero_nc}`);
        else errores.push(`NC (COGS):${nc.numero_nc} — error al crear asiento contable`);
      }
    }
  }

  // ── Órdenes de compra sin asiento ────────────────────────────────────────
  // Solo procesa OC recibidas: el precio se define al recibir la mercadería
  // del proveedor. Las OC 'pendiente'/'enviada' aún no tienen precio definido
  // (subtotal=null), y 'cancelada' nunca se recibió. Sin este filtro, todas
  // aparecían como error "precio no definido" — ruido/falsa alarma para el
  // usuario (ticket Trello 6a5e9533c7978fcb117449d7).
  const ordenes = await leerTodo<OrdenFila>("las órdenes de compra", (a, b) =>
    supabase
      .from("ordenes_compra")
      .select("id, created_at, subtotal, impuesto, total, numero")
      .eq("store_id", store_id)
      .eq("estado", "recibida")
      .order("created_at", { ascending: true })
      .order("id")
      .range(a, b)
  );

  const comprasConAsiento = await conAsiento("COMPRA");

  for (const orden of ordenes) {
    if (comprasConAsiento.has(orden.id)) continue;

    // Fetch supplier name for description
    const { data: ocDetalle } = await supabase
      .from("ordenes_compra")
      .select("proveedores!inner(nombre)")
      .eq("id", orden.id)
      .maybeSingle();
    const ocProveedor = ocDetalle?.proveedores as unknown as { nombre: string } | null;

    const subtotal = Number(orden.subtotal);
    const total = Number(orden.total);

    if (subtotal <= 0 || total <= 0) {
      errores.push(`COMPRA:${orden.numero} — precio no definido`);
    } else {
      const id = await crearAsiento({
        storeId: store_id,
        fecha: fechaNegocioDeTimestamp(orden.created_at),
        tipoMovimiento: "COMPRA",
        referenciaId: orden.id,
        referenciaNomero: orden.numero,
        descripcion: `Compra a ${ocProveedor?.nombre ?? "proveedor"}`,
        lineas: lineasCompra({ montoNeto: subtotal, iva: Number(orden.impuesto), total }),
        creadoPor: "backfill",
      });

      if (id) creados.push(`COMPRA:${orden.numero}`);
      else errores.push(`COMPRA:${orden.numero} — error al crear asiento contable`);
    }
  }

  // ── Pagos a proveedor sin asiento ────────────────────────────────────────
  // El asiento PAGO_PROVEEDOR se creaba fire-and-forget hasta d2f3750 y podía
  // perderse en serverless. Fecha = updated_at, la misma que usa
  // PATCH /api/cuentas-pagar (una cuenta pagada ya no se modifica: 409).
  const pagos = await leerTodo<PagoFila>("los pagos a proveedor", (a, b) =>
    supabase
      .from("cuentas_pagar")
      .select("id, monto, metodo_pago, updated_at, created_at, proveedores(nombre)")
      .eq("store_id", store_id)
      .eq("estado", "pagada")
      .order("updated_at", { ascending: true })
      .order("id")
      .range(a, b) as unknown as PromiseLike<{ data: PagoFila[] | null; error: unknown }>
  );

  const pagosConAsiento = await conAsiento("PAGO_PROVEEDOR");

  for (const pago of pagos) {
    if (pagosConAsiento.has(pago.id)) continue;

    const monto = Number(pago.monto);
    const proveedor = pago.proveedores?.nombre;
    const etiqueta = `PAGO_PROVEEDOR:${proveedor ?? "proveedor"} $${monto.toLocaleString("es-CL")}`;
    const marca = pago.updated_at ?? pago.created_at;
    const fecha = marca ? fechaNegocioDeTimestamp(marca) : hoyNegocioISO();

    const id = await crearAsiento({
      storeId: store_id,
      fecha,
      tipoMovimiento: "PAGO_PROVEEDOR",
      referenciaId: pago.id,
      descripcion: `Pago${proveedor ? ` a ${proveedor}` : ""} — $${monto.toLocaleString("es-CL")}`,
      lineas: lineasPagoProveedor(monto, pago.metodo_pago ?? undefined),
      creadoPor: "backfill",
    });

    if (id) creados.push(etiqueta);
    else errores.push(`${etiqueta} — error al crear asiento contable`);
  }

  // ── Liquidaciones de canal sin asiento ───────────────────────────────────
  // POST /api/canales/liquidacion borra la liquidación si su asiento falla, así
  // que una sin journal_entry_id es (a) asiento creado pero vínculo fallido →
  // solo se vincula, sin duplicar; o (b) una fila cargada por otro medio → se
  // crea el asiento. La fecha de depósito no se persiste: se usa created_at
  // (el registro se hace al recibir el depósito).
  const liquidaciones = await leerTodo<LiquidacionFila>("las liquidaciones de canal", (a, b) =>
    supabase
      .from("canal_liquidaciones")
      .select("id, canal_id, periodo_desde, periodo_hasta, monto_bruto, comision, referencia, created_at")
      .eq("store_id", store_id)
      .is("journal_entry_id", null)
      .order("created_at", { ascending: true })
      .order("id")
      .range(a, b)
  );

  const asientoPorLiq = await conAsiento("LIQUIDACION_CANAL");

  for (const liq of liquidaciones) {
    const etiqueta = `LIQUIDACION_CANAL:${liq.canal_id} ${liq.periodo_desde}/${liq.periodo_hasta}`;
    let asientoId = asientoPorLiq.get(liq.id) ?? null;
    const existente = asientoId !== null;

    if (!asientoId) {
      // lineasLiquidacionCanal lanza con un canal sin cuenta por cobrar.
      asientoId = await (async () =>
        crearAsiento({
          storeId: store_id,
          fecha: fechaNegocioDeTimestamp(liq.created_at),
          tipoMovimiento: "LIQUIDACION_CANAL",
          canal: liq.canal_id,
          referenciaId: liq.id,
          referenciaNomero: liq.referencia || `${liq.periodo_desde}/${liq.periodo_hasta}`,
          descripcion: `Liquidación ${liq.canal_id} ${liq.periodo_desde} al ${liq.periodo_hasta}`,
          lineas: lineasLiquidacionCanal({ canal: liq.canal_id, montoBruto: Number(liq.monto_bruto), comision: Number(liq.comision) }),
          creadoPor: "backfill",
        }))().catch(() => null);
      if (!asientoId) {
        errores.push(`${etiqueta} — error al crear asiento contable`);
        continue;
      }
    }

    const { error: errVinculo } = await supabase
      .from("canal_liquidaciones")
      .update({ journal_entry_id: asientoId })
      .eq("id", liq.id)
      .eq("store_id", store_id);

    if (errVinculo) errores.push(`${etiqueta} — asiento ${asientoId} creado pero sin vincular`);
    else creados.push(existente ? `${etiqueta} (asiento existente vinculado)` : etiqueta);
  }

  const { ipAddress, userAgent } = getRequestMetadata(req);
  logAudit({
    storeId: store_id,
    userId: ctx.userId,
    action: "BACKFILL",
    entityType: "journal_entries",
    changeDescription: `${creados.length} creados, ${errores.length} errores`,
    ipAddress,
    userAgent,
  }).catch(() => {});

  return NextResponse.json({
    ok: true,
    creados: creados.length,
    errores: errores.length,
    detalle_creados: creados,
    detalle_errores: errores,
  }, { status: 200 });
}, { endpoint: "POST /api/contabilidad/backfill" });

async function calcularCostoTotalVenta(ventaId: string): Promise<number> {
  const supabase = createServiceClient();
  const { data: items } = await supabase
    .from("venta_items")
    .select("cantidad, es_granel, productos!inner(costo, peso_gramos)")
    .eq("venta_id", ventaId);

  if (!items) return 0;

  // Neto en pesos enteros, como el asiento que crea POST /api/ventas
  // (productos.costo es con IVA).
  return netoDesdeBruto(
    items.reduce((sum, item) => sum + costoLinea(item.cantidad, item.es_granel, item.productos as unknown as ProductoCosto), 0)
  );
}

// Costo a revertir por una nota de crédito: solo los ítems con
// restituir_stock=true (mismo criterio que anular_venta_tx, migración 053,
// y la ruta POST /api/notas-credito).
async function calcularCostoTotalNc(ncId: string): Promise<number> {
  const supabase = createServiceClient();
  const { data: items } = await supabase
    .from("nota_credito_items")
    .select("cantidad_devuelta, restituir_stock, productos!inner(costo, peso_gramos), venta_items!inner(es_granel)")
    .eq("nota_credito_id", ncId)
    .eq("restituir_stock", true);

  if (!items) return 0;

  return netoDesdeBruto(
    items.reduce((sum, item) => {
      const { es_granel } = item.venta_items as unknown as { es_granel: boolean };
      return sum + costoLinea(item.cantidad_devuelta, es_granel, item.productos as unknown as ProductoCosto);
    }, 0)
  );
}
