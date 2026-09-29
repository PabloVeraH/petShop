import { NextRequest, NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { createServiceClient } from "@/lib/supabase";
import { logAudit, getRequestMetadata, withErrorLogging } from "@/lib/audit";
import { UUIDSchema } from "@/lib/validation";
import { autorizarAdminNegocios } from "@/lib/sucursales-admin";
import { SIN_NEGOCIO, SIN_NEGOCIO_DB } from "@/lib/sucursales";

type Params = { params: Promise<{ id: string; clerkId: string }> };

// DELETE /api/admin/negocios/[id]/admins/[clerkId] — quita el rol de
// businessAdmin. El usuario queda sin rol ni tienda (el systemAdmin lo
// reasigna desde Usuarios si corresponde): no conserva storeAdmin de su
// última sucursal activa.
export const DELETE = withErrorLogging(async (req: NextRequest, { params }: Params) => {
  const r = await autorizarAdminNegocios();
  if (!r.ok) return r.response;

  const { id, clerkId } = await params;
  if (!UUIDSchema.safeParse(id).success) {
    return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  }

  const supabase = createServiceClient();
  const { data: actual } = await supabase
    .from("clerk_users")
    .select("email, business_admin, business_id, store_id")
    .eq("clerk_id", clerkId)
    .maybeSingle();
  // Solo un businessAdmin de ESTE negocio (sin confirmar si existe en otro).
  if (!actual || !actual.business_admin || actual.business_id !== id) {
    return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  }

  const client = await clerkClient();
  await client.users.updateUserMetadata(clerkId, {
    publicMetadata: { ...SIN_NEGOCIO, storeAdmin: false, storeWorker: false, storeId: null },
  });
  const { error } = await supabase
    .from("clerk_users")
    .update({ ...SIN_NEGOCIO_DB, store_admin: false, store_worker: false, store_id: null })
    .eq("clerk_id", clerkId);
  if (error) return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });

  if (actual.store_id) {
    const { ipAddress, userAgent } = getRequestMetadata(req);
    logAudit({
      storeId: actual.store_id,
      userId: r.userId,
      action: "UPDATE",
      entityType: "usuario",
      oldValues: actual,
      newValues: { ...SIN_NEGOCIO_DB, store_id: null },
      changeDescription: `${actual.email} dejó de ser businessAdmin`,
      ipAddress,
      userAgent,
      result: "success",
    }).catch(() => {});
  }

  return NextResponse.json({ ok: true });
}, { endpoint: "DELETE /api/admin/negocios/id/admins/clerkId" });
