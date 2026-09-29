import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { createServiceClient } from "@/lib/supabase";
import { LicenseConfigSchema } from "@/lib/validation";
import { logAudit, withErrorLogging } from "@/lib/audit";
import { getAdminStatus, requireSystemAdminConsistent } from "@/lib/admin-check";
import { computeLicenseStatus } from "@/lib/license";
import { multiSucursalHabilitado } from "@/lib/sucursales";

// Licencia por negocio (plan_sucursales.md S5/S7, migración 086): la fuente
// de verdad es businesses; un trigger la copia a stores.license_* de todas
// sus sucursales (lo que leen el middleware y /api/license/status).
//   - GET: licencia del negocio de la tienda activa del systemAdmin.
//   - PATCH: con MULTI_SUCURSAL edita el negocio; sin él queda en solo
//     lectura (409) para no pisar la licencia del negocio desde la versión
//     sin sucursales.

async function negocioDeTienda(storeId: string | undefined) {
  if (!storeId) return null;
  const supabase = createServiceClient();
  const { data: tienda } = await supabase.from("stores").select("business_id").eq("id", storeId).maybeSingle();
  if (!tienda?.business_id) return null;
  const { data: negocio } = await supabase
    .from("businesses")
    .select("id, name, license_start_date, license_end_date, license_warning_days")
    .eq("id", tienda.business_id)
    .maybeSingle();
  return negocio ?? null;
}

export const GET = withErrorLogging(async () => {
  const { sessionClaims } = await auth();
  const admin = getAdminStatus(sessionClaims);

  try {
    await requireSystemAdminConsistent(admin);
  } catch {
    return NextResponse.json({ error: "System admin required" }, { status: 403 });
  }

  const negocio = await negocioDeTienda(admin!.storeId);
  if (!negocio) {
    return NextResponse.json({ error: "Store not found" }, { status: 404 });
  }

  const status = computeLicenseStatus({
    license_end_date: negocio.license_end_date,
    license_warning_days: negocio.license_warning_days,
  });

  return NextResponse.json({
    config: {
      license_start_date: negocio.license_start_date,
      license_end_date: negocio.license_end_date,
      license_warning_days: negocio.license_warning_days,
    },
    status,
    negocio: { id: negocio.id, nombre: negocio.name },
    editable: multiSucursalHabilitado(),
  });
}, { endpoint: "GET /api/admin/license" });

export const PATCH = withErrorLogging(async (req: NextRequest) => {
  const { sessionClaims } = await auth();
  const admin = getAdminStatus(sessionClaims);

  try {
    await requireSystemAdminConsistent(admin);
  } catch {
    return NextResponse.json({ error: "System admin required" }, { status: 403 });
  }

  if (!multiSucursalHabilitado()) {
    return NextResponse.json(
      { error: "La licencia se administra desde la versión con sucursales" },
      { status: 409 }
    );
  }

  const body = await req.json();
  const parsed = LicenseConfigSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues }, { status: 400 });
  }

  const negocio = await negocioDeTienda(admin!.storeId);
  if (!negocio) {
    return NextResponse.json({ error: "Store not found" }, { status: 404 });
  }

  const supabase = createServiceClient();
  const { error } = await supabase
    .from("businesses")
    .update({
      license_start_date: parsed.data.license_start_date ?? null,
      license_end_date: parsed.data.license_end_date ?? null,
      license_warning_days: parsed.data.license_warning_days ?? 7,
    })
    .eq("id", negocio.id);

  if (error) {
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }

  await logAudit({
    storeId: admin!.storeId,
    userId: admin!.userId,
    action: "UPDATE",
    entityType: "license",
    entityId: negocio.id,
    oldValues: {
      license_start_date: negocio.license_start_date,
      license_end_date: negocio.license_end_date,
      license_warning_days: negocio.license_warning_days,
    },
    newValues: parsed.data as Record<string, unknown>,
    changeDescription: `Licencia del negocio ${negocio.name} actualizada`,
    result: "success",
  });

  return NextResponse.json({ success: true });
}, { endpoint: "PATCH /api/admin/license" });
