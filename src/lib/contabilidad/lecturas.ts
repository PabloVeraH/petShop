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
      .select("id, numero_asiento, fecha, tipo_movimiento, canal, referencia_numero, descripcion, total_debito, total_credito, esta_balanceado")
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
      .select("journal_entry_id, numero_linea, cuenta_codigo, cuenta_nombre, cuenta_tipo, debito, credito, descripcion_linea, journal_entries!inner(store_id)")
      .eq("journal_entries.store_id", storeId)
      .gte("journal_entries.fecha", desde)
      .lte("journal_entries.fecha", hasta)
      .order("created_at")
      .order("id")
      .range(a, b)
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
