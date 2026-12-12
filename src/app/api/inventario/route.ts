import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase";
import { z } from "zod";
import { withErrorLogging } from "@/lib/audit";
import { autorizarCanales } from "@/lib/canales/infrastructure/autorizacion";
import { agruparSacosAbiertos } from "@/lib/granel";

export const GET = withErrorLogging(async (req: NextRequest) => {
  // Listado de inventario (incluye costo): solo storeAdmin/systemAdmin (QA 2026-09-27). El worker no
  // lo usa en ninguna pantalla y exponía datos que la UI le oculta.
  const ctx = await autorizarCanales({ soloAdmin: true });
  if (!ctx.ok) return ctx.response;
  const { storeId: store_id } = ctx;
  const supabase = createServiceClient();

  const searchSchema = z.string().max(100); // Limit search length
  const searchResult = searchSchema.safeParse(req.nextUrl.searchParams.get("search"));
  const search = searchResult.success ? searchResult.data : "";
  
  const soloAlertas = req.nextUrl.searchParams.get("alertas") === "1";
  const soloVencimientos = req.nextUrl.searchParams.get("vencimiento") === "1";
  const conLotes = req.nextUrl.searchParams.get("con_lotes") === "1";
  // Los desactivados ("Eliminar" con historial), para reactivarlos.
  const inactivos = req.nextUrl.searchParams.get("inactivos") === "1";

  let query = supabase
    .from("productos")
    .select("id, nombre, sku, precio, costo, stock, stock_minimo, marca, peso_gramos, precio_venta_kg, fecha_vencimiento, dias_alerta_expira, precio_oferta, en_oferta, categoria_id, codigo_barra, imagen_url, imagen_url_2")
    .eq("store_id", store_id)
    .eq("activo", !inactivos)
    .order("nombre");

  if (search) {
    // Sanitize to prevent PostgREST filter string manipulation
    const s = search.replace(/[()%,]/g, "");
    query = query.or(`nombre.ilike.%${s}%,sku.ilike.%${s}%`);
  }

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });

  const productos = data ?? [];
  let result = productos;

  if (soloAlertas) {
    result = result.filter((p) => p.stock <= p.stock_minimo);
  }

  if (soloVencimientos) {
    result = result.filter((p) => p.fecha_vencimiento !== null);
  }

  if (conLotes) {
    const productoIds = result.map((p) => p.id);
    const { data: lotes } = await supabase
      .from("lotes_producto")
      .select("*")
      .eq("store_id", store_id)
      .eq("activo", true)
      .in("producto_id", productoIds);

    const lotesPorProducto: Record<string, typeof lotes> = {};
    (lotes ?? []).forEach((l) => {
      if (!lotesPorProducto[l.producto_id]) lotesPorProducto[l.producto_id] = [];
      lotesPorProducto[l.producto_id]!.push(l);
    });

    result = result.map((p) => ({
      ...p,
      lotes: lotesPorProducto[p.id] ?? [],
    }));
  }

  // Granel (G11): gramos del saco abierto para mostrar "N sacos + X kg" y
  // para el conteo físico / deshacer apertura.
  const granelIds = result.filter((p) => Number(p.precio_venta_kg) > 0).map((p) => p.id);
  if (granelIds.length > 0) {
    // Varios sacos abiertos (096): todos, y saco_abierto_gramos = suma.
    const { data: sacos, error: sacosError } = await supabase
      .from("sacos_abiertos")
      .select("id, producto_id, gramos_restantes, nota, abierto_at")
      .eq("store_id", store_id)
      .in("producto_id", granelIds)
      .is("cerrado_at", null);
    if (sacosError) return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });

    const porProducto = agruparSacosAbiertos(sacos ?? []);
    result = result.map((p) => {
      if (!granelIds.includes(p.id)) return p;
      const abiertos = porProducto.get(p.id);
      return { ...p, saco_abierto_gramos: abiertos?.gramos ?? null, sacos_abiertos: abiertos?.sacos ?? [] };
    });
  }

  return NextResponse.json(result);
}, { endpoint: "GET /api/inventario" });
