"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchJson } from "@/lib/api-client";

// Contexto multi-sucursal del usuario (GET /api/sucursales/contexto). Con el
// flag apagado devuelve { habilitado: false } y la UI no muestra nada nuevo.
export interface ContextoSucursales {
  habilitado: boolean;
  rol?: "systemAdmin" | "businessAdmin" | "tienda";
  negocio?: { id: string; nombre: string } | null;
  sucursalActiva?: { id: string; nombre: string; businessId: string } | null;
  sucursales?: { id: string; nombre: string; businessId: string; negocio: string }[];
}

export function useContextoSucursales() {
  return useQuery<ContextoSucursales>({
    queryKey: ["sucursales-contexto"],
    queryFn: () => fetchJson<ContextoSucursales>("/api/sucursales/contexto"),
    staleTime: 5 * 60 * 1000,
  });
}

// ¿Puede elegir sucursal y ver la comparación? (UX; el control real es el servidor.)
export function gestionaSucursales(ctx: ContextoSucursales | undefined): boolean {
  return !!ctx?.habilitado && (ctx.rol === "businessAdmin" || ctx.rol === "systemAdmin");
}
