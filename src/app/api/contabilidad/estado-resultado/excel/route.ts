import { exigirStoreAdmin } from "@/lib/admin-check";
import { getStoreId } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase";
import { generarExcelEstadoResultado } from "@/lib/contabilidad/excel-generator";
import { calcularDatosEstadoResultado } from "@/lib/contabilidad/estado-resultado";
import { leerFiltroVendedor } from "@/lib/contabilidad/lecturas";
import { withErrorLogging } from "@/lib/audit";
import { anioMesNegocio } from "@/lib/dates";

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

  let desde: string;
  let hasta: string;

  if (mes) {
    const m = mes.padStart(2, "0");
    const lastDay = new Date(Number(año), Number(mes), 0).getDate();
    desde = `${año}-${m}-01`;
    hasta = `${año}-${m}-${lastDay}`;
  } else {
    desde = `${año}-01-01`;
    hasta = `${año}-12-31`;
  }

  const periodoLabel = mes
    ? new Date(Number(año), Number(mes) - 1, 1).toLocaleString("es-CL", { month: "long", year: "numeric" })
    : año;

  const [{ data: store }] = await Promise.all([
    supabase.from("stores").select("name, rut").eq("id", store_id).single(),
  ]);

  const { ventaProductos, devoluciones, costoVenta } = await calcularDatosEstadoResultado(
    supabase,
    store_id,
    desde,
    hasta,
    filtro
  );

  const totalIngresosOp = ventaProductos - devoluciones;
  const utilidadNeta = totalIngresosOp - costoVenta;

  const buffer = generarExcelEstadoResultado({
    periodo: filtro ? `${periodoLabel} — Vendedor: ${filtro.nombre}` : periodoLabel,
    empresa: { nombre: store?.name ?? "", rut: store?.rut ?? "" },
    ingresos: {
      venta_productos: Math.round(ventaProductos * 100) / 100,
      devoluciones: Math.round(-devoluciones * 100) / 100,
      total_ingresos_operacionales: Math.round(totalIngresosOp * 100) / 100,
    },
    gastos: {
      costo_venta: Math.round(costoVenta * 100) / 100,
      total_gastos: Math.round(costoVenta * 100) / 100,
    },
    utilidad_bruta: Math.round(utilidadNeta * 100) / 100,
    utilidad_neta: Math.round(utilidadNeta * 100) / 100,
  });

  const filename = `estado-resultado-${periodoLabel.replace(/\s/g, "-")}.xlsx`;

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}, { endpoint: "GET /api/contabilidad/estado-resultado/excel" });
