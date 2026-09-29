import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase";
import { logAudit, getRequestMetadata, withErrorLogging } from "@/lib/audit";
import { NegocioCreateSchema } from "@/lib/validation";
import { autorizarAdminNegocios } from "@/lib/sucursales-admin";

// GET/POST /api/admin/negocios — negocios con sus sucursales y businessAdmins
// (plan_sucursales.md, Fase 3). Solo systemAdmin, solo con MULTI_SUCURSAL.
export const GET = withErrorLogging(async () => {
  const r = await autorizarAdminNegocios();
  if (!r.ok) return r.response;
  const supabase = createServiceClient();

  const [negociosRes, tiendasRes, adminsRes] = await Promise.all([
    supabase
      .from("businesses")
      .select("id, name, license_start_date, license_end_date, license_warning_days")
      .order("name", { ascending: true }),
    supabase.from("stores").select("id, name, business_id").order("name", { ascending: true }),
    supabase.from("clerk_users").select("clerk_id, email, nombre, business_id").eq("business_admin", true),
  ]);
  if (negociosRes.error || tiendasRes.error || adminsRes.error) {
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }

  const negocios = (negociosRes.data ?? []).map((b) => ({
    ...b,
    sucursales: (tiendasRes.data ?? []).filter((s) => s.business_id === b.id).map((s) => ({ id: s.id, nombre: s.name })),
    admins: (adminsRes.data ?? [])
      .filter((a) => a.business_id === b.id)
      .map((a) => ({ clerkId: a.clerk_id, email: a.email, nombre: a.nombre })),
  }));
  return NextResponse.json(negocios);
}, { endpoint: "GET /api/admin/negocios" });

// Crea el negocio y su primera sucursal (un negocio nace con al menos una:
// el businessAdmin necesita una sucursal activa y la auditoría una tienda).
// Si la sucursal no se puede crear, se borra el negocio recién creado.
export const POST = withErrorLogging(async (req: NextRequest) => {
  const r = await autorizarAdminNegocios();
  if (!r.ok) return r.response;

  const parsed = NegocioCreateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Datos inválidos" }, { status: 400 });
  }
  const { nombre, sucursal, ...licencia } = parsed.data;

  const supabase = createServiceClient();
  const { data: negocio, error } = await supabase
    .from("businesses")
    .insert({ name: nombre, ...licencia })
    .select("id, name, license_start_date, license_end_date, license_warning_days")
    .single();
  if (error || !negocio) return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });

  // El trigger de la 086 copia la licencia del negocio a la sucursal.
  const { data: tienda, error: errTienda } = await supabase
    .from("stores")
    .insert({ name: sucursal, business_id: negocio.id })
    .select("id, name")
    .single();
  if (errTienda || !tienda) {
    await supabase.from("businesses").delete().eq("id", negocio.id);
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }

  const { ipAddress, userAgent } = getRequestMetadata(req);
  logAudit({
    storeId: tienda.id,
    userId: r.userId,
    action: "CREATE",
    entityType: "negocio",
    entityId: negocio.id,
    newValues: { ...negocio, sucursal: tienda.name },
    changeDescription: `Negocio creado: ${negocio.name} (sucursal ${tienda.name})`,
    ipAddress,
    userAgent,
    result: "success",
  }).catch(() => {});

  return NextResponse.json(
    { ...negocio, sucursales: [{ id: tienda.id, nombre: tienda.name }], admins: [] },
    { status: 201 }
  );
}, { endpoint: "POST /api/admin/negocios" });
