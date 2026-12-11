import { createServiceClient } from "@/lib/supabase";
import { costoLinea, type ProductoCosto } from "@/lib/granel";
import { netoDesdeBruto } from "@/lib/tax";
import { inicioDiaNegocio, sumarDiasISO } from "@/lib/dates";
import { leerPaginas, leerPorIds } from "@/lib/reports/paginas";
import { leerLineas, SIN_VENDEDOR, type FiltroVendedor } from "./lecturas";
import { CUENTAS } from "./types";

const INGRESOS_CODIGOS = [CUENTAS.VENTAS.codigo];
const DEVOLUCIONES_CODIGOS = [CUENTAS.DEVOLUCIONES.codigo];
const COGS_CODIGOS = [CUENTAS.COGS.codigo];

type ItemConCosto = { cantidad: number; es_granel: boolean; productos: ProductoCosto | null };
type DevueltoConCosto = { cantidad_devuelta: number; productos: ProductoCosto | null; venta_items: { es_granel: boolean } };

// leerPaginas entrega el error de Supabase como unknown.
const mensaje = (error: unknown) => (error as { message?: string } | null)?.message ?? String(error);

// Días [desde, hasta] de Chile como rango [inicio, fin) sobre created_at.
// Comparar created_at con la fecha sola (<= "2026-11-30") dejaba fuera todo el
// último día del período, que los asientos sí incluyen.
export function rangoPeriodo(desde: string, hasta: string) {
  return {
    inicio: inicioDiaNegocio(desde).toISOString(),
    fin: inicioDiaNegocio(sumarDiasISO(hasta, 1)).toISOString(),
  };
}

export interface DatosEstadoResultado {
  ventaProductos: number;
  devoluciones: number;
  costoVenta: number;
}

// COGS real del período desde las ventas activas (ground truth), sin depender
// de los asientos contables. Antes (commit 2439f2b) consultaba
// venta_item_lotes.costo_unitario, columna que NO existe en el schema real
// (venta_item_lotes solo tiene id, venta_item_id, lote_id, cantidad,
// created_at; verificado contra information_schema.columns en producción) —
// la query fallaba en silencio (el resultado desestructuraba solo `data`,
// descartando `error`) y siempre devolvía 0, cayendo al fallback de
// journal_detail (ticket Trello 6a77e779e5698ef7e7e3afda). Ese fallback SÍ
// requiere que el asiento COGS tenga sus líneas de journal_detail — un
// asiento "huérfano" (journal_entries sin journal_detail, ver crearAsiento())
// sería invisible para él, pero esto es un riesgo teórico documentado en
// crearAsiento(), no una causa confirmada: al revisar este ticket no se
// encontró ningún asiento huérfano en producción (los citados en commits
// previos de este fix, #38/#201/#209, tienen su journal_detail completo). La
// causa raíz confirmada es únicamente la columna inexistente arriba.
//
// Fuente de costo: productos.costo, la misma que usa POST /api/ventas
// (costoMap) y el backfill (calcularCostoTotalVenta). Se netea el costo de
// las notas de crédito con restituir_stock=true creadas en el período, porque
// su asiento reverso acredita COGS (lineasNotaCreditoCOGS) — sin esta resta,
// una devolución que devolvió mercadería a inventario seguiría sumando su
// costo como gasto del período.
//
// El netting excluye NCs cuya VENTA esté anulada (join con ventas), no por
// estado de la NC: anular_venta_tx solo marca 'anulada' las NCs que estaban
// 'activa'; una NC 'usada' (consumida como pago de otra venta) queda 'usada'
// aunque su venta se anule después. Sin el filtro por venta, una venta
// anulada se excluye del COGS (arriba, neq estado anulada) pero su NC
// seguiría restando costo — COGS negativo espurio. El journal netea a 0 por
// el reverso de anulación (lineasAnulacionCOGS sobre el pendiente), así que
// el ground truth debe excluir ambos lados de la misma venta anulada.
export async function calcularCostoVentaActual(
  supabase: ReturnType<typeof createServiceClient>,
  store_id: string,
  desde: string,
  hasta: string,
  vendedor?: string | null
): Promise<number> {
  // Observabilidad §20.5: un fallo de query aquí degrada SILENCIOSO (data →
  // null → COGS 0 → fallback a journal_detail sin señal). Se loguea el error
  // para que una regresión de ground truth no quede invisible, sin cambiar el
  // comportamiento: el reporte sigue cayendo al fallback en vez de romper.
  const { inicio, fin } = rangoPeriodo(desde, hasta);
  const { data: ventas, error: errVentas } = await leerPaginas<{ id: string }>((a, b) => {
    let q = supabase
      .from("ventas")
      .select("id")
      .eq("store_id", store_id)
      .neq("estado", "anulada")
      .gte("created_at", inicio)
      .lt("created_at", fin);
    if (vendedor) q = vendedor === SIN_VENDEDOR ? q.is("worker_clerk_id", null) : q.eq("worker_clerk_id", vendedor);
    return q.order("created_at").order("id").range(a, b);
  });
  if (errVentas) console.error("[contabilidad] Error consultando ventas para COGS ground truth:", mensaje(errVentas));

  const ventaIds = (ventas ?? []).map((v) => v.id);
  if (ventaIds.length === 0) return 0;

  const { data: items, error: errItems } = await leerPorIds<ItemConCosto>(ventaIds, (lote, a, b) =>
    supabase
      .from("venta_items")
      .select("cantidad, es_granel, productos!inner(costo, peso_gramos)")
      .in("venta_id", lote)
      .order("id")
      .range(a, b) as unknown as PromiseLike<{ data: ItemConCosto[] | null; error: unknown }>
  );
  if (errItems) console.error("[contabilidad] Error consultando venta_items para COGS ground truth:", mensaje(errItems));

  const costoVentas = (items ?? []).reduce((sum, item) => sum + costoLinea(item.cantidad, item.es_granel, item.productos), 0);

  const { data: notas, error: errNotas } = await leerPaginas<{ id: string }>((a, b) => {
    let q = supabase
      .from("notas_credito")
      .select("id, ventas!inner(estado, worker_clerk_id)")
      .eq("store_id", store_id)
      .neq("ventas.estado", "anulada")
      .gte("created_at", inicio)
      .lt("created_at", fin);
    // La devolución se atribuye al vendedor de la venta (como en /vendedores).
    if (vendedor) q = vendedor === SIN_VENDEDOR ? q.is("ventas.worker_clerk_id", null) : q.eq("ventas.worker_clerk_id", vendedor);
    return q.order("created_at").order("id").range(a, b);
  });
  if (errNotas) console.error("[contabilidad] Error consultando notas_credito para COGS ground truth:", mensaje(errNotas));

  const notaIds = (notas ?? []).map((n) => n.id);
  // productos.costo es con IVA; las ventas del informe son netas.
  if (notaIds.length === 0) return netoDesdeBruto(costoVentas);

  const { data: ncItems, error: errNcItems } = await leerPorIds<DevueltoConCosto>(notaIds, (lote, a, b) =>
    supabase
      .from("nota_credito_items")
      .select("cantidad_devuelta, productos!inner(costo, peso_gramos), venta_items!inner(es_granel)")
      .in("nota_credito_id", lote)
      .eq("restituir_stock", true)
      .order("id")
      .range(a, b) as unknown as PromiseLike<{ data: DevueltoConCosto[] | null; error: unknown }>
  );
  if (errNcItems) console.error("[contabilidad] Error consultando nota_credito_items para COGS ground truth:", mensaje(errNcItems));

  const costoDevuelto = (ncItems ?? []).reduce(
    (sum, item) => sum + costoLinea(item.cantidad_devuelta, item.venta_items.es_granel, item.productos),
    0
  );

  // Sin clamp a 0: el netting del fallback de journal_detail tampoco clampea
  // (cogsDebits - cogsCredits puede ser negativo en períodos donde las
  // devoluciones superan a las ventas). Forzar 0 aquí ocultaría ese efecto y
  // además dispararía el fallback por el chequeo costoVenta === 0.
  return netoDesdeBruto(costoVentas) - netoDesdeBruto(costoDevuelto);
}

// Datos compartidos por el reporte JSON (estado-resultado/route.ts), el PDF
// (pdf/route.ts) y el Excel (excel/route.ts). Extraído a lib porque las tres
// rutas duplicaban inline la misma lógica — el COGS ground truth roto se
// propagó a las tres (la de Excel además usaba códigos de cuenta hardcodeados
// "5.1.01"/"4.1.01"/"4.1.02" que no coinciden con los reales "510101" etc.,
// así que su fallback de journal_detail nunca matcheaba nada).
export async function calcularDatosEstadoResultado(
  supabase: ReturnType<typeof createServiceClient>,
  store_id: string,
  desde: string,
  hasta: string,
  filtro?: FiltroVendedor | null
): Promise<DatosEstadoResultado> {
  let costoVenta = await calcularCostoVentaActual(supabase, store_id, desde, hasta, filtro?.id);

  // Sin las líneas no hay ingresos que informar: se lanza (el endpoint responde
  // 500) en vez de mostrar $0 como si no hubiera ventas.
  const { data: lineas, error } = await leerLineas(supabase, store_id, desde, hasta);
  if (error || !lineas) {
    throw new Error(`[contabilidad] No se pudieron leer los asientos del período: ${mensaje(error)}`);
  }
  const detalles = filtro ? lineas.filter((l) => filtro.incluye(l.journal_entries)) : lineas;

  let ventaProductos = 0;
  let devoluciones = 0;

  if (detalles.length > 0) {
    const sumCuenta = (codigos: string[], campo: "debito" | "credito") =>
      detalles
        .filter((d) => codigos.includes(d.cuenta_codigo))
        .reduce((s, d) => s + Number(d[campo] ?? 0), 0);

    // VENTAS neto: créditos (venta) - débitos (anulación). La anulación
    // invierte el asiento original debitando VENTAS; sin esta resta el
    // estado de resultado mostraría ingresos de ventas ya anuladas.
    const ventaCredits = sumCuenta(INGRESOS_CODIGOS, "credito");
    const ventaDebits = sumCuenta(INGRESOS_CODIGOS, "debito");
    ventaProductos = ventaCredits - ventaDebits;
    devoluciones = sumCuenta(DEVOLUCIONES_CODIGOS, "debito");

    // Fallback: si no hay ventas reales, usar COGS desde asientos contables.
    // También neto: débitos (COGS original) - créditos (reverso COGS por
    // anulación/devolución).
    if (costoVenta === 0) {
      const cogsDebits = sumCuenta(COGS_CODIGOS, "debito");
      const cogsCredits = sumCuenta(COGS_CODIGOS, "credito");
      costoVenta = cogsDebits - cogsCredits;
    }
  }

  return { ventaProductos, devoluciones, costoVenta };
}
