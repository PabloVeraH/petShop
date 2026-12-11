import { exigirStoreAdmin } from "@/lib/admin-check";
import { getStoreId } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase";
import { leerFiltroVendedor, leerLineas } from "@/lib/contabilidad/lecturas";
import { esc } from "@/lib/email";
import { generarHtmlBalancePrueba } from "@/lib/contabilidad/html-balance-prueba";
import { getCuentaTipo } from "@/lib/contabilidad/types";
import { withErrorLogging } from "@/lib/audit";
import { hoyNegocioISO } from "@/lib/dates";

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
  const desde = req.nextUrl.searchParams.get("desde") ?? "1970-01-01";

  const [{ data: store }, { data: detalles, error }] = await Promise.all([
    supabase.from("stores").select("name, rut").eq("id", store_id).single(),
    leerLineas(supabase, store_id, desde, fecha),
  ]);

  if (error) return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });

  let cuentas: Array<{ codigo: string; nombre: string; tipo: string; debitos: number; creditos: number; saldo: number }> = [];

  const lineas = (detalles ?? []).filter((l) => !filtro || filtro.incluye(l.journal_entries));
  if (lineas.length > 0) {
    const cuentaMap: Record<string, { codigo: string; nombre: string; tipo: string; debitos: number; creditos: number }> = {};
    for (const d of lineas) {
      if (!cuentaMap[d.cuenta_codigo]) {
        cuentaMap[d.cuenta_codigo] = { codigo: d.cuenta_codigo, nombre: d.cuenta_nombre, tipo: getCuentaTipo(d.cuenta_codigo, d.cuenta_tipo ?? ""), debitos: 0, creditos: 0 };
      }
      cuentaMap[d.cuenta_codigo].debitos += Number(d.debito ?? 0);
      cuentaMap[d.cuenta_codigo].creditos += Number(d.credito ?? 0);
    }

    cuentas = Object.values(cuentaMap)
      .map((c) => ({
        ...c,
        debitos: Math.round(c.debitos * 100) / 100,
        creditos: Math.round(c.creditos * 100) / 100,
        saldo: Math.round((c.debitos - c.creditos) * 100) / 100,
      }))
      .sort((a, b) => a.codigo.localeCompare(b.codigo));
  }

  const totalDebitos = cuentas.reduce((s, c) => s + c.debitos, 0);
  const totalCreditos = cuentas.reduce((s, c) => s + c.creditos, 0);

  const html = generarHtmlBalancePrueba({
    periodo: filtro ? `Hasta ${fecha} — Vendedor: ${esc(filtro.nombre)}` : `Hasta ${fecha}`,
    fecha,
    fecha_elaboracion: hoyNegocioISO(),
    empresa: { nombre: store?.name ?? "", rut: store?.rut ?? "" },
    cuentas,
    resumen: {
      total_debitos: Math.round(totalDebitos * 100) / 100,
      total_creditos: Math.round(totalCreditos * 100) / 100,
      balanceado: Math.abs(totalDebitos - totalCreditos) < 0.01,
    },
  });

  return new NextResponse(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}, { endpoint: "GET /api/contabilidad/balance-prueba/pdf" });
