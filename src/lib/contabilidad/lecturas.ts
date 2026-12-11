import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase";
import { leerPaginas } from "@/lib/reports/paginas";

type SupabaseClient = ReturnType<typeof createServiceClient>;

// Lecturas del libro contable para los informes. Antes se pedían las líneas con
// .in("journal_entry_id", <todos los asientos del período>): los ids viajan en
// la URL y entre 500 y 700 la API responde 400, así que un mes con unas 300
// ventas (2 asientos por venta) mostraba ingresos en $0. Aquí el período se
// filtra por el asiento padre (journal_detail no tiene store_id) y se leen
// todas las páginas.

export interface Asiento {
  id: string;
  numero_asiento: number;
  fecha: string;
  tipo_movimiento: string;
  canal: string | null;
  referencia_id: string | null;
  referencia_numero: string;
  descripcion: string;
  total_debito: number;
  total_credito: number;
  esta_balanceado: boolean;
}

export interface LineaLibro {
  journal_entry_id: string;
  numero_linea: number;
  cuenta_codigo: string;
  cuenta_nombre: string;
  cuenta_tipo: string | null;
  debito: number;
  credito: number;
  descripcion_linea?: string;
  journal_entries: RefAsiento;
}

export function leerAsientos(
  supabase: SupabaseClient,
  storeId: string,
  desde: string,
  hasta: string,
  canal?: string | null
) {
  return leerPaginas<Asiento>((a, b) => {
    let query = supabase
      .from("journal_entries")
      .select("id, numero_asiento, fecha, tipo_movimiento, canal, referencia_id, referencia_numero, descripcion, total_debito, total_credito, esta_balanceado")
      .eq("store_id", storeId)
      .gte("fecha", desde)
      .lte("fecha", hasta);
    if (canal) query = query.eq("canal", canal);
    return query.order("numero_asiento", { ascending: true }).range(a, b);
  });
}

// El orden por created_at deja al final las líneas que se inserten mientras se
// leen las páginas; id desempata.
export function leerLineas(supabase: SupabaseClient, storeId: string, desde: string, hasta: string) {
  return leerPaginas<LineaLibro>((a, b) =>
    supabase
      .from("journal_detail")
      .select("journal_entry_id, numero_linea, cuenta_codigo, cuenta_nombre, cuenta_tipo, debito, credito, descripcion_linea, journal_entries!inner(store_id, tipo_movimiento, referencia_id)")
      .eq("journal_entries.store_id", storeId)
      .gte("journal_entries.fecha", desde)
      .lte("journal_entries.fecha", hasta)
      .order("created_at")
      .order("id")
      // Sin tipos generados, supabase-js tipa el padre embebido como arreglo;
      // PostgREST lo entrega como objeto (relación muchos-a-uno).
      .range(a, b) as unknown as PromiseLike<{ data: LineaLibro[] | null; error: unknown }>
  );
}

// Líneas de cada asiento, en el orden en que se registraron.
export function agruparLineas(lineas: LineaLibro[]): Map<string, LineaLibro[]> {
  const porAsiento = new Map<string, LineaLibro[]>();
  for (const linea of lineas) {
    const grupo = porAsiento.get(linea.journal_entry_id);
    if (grupo) grupo.push(linea);
    else porAsiento.set(linea.journal_entry_id, [linea]);
  }
  for (const grupo of porAsiento.values()) grupo.sort((x, y) => x.numero_linea - y.numero_linea);
  return porAsiento;
}

// ── Filtro por vendedor (?vendedor=<clerk_id> | sin-vendedor) ────────────────
// Un asiento es de un vendedor si viene de una de sus ventas (VENTA y
// ANULACION_VENTA apuntan a la venta) o de una devolución de esas ventas
// (NOTA_CREDITO apunta a la nota; se atribuye al vendedor de la venta, igual
// que en /vendedores). Compras, pagos, aportes, ajustes y cierres no son de
// ningún vendedor: con el filtro puesto quedan fuera.

export const SIN_VENDEDOR = "sin-vendedor";

type RefAsiento = { tipo_movimiento: string | null; referencia_id: string | null };

export interface FiltroVendedor {
  /** clerk_id del vendedor o SIN_VENDEDOR. */
  id: string;
  nombre: string;
  incluye: (asiento: RefAsiento) => boolean;
}

// null = sin filtro (todos). Responde 400 si el parámetro no tiene forma de
// clerk_id y 404 si el vendedor no es de esta tienda.
export async function leerFiltroVendedor(
  supabase: SupabaseClient,
  storeId: string,
  vendedor: string | null
): Promise<FiltroVendedor | null | NextResponse> {
  if (!vendedor) return null;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(vendedor)) {
    return NextResponse.json({ error: "Vendedor inválido" }, { status: 400 });
  }
  const sinVendedor = vendedor === SIN_VENDEDOR;

  let nombre = "Sin vendedor";
  if (!sinVendedor) {
    const { data: usuario, error } = await supabase
      .from("clerk_users")
      .select("nombre, email")
      .eq("store_id", storeId)
      .eq("clerk_id", vendedor)
      .maybeSingle();
    if (error) throw new Error(`[contabilidad] No se pudo leer el vendedor: ${error.message}`);
    if (!usuario) return NextResponse.json({ error: "Vendedor no encontrado" }, { status: 404 });
    nombre = usuario.nombre?.trim() || usuario.email || vendedor;
  }

  const [ventas, notas] = await Promise.all([
    leerPaginas<{ id: string }>((a, b) => {
      const q = supabase.from("ventas").select("id").eq("store_id", storeId);
      return (sinVendedor ? q.is("worker_clerk_id", null) : q.eq("worker_clerk_id", vendedor)).order("id").range(a, b);
    }),
    leerPaginas<{ id: string }>((a, b) => {
      const q = supabase.from("notas_credito").select("id, ventas!inner(worker_clerk_id)").eq("store_id", storeId);
      return (sinVendedor ? q.is("ventas.worker_clerk_id", null) : q.eq("ventas.worker_clerk_id", vendedor))
        .order("id")
        .range(a, b);
    }),
  ]);
  if (!ventas.data || !notas.data) throw new Error("[contabilidad] No se pudieron leer las ventas del vendedor");

  const ventaIds = new Set(ventas.data.map((v) => v.id));
  const notaIds = new Set(notas.data.map((n) => n.id));

  return {
    id: vendedor,
    nombre,
    incluye: ({ tipo_movimiento, referencia_id }) => {
      if (!referencia_id) return false;
      if (tipo_movimiento === "VENTA" || tipo_movimiento === "ANULACION_VENTA") return ventaIds.has(referencia_id);
      if (tipo_movimiento === "NOTA_CREDITO") return notaIds.has(referencia_id);
      return false;
    },
  };
}
