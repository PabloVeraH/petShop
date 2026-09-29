import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { z } from "zod";
import { createServiceClient } from "@/lib/supabase";
import { withErrorLogging } from "@/lib/audit";
import { multiSucursalHabilitado, usuarioNegocio } from "@/lib/sucursales";

// GET /api/sucursales/resumen?dias=30[&negocio=<uuid>] — compara las
// sucursales de un negocio (plan_sucursales.md S1: el negocio agrega y
// compara; cada sucursal sigue aislada). Ventas no anuladas de los últimos
// `dias` días (mismo criterio que /api/reports), por sucursal y en total.
//   - businessAdmin: SU negocio (según la BD); `negocio` se ignora.
//   - systemAdmin: `negocio` o, si no viene, el de su sucursal activa.
//   - resto: 403. Flag apagado: 404.
const QuerySchema = z.object({
  dias: z.coerce.number().int().min(1).max(365).default(30),
  negocio: z.string().uuid().optional(),
});
const PAGINA = 1000; // tope de filas por consulta de PostgREST
const MAX_PAGINAS = 100;

export const GET = withErrorLogging(async (req: NextRequest) => {
  if (!multiSucursalHabilitado()) return NextResponse.json({ error: "No disponible" }, { status: 404 });

  const { userId, sessionClaims } = await auth();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const q = QuerySchema.safeParse({
    dias: req.nextUrl.searchParams.get("dias") ?? undefined,
    negocio: req.nextUrl.searchParams.get("negocio") ?? undefined,
  });
  if (!q.success) return NextResponse.json({ error: "Parámetros inválidos" }, { status: 400 });

  const supabase = createServiceClient();
  const usuario = await usuarioNegocio(supabase, userId);
  if (!usuario || usuario.deshabilitado || (!usuario.systemAdmin && !usuario.businessAdmin)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let businessId: string | null = usuario.businessAdmin && !usuario.systemAdmin ? usuario.businessId : null;
  if (usuario.systemAdmin) {
    businessId = q.data.negocio ?? null;
    if (!businessId) {
      const storeId = (sessionClaims?.publicMetadata as Record<string, unknown> | undefined)?.storeId as string | undefined;
      if (storeId) {
        const { data: t } = await supabase.from("stores").select("business_id").eq("id", storeId).maybeSingle();
        businessId = t?.business_id ?? null;
      }
    }
  }
  if (!businessId) return NextResponse.json({ error: "Negocio no encontrado" }, { status: 404 });

  const { data: negocio } = await supabase.from("businesses").select("id, name").eq("id", businessId).maybeSingle();
  if (!negocio) return NextResponse.json({ error: "Negocio no encontrado" }, { status: 404 });

  const { data: tiendas, error: errTiendas } = await supabase
    .from("stores")
    .select("id, name")
    .eq("business_id", businessId)
    .order("name", { ascending: true });
  if (errTiendas) return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });

  const ids = (tiendas ?? []).map((t) => t.id);
  const acumulado = new Map<string, { ventas: number; total: number }>(ids.map((id) => [id, { ventas: 0, total: 0 }]));

  if (ids.length > 0) {
    const desde = new Date();
    desde.setDate(desde.getDate() - q.data.dias);
    for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
      const { data: ventas, error } = await supabase
        .from("ventas")
        .select("store_id, total")
        .in("store_id", ids)
        .neq("estado", "anulada")
        .gte("created_at", desde.toISOString())
        .order("id", { ascending: true })
        .range(pagina * PAGINA, pagina * PAGINA + PAGINA - 1);
      if (error) return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
      for (const v of ventas ?? []) {
        const a = acumulado.get(v.store_id);
        if (a) {
          a.ventas += 1;
          a.total += Number(v.total) || 0;
        }
      }
      if (!ventas || ventas.length < PAGINA) break;
    }
  }

  const ticket = (total: number, ventas: number) => (ventas > 0 ? Math.round(total / ventas) : 0);
  const sucursales = (tiendas ?? []).map((t) => {
    const a = acumulado.get(t.id)!;
    return { id: t.id, nombre: t.name, ventas: a.ventas, total: Math.round(a.total), ticketPromedio: ticket(a.total, a.ventas) };
  });
  const totalVentas = sucursales.reduce((s, x) => s + x.ventas, 0);
  const totalMonto = sucursales.reduce((s, x) => s + x.total, 0);

  return NextResponse.json({
    negocio: { id: negocio.id, nombre: negocio.name },
    dias: q.data.dias,
    sucursales,
    totales: { ventas: totalVentas, total: totalMonto, ticketPromedio: ticket(totalMonto, totalVentas) },
  });
}, { endpoint: "GET /api/sucursales/resumen" });
