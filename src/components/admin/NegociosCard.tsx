"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchJson } from "@/lib/api-client";

// Administración de negocios y sucursales (plan_sucursales.md Fase 3, S7):
// solo systemAdmin y solo con MULTI_SUCURSAL. La tarjeta es UX: cada acción
// la autoriza el servidor (/api/admin/negocios/**, BIZ-12).
interface Negocio {
  id: string;
  name: string;
  license_start_date: string | null;
  license_end_date: string | null;
  license_warning_days: number;
  sucursales: { id: string; nombre: string }[];
  admins: { clerkId: string; email: string; nombre: string | null }[];
}

const CLAVE = ["admin-negocios"];
const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
});

export function NegociosCard() {
  const queryClient = useQueryClient();
  const { data: negocios = [], isLoading, error } = useQuery<Negocio[]>({
    queryKey: CLAVE,
    queryFn: () => fetchJson<Negocio[]>("/api/admin/negocios"),
  });
  const [nuevo, setNuevo] = useState({ nombre: "", sucursal: "" });

  const crear = useMutation({
    mutationFn: () => fetchJson("/api/admin/negocios", json("POST", { nombre: nuevo.nombre.trim(), sucursal: nuevo.sucursal.trim() })),
    onSuccess: () => {
      setNuevo({ nombre: "", sucursal: "" });
      queryClient.invalidateQueries({ queryKey: CLAVE });
      queryClient.invalidateQueries({ queryKey: ["sucursales-contexto"] });
    },
  });

  if (isLoading) return <p className="text-[#666]">Cargando...</p>;
  if (error) return <p role="alert" className="text-sm text-red-600">Error al cargar los negocios. {error.message}</p>;

  return (
    <div className="space-y-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          crear.mutate();
        }}
        className="bg-white rounded-lg border border-[rgba(45,52,54,0.08)] p-6 space-y-3"
      >
        <h2 className="text-lg font-bold text-[#1a5f3f]">Nuevo negocio</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <label className="text-sm text-gray-700">
            Nombre del negocio
            <input
              value={nuevo.nombre}
              onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })}
              className="mt-1 w-full px-3 py-2 border border-gray-200 rounded-md"
            />
          </label>
          <label className="text-sm text-gray-700">
            Primera sucursal
            <input
              value={nuevo.sucursal}
              onChange={(e) => setNuevo({ ...nuevo, sucursal: e.target.value })}
              className="mt-1 w-full px-3 py-2 border border-gray-200 rounded-md"
            />
          </label>
        </div>
        <button
          type="submit"
          disabled={crear.isPending || nuevo.nombre.trim().length < 2 || nuevo.sucursal.trim().length < 2}
          className="bg-[#1a5f3f] text-white px-4 py-2 rounded-md disabled:opacity-50"
        >
          {crear.isPending ? "Creando..." : "Crear negocio"}
        </button>
        {crear.error && <p role="alert" className="text-sm text-red-600">{crear.error.message}</p>}
      </form>

      {negocios.length === 0 && <p className="text-sm text-gray-500">Sin negocios.</p>}
      {negocios.map((n) => (
        <TarjetaNegocio key={n.id} negocio={n} />
      ))}
    </div>
  );
}

function TarjetaNegocio({ negocio }: { negocio: Negocio }) {
  const queryClient = useQueryClient();
  const [sucursal, setSucursal] = useState("");
  const [email, setEmail] = useState("");
  const [licencia, setLicencia] = useState({
    license_end_date: negocio.license_end_date ?? "",
    license_warning_days: negocio.license_warning_days,
  });
  const refrescar = () => {
    queryClient.invalidateQueries({ queryKey: CLAVE });
    queryClient.invalidateQueries({ queryKey: ["sucursales-contexto"] });
  };

  const agregarSucursal = useMutation({
    mutationFn: () => fetchJson(`/api/admin/negocios/${negocio.id}/sucursales`, json("POST", { nombre: sucursal.trim() })),
    onSuccess: () => {
      setSucursal("");
      refrescar();
    },
  });
  const asignarAdmin = useMutation({
    mutationFn: () => fetchJson(`/api/admin/negocios/${negocio.id}/admins`, json("POST", { email: email.trim() })),
    onSuccess: () => {
      setEmail("");
      refrescar();
    },
  });
  const quitarAdmin = useMutation({
    mutationFn: (clerkId: string) => fetchJson(`/api/admin/negocios/${negocio.id}/admins/${clerkId}`, json("DELETE")),
    onSuccess: refrescar,
  });
  const guardarLicencia = useMutation({
    mutationFn: () =>
      fetchJson(
        `/api/admin/negocios/${negocio.id}`,
        json("PATCH", {
          license_end_date: licencia.license_end_date || null,
          license_warning_days: Number(licencia.license_warning_days) || 7,
        })
      ),
    onSuccess: refrescar,
  });
  const errorMsg = [agregarSucursal, asignarAdmin, quitarAdmin, guardarLicencia].find((m) => m.error)?.error?.message;

  return (
    <section aria-label={`Negocio ${negocio.name}`} className="bg-white rounded-lg border border-[rgba(45,52,54,0.08)] p-6 space-y-4">
      <h2 className="text-lg font-bold text-[#1a5f3f]">{negocio.name}</h2>

      <div>
        <h3 className="text-sm font-semibold text-gray-700 mb-1">Sucursales</h3>
        <ul className="text-sm text-gray-600 list-disc pl-5">
          {negocio.sucursales.map((s) => (
            <li key={s.id}>{s.nombre}</li>
          ))}
        </ul>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            agregarSucursal.mutate();
          }}
          className="flex flex-wrap gap-2 mt-2"
        >
          <input
            aria-label={`Nueva sucursal de ${negocio.name}`}
            placeholder="Nombre de la sucursal"
            value={sucursal}
            onChange={(e) => setSucursal(e.target.value)}
            className="flex-1 min-w-[10rem] px-3 py-1.5 border border-gray-200 rounded-md text-sm"
          />
          <button type="submit" disabled={sucursal.trim().length < 2 || agregarSucursal.isPending} className="text-sm px-3 py-1.5 rounded-md bg-gray-800 text-white disabled:opacity-50">
            Agregar sucursal
          </button>
        </form>
      </div>

      <div>
        <h3 className="text-sm font-semibold text-gray-700 mb-1">Administradores del negocio</h3>
        {negocio.admins.length === 0 && <p className="text-sm text-gray-400">Sin businessAdmin.</p>}
        <ul className="text-sm text-gray-600 space-y-1">
          {negocio.admins.map((a) => (
            <li key={a.clerkId} className="flex items-center justify-between gap-2">
              <span>{a.nombre ? `${a.nombre} (${a.email})` : a.email}</span>
              <button type="button" onClick={() => quitarAdmin.mutate(a.clerkId)} className="text-xs text-red-600 hover:underline">
                Quitar
              </button>
            </li>
          ))}
        </ul>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            asignarAdmin.mutate();
          }}
          className="flex flex-wrap gap-2 mt-2"
        >
          <input
            aria-label={`Email del nuevo administrador de ${negocio.name}`}
            type="email"
            placeholder="email@ejemplo.cl"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="flex-1 min-w-[10rem] px-3 py-1.5 border border-gray-200 rounded-md text-sm"
          />
          <button type="submit" disabled={!email.includes("@") || asignarAdmin.isPending} className="text-sm px-3 py-1.5 rounded-md bg-gray-800 text-white disabled:opacity-50">
            Asignar administrador
          </button>
        </form>
      </div>

      <div>
        <h3 className="text-sm font-semibold text-gray-700 mb-1">Licencia del negocio</h3>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            guardarLicencia.mutate();
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <label className="text-sm text-gray-600">
            Fin
            <input
              type="date"
              aria-label={`Fin de licencia de ${negocio.name}`}
              value={licencia.license_end_date}
              onChange={(e) => setLicencia({ ...licencia, license_end_date: e.target.value })}
              className="block mt-1 px-3 py-1.5 border border-gray-200 rounded-md text-sm"
            />
          </label>
          <label className="text-sm text-gray-600">
            Días de aviso
            <input
              type="number"
              min={1}
              max={90}
              value={licencia.license_warning_days}
              onChange={(e) => setLicencia({ ...licencia, license_warning_days: Number(e.target.value) })}
              className="block mt-1 w-24 px-3 py-1.5 border border-gray-200 rounded-md text-sm"
            />
          </label>
          <button type="submit" disabled={guardarLicencia.isPending} className="text-sm px-3 py-1.5 rounded-md bg-[#1a5f3f] text-white disabled:opacity-50">
            Guardar licencia
          </button>
        </form>
        <p className="text-xs text-gray-400 mt-1">Aplica a todas las sucursales del negocio.</p>
      </div>

      {errorMsg && <p role="alert" className="text-sm text-red-600">{errorMsg}</p>}
    </section>
  );
}
