import type { SupabaseClient } from "@supabase/supabase-js";

// Multi-sucursal (docs/sucursales/plan_sucursales.md). Un solo código, dos
// despliegues: con MULTI_SUCURSAL distinto de "true" todo se comporta como
// antes (S2). Se lee en cada llamada para que los tests puedan cambiarlo.
export function multiSucursalHabilitado(): boolean {
  return process.env.MULTI_SUCURSAL === "true";
}

// Claves de negocio del publicMetadata de Clerk. Toda escritura de rol que NO
// sea de businessAdmin debe fijarlas explícitamente: no se depende de si
// Clerk mezcla o reemplaza el publicMetadata (un businessAdmin degradado no
// debe conservar businessAdmin: true).
export const SIN_NEGOCIO = { businessAdmin: false, businessId: null } as const;
// Espejo en clerk_users de lo anterior.
export const SIN_NEGOCIO_DB = { business_admin: false, business_id: null } as const;

// Rol y negocio del usuario según la BD (clerk_users), NO según el JWT: un
// JWT puede estar desactualizado tras un cambio de rol (mismo criterio que
// requireSystemAdminConsistent).
export interface UsuarioNegocio {
  systemAdmin: boolean;
  businessAdmin: boolean;
  businessId: string | null;
  storeId: string | null;
  deshabilitado: boolean;
}

export async function usuarioNegocio(
  supabase: SupabaseClient,
  userId: string
): Promise<UsuarioNegocio | null> {
  const { data, error } = await supabase
    .from("clerk_users")
    .select("system_admin, business_admin, business_id, store_id, is_disabled")
    .eq("clerk_id", userId)
    .maybeSingle();
  if (error || !data) return null;
  return {
    systemAdmin: data.system_admin === true,
    businessAdmin: data.business_admin === true && !!data.business_id,
    businessId: data.business_id ?? null,
    storeId: data.store_id ?? null,
    deshabilitado: data.is_disabled === true,
  };
}
