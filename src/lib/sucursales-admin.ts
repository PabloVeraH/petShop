import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { getAdminStatus, requireSystemAdminConsistent } from "./admin-check";
import { multiSucursalHabilitado } from "./sucursales";

// Guard de la administración de negocios y sucursales (plan_sucursales.md
// S7): solo systemAdmin (verificado contra la BD, no solo el JWT) y solo en
// el despliegue con sucursales. Flag apagado → 404 (el endpoint "no existe").
export type ResultadoAdminNegocios =
  | { ok: true; userId: string; storeId: string | undefined }
  | { ok: false; response: NextResponse };

export async function autorizarAdminNegocios(): Promise<ResultadoAdminNegocios> {
  if (!multiSucursalHabilitado()) {
    return { ok: false, response: NextResponse.json({ error: "No disponible" }, { status: 404 }) };
  }
  const { userId, sessionClaims } = await auth();
  if (!userId) return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const admin = getAdminStatus(sessionClaims);
  try {
    await requireSystemAdminConsistent(admin);
  } catch {
    return { ok: false, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { ok: true, userId, storeId: admin?.storeId };
}
