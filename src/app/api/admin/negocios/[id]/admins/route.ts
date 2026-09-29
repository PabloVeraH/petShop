import { NextRequest, NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { createServiceClient } from "@/lib/supabase";
import { logAudit, getRequestMetadata, withErrorLogging } from "@/lib/audit";
import { BusinessAdminAsignarSchema, UUIDSchema } from "@/lib/validation";
import { autorizarAdminNegocios } from "@/lib/sucursales-admin";

type Params = { params: Promise<{ id: string }> };

// POST /api/admin/negocios/[id]/admins — asigna un businessAdmin (S4: un
// usuario pertenece a un solo negocio). El usuario debe existir en Clerk y no
// ser systemAdmin. Queda como storeAdmin de la primera sucursal del negocio
// (su sucursal activa inicial; luego la cambia con /api/sucursales/activa).
export const POST = withErrorLogging(async (req: NextRequest, { params }: Params) => {
  const r = await autorizarAdminNegocios();
  if (!r.ok) return r.response;

  const { id } = await params;
  if (!UUIDSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Negocio no encontrado" }, { status: 404 });
  }
  const parsed = BusinessAdminAsignarSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Datos inválidos" }, { status: 400 });
  }
  const email = parsed.data.email.toLowerCase();

  const supabase = createServiceClient();
  const { data: negocio } = await supabase.from("businesses").select("id, name").eq("id", id).maybeSingle();
  if (!negocio) return NextResponse.json({ error: "Negocio no encontrado" }, { status: 404 });

  const { data: primera } = await supabase
    .from("stores")
    .select("id, name")
    .eq("business_id", negocio.id)
    .order("name", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!primera) {
    return NextResponse.json({ error: "El negocio no tiene sucursales" }, { status: 409 });
  }

  const client = await clerkClient();
  const lista = await client.users.getUserList({ emailAddress: [email], limit: 1 });
  const usuario = lista.data[0];
  if (!usuario) return NextResponse.json({ error: "Usuario no encontrado en Clerk" }, { status: 404 });

  const { data: actual } = await supabase
    .from("clerk_users")
    .select("system_admin, business_admin, business_id, store_id, store_admin, store_worker")
    .eq("clerk_id", usuario.id)
    .maybeSingle();
  if (actual?.system_admin || (usuario.publicMetadata as Record<string, unknown>)?.systemAdmin) {
    return NextResponse.json({ error: "Un systemAdmin no puede ser businessAdmin" }, { status: 409 });
  }

  await client.users.updateUserMetadata(usuario.id, {
    publicMetadata: {
      systemAdmin: false,
      businessAdmin: true,
      businessId: negocio.id,
      storeAdmin: true,
      storeWorker: false,
      storeId: primera.id,
    },
  });

  const nombre = [usuario.firstName, usuario.lastName].filter(Boolean).join(" ") || null;
  const { error } = await supabase.from("clerk_users").upsert(
    {
      clerk_id: usuario.id,
      email,
      ...(nombre ? { nombre } : {}),
      system_admin: false,
      business_admin: true,
      business_id: negocio.id,
      store_admin: true,
      store_worker: false,
      store_id: primera.id,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "clerk_id" }
  );
  if (error) return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });

  const { ipAddress, userAgent } = getRequestMetadata(req);
  logAudit({
    storeId: primera.id,
    userId: r.userId,
    action: "UPDATE",
    entityType: "usuario",
    entityId: undefined,
    oldValues: actual ?? undefined,
    newValues: { business_admin: true, business_id: negocio.id, store_id: primera.id },
    changeDescription: `${email} es businessAdmin de ${negocio.name}`,
    ipAddress,
    userAgent,
    result: "success",
  }).catch(() => {});

  return NextResponse.json({ clerkId: usuario.id, email, nombre }, { status: 201 });
}, { endpoint: "POST /api/admin/negocios/id/admins" });
