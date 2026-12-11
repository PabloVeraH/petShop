import { exigirStoreAdmin } from "@/lib/admin-check";
import { getStoreId } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase";
import { leerAsientos, leerFiltroVendedor } from "@/lib/contabilidad/lecturas";
import { generarExcelLibroDiario } from "@/lib/contabilidad/excel-generator";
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
  let periodo: string;

  if (mes) {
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

  const [{ data: store }, { data: entries, error }] = await Promise.all([
    supabase.from("stores").select("name, rut").eq("id", store_id).single(),
    leerAsientos(supabase, store_id, desde, hasta),
  ]);

  if (error) return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });

  const buffer = generarExcelLibroDiario((entries ?? []).filter((e) => !filtro || filtro.incluye(e)), {
    periodo: filtro ? `${periodo} — Vendedor: ${filtro.nombre}` : periodo,
    empresa: store?.name ?? "",
    rut: store?.rut ?? "",
  });

  const filename = `libro-diario-${periodo.replace(/\s/g, "-")}.xlsx`;

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}, { endpoint: "GET /api/contabilidad/libro-diario/excel" });
