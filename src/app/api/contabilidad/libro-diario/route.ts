import { exigirStoreAdmin } from "@/lib/admin-check";
import { getStoreId } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase";
import { agruparLineas, leerAsientos, leerFiltroVendedor, leerLineas } from "@/lib/contabilidad/lecturas";
import { withErrorLogging } from "@/lib/audit";
import { anioMesNegocio, hoyNegocioISO } from "@/lib/dates";

export const GET = withErrorLogging(async (req: NextRequest) => {
  const ctx = await getStoreId();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { storeId: store_id } = ctx;
  // Solo storeAdmin/systemAdmin de esta tienda (el storeWorker queda fuera).
  const denegado = await exigirStoreAdmin(store_id);
  if (denegado) return denegado;
  const supabase = createServiceClient();

  const filtro = await leerFiltroVendedor(supabase, store_id, req.nextUrl.searchParams.get("vendedor"));
  if (filtro instanceof NextResponse) return filtro;

  const mes = req.nextUrl.searchParams.get("mes");
  const año = req.nextUrl.searchParams.get("año") ?? String(anioMesNegocio().anio);
  const fecha_unica = req.nextUrl.searchParams.get("fecha");
  const canal = req.nextUrl.searchParams.get("canal");

  let desde: string;
  let hasta: string;
  let periodo: string;

  if (fecha_unica) {
    desde = hasta = fecha_unica;
    periodo = new Date(fecha_unica + "T12:00:00").toLocaleDateString("es-CL", {
      weekday: "long", year: "numeric", month: "long", day: "numeric",
    });
  } else if (mes) {
    const m = mes.padStart(2, "0");
    const lastDay = new Date(Number(año), Number(mes), 0).getDate();
    desde = `${año}-${m}-01`;
    hasta = `${año}-${m}-${lastDay}`;
    periodo = new Date(Number(año), Number(mes) - 1, 1).toLocaleString("es-CL", {
      month: "long", year: "numeric",
    });
  } else {
    desde = `${año}-01-01`;
    hasta = `${año}-12-31`;
    periodo = año;
  }

  const { data: store } = await supabase
    .from("stores")
    .select("name, rut")
    .eq("id", store_id)
    .single();

  const [{ data: entries, error: errAsientos }, { data: lineas, error: errLineas }] = await Promise.all([
    leerAsientos(supabase, store_id, desde, hasta, canal),
    leerLineas(supabase, store_id, desde, hasta),
  ]);

  if (errAsientos || errLineas) return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });

  const lineasPorAsiento = agruparLineas(lineas ?? []);
  const asientos = (entries ?? []).filter((e) => !filtro || filtro.incluye(e)).map((e) => ({ ...e, detalles: lineasPorAsiento.get(e.id) ?? [] }));

  const totalDebitos = asientos.reduce((s, e) => s + Number(e.total_debito), 0);
  const totalCreditos = asientos.reduce((s, e) => s + Number(e.total_credito), 0);

  return NextResponse.json({
    periodo,
    desde,
    hasta,
    fecha_elaboracion: hoyNegocioISO(),
    empresa: {
      nombre: store?.name ?? "",
      rut: store?.rut ?? "",
    },
    asientos,
    // Antes del filtro de vendedor: el cierre es de toda la tienda.
    periodo_cerrado: (entries ?? []).some((e) => e.tipo_movimiento === "CIERRE_MES"),
    resumen: {
      // Usar el largo de lo leído: leerAsientos trae todas las páginas.
      // No depende de dbCount de PostgREST que puede ser incorrecto
      // cuando hay discrepancia entre el conteo y los datos reales.
      total_asientos: asientos.length,
      total_debitos: Math.round(totalDebitos * 100) / 100,
      total_creditos: Math.round(totalCreditos * 100) / 100,
      balanceado: Math.abs(totalDebitos - totalCreditos) < 0.01,
    },
  });
}, { endpoint: "GET /api/contabilidad/libro-diario" });
