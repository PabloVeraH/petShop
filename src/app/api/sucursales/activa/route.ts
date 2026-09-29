import { NextRequest, NextResponse } from "next/server";
import { auth, clerkClient } from "@clerk/nextjs/server";
import { createServiceClient } from "@/lib/supabase";
import { logAudit, getRequestMetadata, withErrorLogging } from "@/lib/audit";
import { SucursalActivaSchema } from "@/lib/validation";
import { multiSucursalHabilitado, usuarioNegocio } from "@/lib/sucursales";

// POST /api/sucursales/activa — elegir la sucursal con la que se trabaja
// (docs/sucursales/plan_sucursales.md, Fase 2).
//
// Diseño: la sucursal activa se escribe en el publicMetadata de Clerk
// (storeId; para el businessAdmin además storeAdmin: true). Así getStoreId(),
// getAdminStatus()/requireStoreAdmin(), el middleware y la licencia funcionan
// sin cambios: el businessAdmin opera como storeAdmin de la sucursal elegida.
// La autorización sale de la BD (clerk_users), nunca del JWT ni del body:
//   - systemAdmin: cualquier sucursal.
//   - businessAdmin: solo sucursales de SU negocio (otra → 404, sin
//     confirmar que exista).
//   - resto: 403.
// Con el flag apagado el endpoint no existe (404).
export const POST = withErrorLogging(async (req: NextRequest) => {
  if (!multiSucursalHabilitado()) {
    return NextResponse.json({ error: "No disponible" }, { status: 404 });
  }

  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = SucursalActivaSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Datos inválidos" }, { status: 400 });
  }

  const supabase = createServiceClient();
  const usuario = await usuarioNegocio(supabase, userId);
  if (!usuario || usuario.deshabilitado || (!usuario.systemAdmin && !usuario.businessAdmin)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: tienda } = await supabase
    .from("stores")
    .select("id, name, business_id")
    .eq("id", parsed.data.storeId)
    .maybeSingle();
  const permitida = !!tienda && (usuario.systemAdmin || tienda.business_id === usuario.businessId);
  if (!tienda || !permitida) {
    return NextResponse.json({ error: "Sucursal no encontrada" }, { status: 404 });
  }

  const esBusinessAdmin = !usuario.systemAdmin;
  const client = await clerkClient();
  await client.users.updateUserMetadata(userId, {
    publicMetadata: esBusinessAdmin
      ? {
          storeId: tienda.id,
          storeAdmin: true,
          storeWorker: false,
          businessAdmin: true,
          businessId: usuario.businessId,
        }
      : { storeId: tienda.id },
  });

  // Espejo inmediato (sin esperar el webhook): getStoreId() cae a
  // clerk_users.store_id si el JWT aún no trae el storeId.
  await supabase
    .from("clerk_users")
    .update(esBusinessAdmin ? { store_id: tienda.id, store_admin: true, store_worker: false } : { store_id: tienda.id })
    .eq("clerk_id", userId);

  const { ipAddress, userAgent } = getRequestMetadata(req);
  logAudit({
    storeId: tienda.id,
    userId,
    action: "SETTINGS",
    entityType: "sucursal_activa",
    entityId: tienda.id,
    oldValues: { storeId: usuario.storeId },
    newValues: { storeId: tienda.id },
    changeDescription: `Sucursal activa → ${tienda.name}`,
    ipAddress,
    userAgent,
    result: "success",
  }).catch(() => {});

  return NextResponse.json({ storeId: tienda.id, nombre: tienda.name });
}, { endpoint: "POST /api/sucursales/activa" });
