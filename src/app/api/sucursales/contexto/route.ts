import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { createServiceClient } from "@/lib/supabase";
import { withErrorLogging } from "@/lib/audit";
import { multiSucursalHabilitado, usuarioNegocio } from "@/lib/sucursales";

// GET /api/sucursales/contexto — qué ve el usuario en el selector de
// sucursal (docs/sucursales/plan_sucursales.md, Fase 2).
//   - flag apagado: { habilitado: false } (el cliente no muestra nada).
//   - storeAdmin/storeWorker: su negocio y su sucursal; sin lista (no eligen).
//   - businessAdmin: SOLO las sucursales de su negocio (según la BD).
//   - systemAdmin: todas las sucursales, con su negocio.
// La sucursal activa es la del JWT (la misma que usa getStoreId()).
export const GET = withErrorLogging(async () => {
  if (!multiSucursalHabilitado()) return NextResponse.json({ habilitado: false });

  const { userId, sessionClaims } = await auth();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const supabase = createServiceClient();
  const usuario = await usuarioNegocio(supabase, userId);
  if (!usuario || usuario.deshabilitado) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const meta = sessionClaims?.publicMetadata as Record<string, unknown> | undefined;
  const storeIdActivo = (meta?.storeId as string | undefined) ?? usuario.storeId;

  const rol = usuario.systemAdmin ? "systemAdmin" : usuario.businessAdmin ? "businessAdmin" : "tienda";

  let sucursales: { id: string; nombre: string; businessId: string; negocio: string }[] = [];
  if (rol !== "tienda") {
    let q = supabase
      .from("stores")
      .select("id, name, business_id, businesses(name)")
      .order("name", { ascending: true });
    if (rol === "businessAdmin") q = q.eq("business_id", usuario.businessId);
    const { data, error } = await q;
    if (error) return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
    sucursales = (data ?? []).map((s) => ({
      id: s.id,
      nombre: s.name,
      businessId: s.business_id,
      negocio: (s.businesses as unknown as { name: string } | null)?.name ?? "",
    }));
  }

  let sucursalActiva: { id: string; nombre: string; businessId: string } | null = null;
  if (storeIdActivo) {
    const { data: tienda } = await supabase
      .from("stores")
      .select("id, name, business_id")
      .eq("id", storeIdActivo)
      .maybeSingle();
    // Un businessAdmin con un storeId de otro negocio en el JWT (stale) no la
    // ve como activa: debe elegir una de las suyas.
    if (tienda && (rol !== "businessAdmin" || tienda.business_id === usuario.businessId)) {
      sucursalActiva = { id: tienda.id, nombre: tienda.name, businessId: tienda.business_id };
    }
  }

  const businessId = rol === "businessAdmin" ? usuario.businessId : sucursalActiva?.businessId ?? null;
  let negocio: { id: string; nombre: string } | null = null;
  if (businessId) {
    const { data } = await supabase.from("businesses").select("id, name").eq("id", businessId).maybeSingle();
    if (data) negocio = { id: data.id, nombre: data.name };
  }

  return NextResponse.json({ habilitado: true, rol, negocio, sucursalActiva, sucursales });
}, { endpoint: "GET /api/sucursales/contexto" });
