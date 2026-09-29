"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchJson } from "@/lib/api-client";

// Comparación de sucursales del negocio (plan_sucursales.md S1): ventas no
// anuladas por sucursal y total del negocio (GET /api/sucursales/resumen).
interface Resumen {
  negocio: { id: string; nombre: string };
  dias: number;
  sucursales: { id: string; nombre: string; ventas: number; total: number; ticketPromedio: number }[];
  totales: { ventas: number; total: number; ticketPromedio: number };
}

const PERIODOS = [7, 30, 90, 365];
const clp = (n: number) => `$${Math.round(n).toLocaleString("es-CL")}`;

export function ComparacionSucursales() {
  const [dias, setDias] = useState(30);
  const { data, isLoading, error } = useQuery<Resumen>({
    queryKey: ["sucursales-resumen", dias],
    queryFn: () => fetchJson<Resumen>(`/api/sucursales/resumen?dias=${dias}`),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-gray-900">
          Sucursales{data ? ` — ${data.negocio.nombre}` : ""}
        </h1>
        <label className="text-sm text-gray-600 flex items-center gap-2">
          Período
          <select
            value={dias}
            onChange={(e) => setDias(Number(e.target.value))}
            className="border border-gray-200 rounded-md px-2 py-1 text-sm bg-white"
          >
            {PERIODOS.map((d) => (
              <option key={d} value={d}>Últimos {d} días</option>
            ))}
          </select>
        </label>
      </div>

      {isLoading && <p className="text-sm text-gray-400">Cargando...</p>}
      {error && <p role="alert" className="text-sm text-red-600">Error al cargar la comparación. {error.message}</p>}

      {data && data.sucursales.length === 0 && (
        <p className="text-sm text-gray-400">El negocio no tiene sucursales.</p>
      )}

      {data && data.sucursales.length > 0 && (
        <div className="overflow-x-auto rounded-lg bg-white shadow-sm">
          <table className="w-full text-sm">
            <thead className="border-b text-gray-500">
              <tr>
                <th className="text-left p-3 font-medium">Sucursal</th>
                <th className="text-right p-3 font-medium">Ventas</th>
                <th className="text-right p-3 font-medium">Total</th>
                <th className="text-right p-3 font-medium">Ticket promedio</th>
                <th className="text-right p-3 font-medium">% del total</th>
              </tr>
            </thead>
            <tbody>
              {data.sucursales.map((s) => (
                <tr key={s.id} className="border-b last:border-0">
                  <td className="p-3">{s.nombre}</td>
                  <td className="p-3 text-right">{s.ventas.toLocaleString("es-CL")}</td>
                  <td className="p-3 text-right">{clp(s.total)}</td>
                  <td className="p-3 text-right">{clp(s.ticketPromedio)}</td>
                  <td className="p-3 text-right">
                    {data.totales.total > 0 ? `${Math.round((s.total / data.totales.total) * 100)} %` : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t font-semibold">
              <tr>
                <td className="p-3">Total del negocio</td>
                <td className="p-3 text-right">{data.totales.ventas.toLocaleString("es-CL")}</td>
                <td className="p-3 text-right">{clp(data.totales.total)}</td>
                <td className="p-3 text-right">{clp(data.totales.ticketPromedio)}</td>
                <td className="p-3 text-right">{data.totales.total > 0 ? "100 %" : "—"}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
