"use client";

import { useState } from "react";
import { useAuth, useUser } from "@clerk/nextjs";
import { useQueryClient } from "@tanstack/react-query";
import { fetchJson } from "@/lib/api-client";
import { recargarPagina } from "@/lib/navegador";
import { useContextoSucursales, gestionaSucursales } from "@/hooks/useContextoSucursales";

// Selector de sucursal activa (plan_sucursales.md §4.1). Solo para
// businessAdmin (sus sucursales) y systemAdmin (todas, agrupadas por negocio)
// con MULTI_SUCURSAL. Mostrarlo u ocultarlo es UX: el servidor valida la
// pertenencia en POST /api/sucursales/activa (BIZ-04/05).
//
// Tras cambiar: se refresca el usuario y el token (las claims traen el
// storeId nuevo), se vacía la caché de TanStack y se recarga la página, para
// no mostrar datos de la sucursal anterior.
export function SelectorSucursal() {
  const { data: ctx } = useContextoSucursales();
  const { getToken } = useAuth();
  const { user } = useUser();
  const queryClient = useQueryClient();
  const [cambiando, setCambiando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!gestionaSucursales(ctx)) return null;
  const sucursales = ctx!.sucursales ?? [];
  const activa = ctx!.sucursalActiva?.id ?? "";

  async function cambiar(storeId: string) {
    if (!storeId || storeId === activa) return;
    setCambiando(true);
    setError(null);
    try {
      await fetchJson("/api/sucursales/activa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storeId }),
      });
      await user?.reload();
      await getToken({ skipCache: true });
      queryClient.clear();
      recargarPagina();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cambiar de sucursal");
      setCambiando(false);
    }
  }

  // systemAdmin: agrupadas por negocio.
  const porNegocio = new Map<string, typeof sucursales>();
  for (const s of sucursales) {
    const clave = s.negocio || "Sin negocio";
    porNegocio.set(clave, [...(porNegocio.get(clave) ?? []), s]);
  }

  return (
    <div className="px-4 py-2 border-b border-gray-100">
      <label htmlFor="selector-sucursal" className="block text-[11px] uppercase tracking-wide text-gray-400 mb-1">
        Sucursal
      </label>
      <select
        id="selector-sucursal"
        value={activa}
        disabled={cambiando}
        onChange={(e) => cambiar(e.target.value)}
        className="w-full text-sm border border-gray-200 rounded-md px-2 py-1 bg-white disabled:opacity-50"
      >
        {!activa && <option value="">Elige una sucursal</option>}
        {ctx!.rol === "systemAdmin"
          ? [...porNegocio.entries()].map(([negocio, lista]) => (
              <optgroup key={negocio} label={negocio}>
                {lista.map((s) => (
                  <option key={s.id} value={s.id}>{s.nombre}</option>
                ))}
              </optgroup>
            ))
          : sucursales.map((s) => (
              <option key={s.id} value={s.id}>{s.nombre}</option>
            ))}
      </select>
      {cambiando && <p className="text-[11px] text-gray-400 mt-1">Cambiando de sucursal…</p>}
      {error && <p role="alert" className="text-[11px] text-red-600 mt-1">{error}</p>}
    </div>
  );
}
