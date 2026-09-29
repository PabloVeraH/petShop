"use client";

import { ComparacionSucursales } from "@/components/sucursales/ComparacionSucursales";
import { useContextoSucursales, gestionaSucursales } from "@/hooks/useContextoSucursales";

// /sucursales — comparación entre sucursales del negocio. Solo businessAdmin
// y systemAdmin con MULTI_SUCURSAL (UX; el servidor responde 403/404 igual).
export default function SucursalesPage() {
  const { data: ctx, isLoading } = useContextoSucursales();
  if (isLoading) return <p className="p-4 text-sm text-gray-400">Cargando...</p>;
  if (!gestionaSucursales(ctx)) {
    return <p className="p-4 text-sm text-gray-500">Esta sección no está disponible.</p>;
  }
  return <ComparacionSucursales />;
}
