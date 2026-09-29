import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase";
import { logAudit, getRequestMetadata, withErrorLogging } from "@/lib/audit";
import { SucursalCreateSchema, UUIDSchema } from "@/lib/validation";
import { autorizarAdminNegocios } from "@/lib/sucursales-admin";

type Params = { params: Promise<{ id: string }> };

// POST /api/admin/negocios/[id]/sucursales — crea una sucursal del negocio.
// Es una tienda nueva, aislada (S1): catálogo, clientes, stock y canales
// propios. El trigger de la 086 le copia la licencia del negocio.
export const POST = withErrorLogging(async (req: NextRequest, { params }: Params) => {
  const r = await autorizarAdminNegocios();
  if (!r.ok) return r.response;

  const { id } = await params;
  if (!UUIDSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Negocio no encontrado" }, { status: 404 });
  }
  const parsed = SucursalCreateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Datos inválidos" }, { status: 400 });
  }

  const supabase = createServiceClient();
  const { data: negocio } = await supabase.from("businesses").select("id, name").eq("id", id).maybeSingle();
  if (!negocio) return NextResponse.json({ error: "Negocio no encontrado" }, { status: 404 });

  const { data: tienda, error } = await supabase
    .from("stores")
    .insert({ name: parsed.data.nombre, business_id: negocio.id })
    .select("id, name, business_id")
    .single();
  if (error || !tienda) return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });

  const { ipAddress, userAgent } = getRequestMetadata(req);
  logAudit({
    storeId: tienda.id,
    userId: r.userId,
    action: "CREATE",
    entityType: "sucursal",
    entityId: tienda.id,
    newValues: { nombre: tienda.name, business_id: negocio.id },
    changeDescription: `Sucursal ${tienda.name} creada en ${negocio.name}`,
    ipAddress,
    userAgent,
    result: "success",
  }).catch(() => {});

  return NextResponse.json({ id: tienda.id, nombre: tienda.name, businessId: negocio.id }, { status: 201 });
}, { endpoint: "POST /api/admin/negocios/id/sucursales" });
