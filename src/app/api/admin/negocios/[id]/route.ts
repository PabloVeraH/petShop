import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase";
import { logAudit, getRequestMetadata, withErrorLogging } from "@/lib/audit";
import { NegocioUpdateSchema, UUIDSchema } from "@/lib/validation";
import { autorizarAdminNegocios } from "@/lib/sucursales-admin";

type Params = { params: Promise<{ id: string }> };

// PATCH /api/admin/negocios/[id] — nombre y licencia del negocio (S5: la
// licencia vive en el negocio; el trigger de la 086 la copia a todas sus
// sucursales, que es lo que leen el middleware y /api/license/status).
export const PATCH = withErrorLogging(async (req: NextRequest, { params }: Params) => {
  const r = await autorizarAdminNegocios();
  if (!r.ok) return r.response;

  const { id } = await params;
  if (!UUIDSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Negocio no encontrado" }, { status: 404 });
  }
  const parsed = NegocioUpdateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Datos inválidos" }, { status: 400 });
  }
  const { nombre, ...licencia } = parsed.data;

  const supabase = createServiceClient();
  const { data: anterior } = await supabase
    .from("businesses")
    .select("id, name, license_start_date, license_end_date, license_warning_days")
    .eq("id", id)
    .maybeSingle();
  if (!anterior) return NextResponse.json({ error: "Negocio no encontrado" }, { status: 404 });

  const { data, error } = await supabase
    .from("businesses")
    .update({ ...(nombre !== undefined ? { name: nombre } : {}), ...licencia })
    .eq("id", id)
    .select("id, name, license_start_date, license_end_date, license_warning_days")
    .single();
  if (error || !data) return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });

  const { data: primera } = await supabase
    .from("stores")
    .select("id")
    .eq("business_id", id)
    .order("name", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (primera) {
    const { ipAddress, userAgent } = getRequestMetadata(req);
    logAudit({
      storeId: primera.id,
      userId: r.userId,
      action: "UPDATE",
      entityType: "negocio",
      entityId: id,
      oldValues: anterior,
      newValues: data,
      changeDescription: `Negocio actualizado: ${data.name}`,
      ipAddress,
      userAgent,
      result: "success",
    }).catch(() => {});
  }

  return NextResponse.json(data);
}, { endpoint: "PATCH /api/admin/negocios/id" });
