import { exigirStoreAdmin } from "@/lib/admin-check";
import { getStoreId } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase";
import { leerFiltroVendedor, leerLineas } from "@/lib/contabilidad/lecturas";
import { generarExcelBalance } from "@/lib/contabilidad/excel-generator";
import { getCuentaTipo } from "@/lib/contabilidad/types";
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

  const fecha = req.nextUrl.searchParams.get("fecha") ?? hoyNegocioISO();
  const mes = req.nextUrl.searchParams.get("mes");
  const año = req.nextUrl.searchParams.get("año") ?? String(anioMesNegocio().anio);

  let periodo: string;
  if (mes) {
    periodo = new Date(Number(año), Number(mes) - 1, 1).toLocaleString("es-CL", {
      month: "long", year: "numeric",
    });
  } else {
    periodo = new Date(fecha + "T12:00:00").toLocaleDateString("es-CL");
  }

  const [{ data: store }, { data: detalles, error }] = await Promise.all([
    supabase.from("stores").select("name, rut").eq("id", store_id).single(),
    leerLineas(supabase, store_id, "1970-01-01", fecha),
  ]);

  if (error) return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });

  const cuentaMap: Record<string, { nombre: string; tipo: string; debitos: number; creditos: number }> = {};
  for (const r of (detalles ?? []).filter((l) => !filtro || filtro.incluye(l.journal_entries))) {
    if (!cuentaMap[r.cuenta_codigo]) {
      cuentaMap[r.cuenta_codigo] = { nombre: r.cuenta_nombre, tipo: getCuentaTipo(r.cuenta_codigo, r.cuenta_tipo ?? ""), debitos: 0, creditos: 0 };
    }
    cuentaMap[r.cuenta_codigo].debitos += Number(r.debito);
    cuentaMap[r.cuenta_codigo].creditos += Number(r.credito);
  }

  const cuentas = Object.entries(cuentaMap)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([codigo, c]) => ({
      codigo,
      nombre: c.nombre,
      tipo: c.tipo,
      debitos: Math.round(c.debitos * 100) / 100,
      creditos: Math.round(c.creditos * 100) / 100,
      saldo: Math.round((c.debitos - c.creditos) * 100) / 100,
    }));

  const buffer = generarExcelBalance(cuentas, {
    periodo: filtro ? `${periodo} — Vendedor: ${filtro.nombre}` : periodo,
    fecha,
    empresa: store?.name ?? "",
    rut: store?.rut ?? "",
  });

  const filename = `balance-comprobacion-${periodo.replace(/\s/g, "-")}.xlsx`;

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}, { endpoint: "GET /api/contabilidad/balance-prueba/excel" });
