"use client";

import { useState, useEffect, useRef } from "react";
import { formatDateOnlyEsCL, hoyNegocioISO } from "@/lib/dates";
import { useUser } from "@clerk/nextjs";
import { ChevronDown, Loader2 } from "lucide-react";
import MontoBoleta from "./MontoBoleta";

interface ReportsData {
  periodo: number | "hoy";
  // Día elegido en el calendario (YYYY-MM-DD) y primer día con ventas.
  fecha?: string | null;
  primeraVenta?: string | null;
  totalPeriodo: number;
  totalTransacciones: number;
  ticketPromedio: number;
  ventasPorDia: [string, { total: number; transacciones: number }][];
  topProductos: { nombre: string; cantidad: number; revenue: number; ventas?: number }[];
  topClientes: { nombre: string; total: number; compras: number }[];
  metodos: Record<string, number>;
  metodosVentas?: Record<string, number>;
  montoBoleta?: number;
  boletaPorMetodo?: Record<string, number>;
  canales: Record<string, { total: number; transacciones: number }>;
  procedencias: Record<string, { total: number; transacciones: number }>;
  prediccion7dias: number | null;
  promedioDiario: number;
}

const PERIODOS = [
  { label: "Hoy", value: "hoy" },
  { label: "7 días", value: "7" },
  { label: "30 días", value: "30" },
  { label: "90 días", value: "90" },
];

const CANALES = [
  { label: "Todos", value: "" },
  { label: "POS", value: "pos" },
  { label: "Rappi", value: "rappi" },
  { label: "PedidosYa", value: "pedidosya" },
  { label: "Uber Eats", value: "ubereats" },
];

const PROCEDENCIA_LABELS: Record<string, { label: string; color: string; hex: string }> = {
  presencial: { label: "Presencial", color: "bg-green-500",   hex: "#22c55e" },
  instagram:  { label: "Instagram",  color: "bg-pink-500",    hex: "#ec4899" },
  whatsapp:   { label: "WhatsApp",   color: "bg-emerald-500", hex: "#10b981" },
  facebook:   { label: "Facebook",   color: "bg-blue-600",    hex: "#2563eb" },
  tiktok:     { label: "TikTok",     color: "bg-gray-900",    hex: "#111827" },
  telefonico: { label: "Telefónico", color: "bg-amber-500",   hex: "#f59e0b" },
};

const CANAL_LABELS: Record<string, { label: string; hex: string }> = {
  pos:       { label: "POS",       hex: "#8b5cf6" },
  rappi:     { label: "Rappi",     hex: "#f97316" },
  pedidosya: { label: "PedidosYa", hex: "#ef4444" },
  ubereats:  { label: "Uber Eats", hex: "#16a34a" },
};

interface Vendedor {
  clerk_id: string;
  nombre: string | null;
  email: string;
}

type TipoExport = "ventas" | "metodos" | "inventario";

const nombreVendedor = (v: Vendedor) => v.nombre?.trim() || v.email;

// Para el nombre del archivo exportado: "José Pérez" → "jose-perez".
const paraArchivo = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

function fmt(n: number) {
  return `$${Math.round(n).toLocaleString("es-CL")}`;
}

const BOTON_ACTIVO = "bg-green-600 text-white";
const BOTON_INACTIVO = "bg-white text-gray-600 hover:bg-gray-50";

// Hoy o un día elegido: la predicción no aplica.
const unDia = (d: ReportsData) => d.periodo === "hoy" || !!d.fecha;

const textoVentas = (n: number) => `${n} venta${n !== 1 ? "s" : ""}`;

function BarChart({ data, color = "bg-green-500" }: {
  data: { label: string; value: number; ventas?: number }[];
  color?: string;
}) {
  // Se guarda qué barra está bajo el mouse, no sus números: el tooltip los lee
  // de `data`, así un cambio de filtro muestra el valor nuevo y si la barra
  // desaparece el tooltip se cierra.
  const [hover, setHover] = useState<{ label: string; x: number; y: number } | null>(null);
  const activa = hover ? data.find((d) => d.label === hover.label && d.ventas != null) : undefined;
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <div className="space-y-2">
      {data.map((d, i) => (
        <div key={i} className="flex items-center gap-2">
          <span className="text-xs text-gray-500 w-28 shrink-0 truncate text-right">{d.label}</span>
          <div
            data-testid={`barra-${d.label}`}
            className="flex-1 bg-gray-100 rounded h-5 overflow-hidden"
            onMouseEnter={d.ventas != null ? (e) => setHover({ label: d.label, x: e.clientX, y: e.clientY }) : undefined}
            onMouseMove={d.ventas != null ? (e) => setHover({ label: d.label, x: e.clientX, y: e.clientY }) : undefined}
            onMouseLeave={() => setHover(null)}
          >
            <div
              className={`h-full ${color} rounded transition-all`}
              style={{ width: `${(d.value / max) * 100}%` }}
            />
          </div>
          <span className="text-xs text-gray-700 w-24 shrink-0">{fmt(d.value)}</span>
        </div>
      ))}
      {hover && activa && (
        <div
          role="tooltip"
          className="fixed z-50 pointer-events-none bg-gray-900 text-white rounded-lg px-3 py-2 text-xs shadow-xl"
          style={{ left: hover.x + 14, top: hover.y - 14 }}
        >
          <p className="font-semibold">{activa.label}</p>
          <p>{textoVentas(activa.ventas!)}</p>
        </div>
      )}
    </div>
  );
}

interface PieSlice {
  key: string;
  label: string;
  hex: string;
  value: number;
  tooltipLines: string[];
}

function PieChart({ slices }: { slices: PieSlice[] }) {
  const [tooltip, setTooltip] = useState<{ slice: PieSlice; x: number; y: number } | null>(null);

  const totalAll = slices.reduce((s, p) => s + p.value, 0);
  if (totalAll === 0 || slices.length === 0)
    return <div className="text-xs text-gray-400">Sin datos</div>;

  const cx = 120, cy = 120, r = 105;
  // Ángulo de inicio de cada porción = suma de las anteriores (sin mutar una
  // variable externa dentro del map durante el render).
  const sweeps = slices.map((s) => (s.value / totalAll) * 2 * Math.PI);
  const starts = sweeps.map((_, i) => -Math.PI / 2 + sweeps.slice(0, i).reduce((a, b) => a + b, 0));

  const paths = slices.map((s, i) => {
    const pct = Math.round((s.value / totalAll) * 100);
    const sweep = sweeps[i];
    const capped = sweep >= 2 * Math.PI - 0.001 ? 2 * Math.PI - 0.001 : sweep;
    const start = starts[i];
    const end = start + capped;

    const x1 = cx + r * Math.cos(start);
    const y1 = cy + r * Math.sin(start);
    const x2 = cx + r * Math.cos(end);
    const y2 = cy + r * Math.sin(end);
    const largeArc = capped > Math.PI ? 1 : 0;
    const d = `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;

    const mid = (start + end) / 2;
    const lx = cx + r * 0.62 * Math.cos(mid);
    const ly = cy + r * 0.62 * Math.sin(mid);

    return { ...s, d, lx, ly, pct };
  });

  return (
    <div className="flex flex-col sm:flex-row gap-6 items-center">
      <div className="shrink-0">
        <svg width="240" height="240" viewBox="0 0 240 240">
          {paths.map((p) => (
            <path
              key={p.key}
              d={p.d}
              fill={p.hex}
              stroke="white"
              strokeWidth="2"
              className="cursor-pointer transition-opacity hover:opacity-80"
              onMouseEnter={(e) => setTooltip({ slice: p, x: e.clientX, y: e.clientY })}
              onMouseMove={(e) => setTooltip((t) => (t ? { ...t, x: e.clientX, y: e.clientY } : null))}
              onMouseLeave={() => setTooltip(null)}
            />
          ))}
          {paths.map((p) =>
            p.pct >= 5 ? (
              <text
                key={`lbl-${p.key}`}
                x={p.lx}
                y={p.ly}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize="12"
                fontWeight="bold"
                fill="white"
                style={{ pointerEvents: "none", userSelect: "none" }}
              >
                {p.pct}%
              </text>
            ) : null,
          )}
        </svg>
      </div>

      <div className="flex flex-col gap-2">
        {paths.map((p) => (
          <div key={p.key} className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-sm shrink-0" style={{ backgroundColor: p.hex }} />
            <p className="text-sm text-gray-700">{p.label}</p>
          </div>
        ))}
      </div>

      {tooltip && (
        <div
          className="fixed z-50 pointer-events-none bg-gray-900 text-white rounded-lg px-3 py-2 text-xs shadow-xl"
          style={{ left: tooltip.x + 14, top: tooltip.y - 14 }}
        >
          <p className="font-semibold">{tooltip.slice.label}</p>
          {tooltip.slice.tooltipLines.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        </div>
      )}
    </div>
  );
}

function DayChart({ data }: { data: [string, { total: number; transacciones: number }][] }) {
  const [tooltip, setTooltip] = useState<{
    day: string; total: number; transacciones: number; x: number; y: number;
  } | null>(null);

  if (data.length === 0)
    return <div className="text-xs text-gray-400 text-center py-8">Sin datos</div>;

  const VW = 600, VH = 130;
  const padL = 8, padR = 8, padT = 22, padB = 22;
  const innerW = VW - padL - padR;
  const innerH = VH - padT - padB;

  const maxTotal = Math.max(...data.map(([, v]) => v.total), 1);
  const maxTx    = Math.max(...data.map(([, v]) => v.transacciones), 1);
  const colW     = innerW / data.length;
  const gap      = colW * 0.25;

  const cols = data.map(([day, val], i) => ({
    day,
    total: val.total,
    transacciones: val.transacciones,
    bh:   Math.max((val.total / maxTotal) * innerH, val.total > 0 ? 2 : 0),
    dotX: padL + i * colW + colW / 2,
    dotY: padT + innerH - (val.transacciones / maxTx) * innerH,
    i,
  }));

  return (
    <>
      <div className="flex gap-4 mb-2 text-xs text-gray-400">
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-sm bg-green-500 inline-block" />
          Monto
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-4 h-0.5 bg-blue-400 inline-block rounded-full" />
          <span className="w-2 h-2 rounded-full border-2 border-blue-400 bg-white inline-block" />
          N° ventas
        </span>
      </div>

      <div className="relative w-full">
        <svg viewBox={`0 0 ${VW} ${VH}`} className="w-full" style={{ height: "140px" }}>
          {/* Bars (monto) */}
          {cols.map((c) => (
            <rect
              key={`bar-${c.i}`}
              x={padL + c.i * colW + gap / 2}
              y={padT + innerH - c.bh}
              width={colW - gap}
              height={c.bh}
              rx="2"
              fill="#22c55e"
              opacity={tooltip?.day === c.day ? 0.7 : 1}
            />
          ))}

          {/* Invisible hit areas covering full column */}
          {cols.map((c) => (
            <rect
              key={`hit-${c.i}`}
              x={padL + c.i * colW}
              y={padT}
              width={colW}
              height={innerH}
              fill="transparent"
              className="cursor-pointer"
              onMouseEnter={(e) =>
                setTooltip({ day: c.day, total: c.total, transacciones: c.transacciones, x: e.clientX, y: e.clientY })
              }
              onMouseMove={(e) =>
                setTooltip((t) => (t ? { ...t, x: e.clientX, y: e.clientY } : null))
              }
              onMouseLeave={() => setTooltip(null)}
            />
          ))}

          {/* Line (transacciones) */}
          {cols.length > 1 && (
            <polyline
              points={cols.map((c) => `${c.dotX},${c.dotY}`).join(" ")}
              fill="none"
              stroke="#60a5fa"
              strokeWidth="1.5"
              strokeLinejoin="round"
              style={{ pointerEvents: "none" }}
            />
          )}

          {/* Dots */}
          {cols.map((c) => (
            <circle
              key={`dot-${c.i}`}
              cx={c.dotX}
              cy={c.dotY}
              r="4"
              fill="white"
              stroke="#60a5fa"
              strokeWidth="2"
              style={{ pointerEvents: "none" }}
            />
          ))}

          {/* Count labels above each dot */}
          {cols.map((c) => (
            <text
              key={`lbl-${c.i}`}
              x={c.dotX}
              y={c.dotY - 7}
              textAnchor="middle"
              fontSize="9"
              fontWeight="600"
              fill="#60a5fa"
              style={{ pointerEvents: "none", userSelect: "none" }}
            >
              {c.transacciones}
            </text>
          ))}

          {/* Day labels */}
          {cols.map((c) => (
            <text
              key={`day-${c.i}`}
              x={c.dotX}
              y={VH - 4}
              textAnchor="middle"
              fontSize="9"
              fill="#9ca3af"
              style={{ pointerEvents: "none" }}
            >
              {c.day.slice(5)}
            </text>
          ))}
        </svg>

        {tooltip && (
          <div
            className="fixed z-50 pointer-events-none bg-gray-900 text-white rounded-lg px-3 py-2 text-xs shadow-xl"
            style={{ left: tooltip.x + 14, top: tooltip.y - 14 }}
          >
            <p className="font-semibold">{tooltip.day}</p>
            <p>{fmt(tooltip.total)}</p>
            <p>{tooltip.transacciones} venta{tooltip.transacciones !== 1 ? "s" : ""}</p>
          </div>
        )}
      </div>
    </>
  );
}

export default function ReportesTab() {
  // "fecha" = un día elegido en el calendario (en `fecha`).
  const [periodo, setPeriodo] = useState("30");
  const [fecha, setFecha] = useState("");
  // Opciones de "Días": se abren al pasar el mouse o al tocar el botón (tablet).
  const [menuDias, setMenuDias] = useState(false);
  const fechaRef = useRef<HTMLInputElement>(null);
  const [canal, setCanal] = useState("");
  const [vendedor, setVendedor] = useState("");
  const [vendedores, setVendedores] = useState<Vendedor[]>([]);
  const [data, setData] = useState<ReportsData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState<TipoExport | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  // Ocultar el export y el selector de vendedor al storeWorker es conveniencia
  // de UX: el control real es el servidor (GET /api/reports/export y
  // GET /api/reports?vendedor= → 403 si no es admin).
  const { user } = useUser();
  const meta = user?.publicMetadata as Record<string, unknown> | undefined;
  const isAdmin = !!(meta?.storeAdmin || meta?.systemAdmin);

  // loading vuelve a true en los handlers que cambian el filtro (no dentro del
  // efecto: setState síncrono en un efecto provoca un render en cascada).
  useEffect(() => {
    // Una respuesta atrasada de otro filtro no debe pisar la actual.
    let vigente = true;
    const params = new URLSearchParams(periodo === "fecha" ? { fecha } : { periodo });
    if (canal) params.set("canal", canal);
    if (vendedor) params.set("vendedor", vendedor);
    fetch(`/api/reports?${params}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error);
        if (!vigente) return;
        setData(d);
        setLoadError(null);
        setLoading(false);
      })
      .catch(() => {
        if (!vigente) return;
        // Sin datos: dejar los del filtro anterior los haría pasar por estos.
        setData(null);
        setLoadError("No se pudieron cargar los reportes. Intenta de nuevo.");
        setLoading(false);
      });
    return () => { vigente = false; };
  }, [periodo, fecha, canal, vendedor]);

  const hoy = hoyNegocioISO();
  const primeraVenta = data?.primeraVenta ?? undefined;

  // El campo no es controlado: al escribir a mano pasa por fechas a medias o
  // fuera de rango, que se ignoran (el servidor rechaza igual las futuras).
  function elegirFecha(valor: string) {
    if (!valor || valor > hoy || (primeraVenta && valor < primeraVenta)) return;
    if (periodo !== "fecha" || valor !== fecha) setLoading(true);
    setFecha(valor);
    setPeriodo("fecha");
  }

  useEffect(() => {
    if (!isAdmin) return;
    fetch("/api/workers")
      .then((r) => r.json())
      .then((d) => { if (Array.isArray(d)) setVendedores(d); })
      .catch(() => {}); // sin lista queda "Todos los vendedores"
  }, [isAdmin]);

  async function handleExport(tipo: TipoExport) {
    setExporting(tipo);
    setExportError(null);
    // Los CSV de ventas y de métodos de pago llevan los filtros de la pantalla.
    const params = new URLSearchParams({ tipo });
    let nombreArchivo: string = tipo;
    if (tipo !== "inventario") {
      if (periodo === "fecha") params.set("fecha", fecha);
      else params.set("periodo", periodo);
      if (canal) params.set("canal", canal);
      if (vendedor) params.set("vendedor", vendedor);
      const elegido = vendedores.find((v) => v.clerk_id === vendedor);
      nombreArchivo = [tipo === "metodos" ? "metodos-pago" : tipo, periodo === "fecha" ? fecha : periodo === "hoy" ? "hoy" : `${periodo}dias`, canal, elegido ? paraArchivo(nombreVendedor(elegido)) : ""]
        .filter(Boolean).join("-");
    }
    try {
      const res = await fetch(`/api/reports/export?${params}`);
      // Sin esto un 403/500 se descargaba como si fuera el CSV.
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(res.status === 403 ? "No tienes permiso para exportar." : body?.error ?? "Error exportando");
      }
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${nombreArchivo}-${hoyNegocioISO()}.csv`;
      a.click();
    } catch (e) {
      setExportError(`No se pudo exportar: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className="max-w-5xl">
      <div className="flex items-center justify-between mb-6">
        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Canal"
            value={canal}
            onChange={(e) => { setLoading(true); setCanal(e.target.value); }}
            className="border border-gray-200 rounded-md px-2 py-1.5 text-sm text-gray-700 bg-white"
          >
            {CANALES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          {isAdmin && (
            <select
              aria-label="Vendedor"
              value={vendedor}
              onChange={(e) => { setLoading(true); setVendedor(e.target.value); }}
              className="max-w-56 border border-gray-200 rounded-md px-2 py-1.5 text-sm text-gray-700 bg-white"
            >
              <option value="">Todos los vendedores</option>
              {vendedores.map((v) => (
                <option key={v.clerk_id} value={v.clerk_id}>
                  {nombreVendedor(v)}
                </option>
              ))}
            </select>
          )}
          {/* Período: "Días" agrupa Hoy/7/30/90 y "Fecha" muestra el día
              elegido en el mismo botón, así el ancho no cambia al filtrar. */}
          <div className="flex border border-gray-200 rounded-md">
            <div
              className="relative group"
              onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setMenuDias(false); }}
            >
              <button
                aria-haspopup="true"
                aria-expanded={menuDias}
                onClick={() => setMenuDias((v) => !v)}
                className={`flex items-center gap-1 px-3 py-1.5 text-sm font-medium rounded-l-md transition-colors ${periodo !== "fecha" ? BOTON_ACTIVO : BOTON_INACTIVO}`}
              >
                {periodo === "fecha" ? "Días" : `Días: ${PERIODOS.find((p) => p.value === periodo)?.label}`}
                <ChevronDown aria-hidden="true" className="h-4 w-4" />
              </button>
              <div className={`${menuDias ? "flex" : "hidden group-hover:flex"} absolute left-0 top-full z-20 pt-1`}>
                <div className="flex border border-gray-200 rounded-md overflow-hidden bg-white shadow-lg">
                  {PERIODOS.map((p) => (
                    <button
                      key={p.value}
                      onClick={() => {
                        if (p.value !== periodo) setLoading(true);
                        setPeriodo(p.value);
                        setMenuDias(false);
                        // Vaciar el calendario: si no, volver a elegir el mismo
                        // día no es un cambio para el navegador y no se pide.
                        if (fechaRef.current) fechaRef.current.value = "";
                      }}
                      className={`px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors ${periodo === p.value ? BOTON_ACTIVO : BOTON_INACTIVO}`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            {/* El campo de fecha va invisible sobre el botón: al tocarlo se abre
                el calendario del navegador (showPicker; en celular y tablet,
                el selector del sistema). */}
            <label
              className={`relative flex items-center border-l border-gray-200 px-3 py-1.5 text-sm font-medium rounded-r-md cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-green-500 ${periodo === "fecha" ? BOTON_ACTIVO : BOTON_INACTIVO}`}
            >
              {periodo === "fecha" ? `Fecha: ${formatDateOnlyEsCL(fecha)}` : "Fecha"}
              <input
                ref={fechaRef}
                type="date"
                aria-label="Día del reporte"
                defaultValue={fecha}
                min={primeraVenta}
                max={hoy}
                onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* sin soporte */ } }}
                onChange={(e) => elegirFecha(e.target.value)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
          </div>
          {isAdmin && (
            <>
              <button
                onClick={() => handleExport("ventas")}
                disabled={exporting === "ventas"}
                className="px-3 py-1.5 text-sm border border-gray-300 rounded-md text-gray-600 hover:bg-gray-50 disabled:opacity-50"
              >
                {exporting === "ventas" ? "Exportando..." : "↓ Ventas CSV"}
              </button>
              <button
                onClick={() => handleExport("metodos")}
                disabled={exporting === "metodos"}
                className="px-3 py-1.5 text-sm border border-gray-300 rounded-md text-gray-600 hover:bg-gray-50 disabled:opacity-50"
              >
                {exporting === "metodos" ? "Exportando..." : "↓ Métodos de Pago"}
              </button>
              <button
                onClick={() => handleExport("inventario")}
                disabled={exporting === "inventario"}
                className="px-3 py-1.5 text-sm border border-gray-300 rounded-md text-gray-600 hover:bg-gray-50 disabled:opacity-50"
              >
                {exporting === "inventario" ? "Exportando..." : "↓ Inventario CSV"}
              </button>
            </>
          )}
        </div>
      </div>
      {exportError && <p role="alert" className="text-sm text-red-700 -mt-4 mb-4">{exportError}</p>}

      {loadError && !loading && <p role="alert" className="text-sm text-red-700">{loadError}</p>}

      <div className="relative" aria-busy={loading}>
      {/* Al cambiar de filtro los datos anteriores quedan atenuados debajo del
          indicador hasta que llegan los nuevos. */}
      {loading && (
        <div role="status" className={data ? "absolute inset-x-0 top-20 z-10 flex justify-center" : "flex justify-center py-20"}>
          <span className="flex items-center gap-3 rounded-full border border-gray-200 bg-white px-5 py-3 text-sm font-medium text-gray-700 shadow-lg">
            <Loader2 aria-hidden="true" className="h-6 w-6 animate-spin text-green-600" />
            Cargando...
          </span>
        </div>
      )}

      {data && (
        <div className={`space-y-6 transition-opacity ${loading ? "opacity-40 pointer-events-none" : ""}`}>
          {/* KPIs */}
          <div className="grid grid-cols-4 gap-4">
            {[
              { label: "Total Ventas período", value: fmt(data.totalPeriodo) },
              { label: "Cantidad de Ventas", value: data.totalTransacciones.toLocaleString("es-CL") },
              { label: "Venta promedio de Venta", value: fmt(data.ticketPromedio) },
              {
                label: "Predicción prox. 7 días",
                value: data.prediccion7dias != null ? fmt(data.prediccion7dias) : unDia(data) ? "No aplica" : "Datos insuficientes",
                sub: data.prediccion7dias != null ? `~${fmt(data.promedioDiario)}/día` : unDia(data) ? "Elige 7 días o más" : "Mínimo 10 ventas requeridas",
              },
            ].map((kpi) => (
              <div key={kpi.label} className="bg-white rounded-lg border border-gray-200 p-4">
                <p className="text-xs text-gray-500 mb-1">{kpi.label}</p>
                <p className="text-xl font-bold text-gray-800">{kpi.value}</p>
                {kpi.sub && <p className="text-xs text-gray-400 mt-0.5">{kpi.sub}</p>}
              </div>
            ))}
          </div>

          <MontoBoleta monto={data.montoBoleta} porMetodo={data.boletaPorMetodo} />

          {/* Ventas por día */}
          <div className="bg-white rounded-lg border border-gray-200 p-5">
            <h2 className="text-sm font-semibold text-gray-700 mb-4">Ventas por día</h2>
            <DayChart data={data.ventasPorDia} />
          </div>

          {/* Top productos + Métodos de pago */}
          <div className="grid grid-cols-2 gap-6">
            <div className="bg-white rounded-lg border border-gray-200 p-5">
              <h2 className="text-sm font-semibold text-gray-700 mb-4">Top 10 productos (por ingresos)</h2>
              <BarChart
                data={data.topProductos.map((p) => ({ label: p.nombre, value: p.revenue, ventas: p.ventas }))}
                color="bg-green-500"
              />
            </div>

            <div className="bg-white rounded-lg border border-gray-200 p-5">
              <h2 className="text-sm font-semibold text-gray-700 mb-4">Métodos de pago</h2>
              <BarChart
                data={Object.entries(data.metodos).map(([k, v]) => ({ label: k, value: v, ventas: data.metodosVentas?.[k] }))}
                color="bg-blue-500"
              />
            </div>
          </div>

          {/* Ventas por canal + Procedencia */}
          {((data.canales && Object.keys(data.canales).length > 0) ||
            (data.procedencias && Object.keys(data.procedencias).length > 0)) && (
            <div className="grid grid-cols-2 gap-6">
              {data.canales && Object.keys(data.canales).length > 0 && (
                <div className="bg-white rounded-lg border border-gray-200 p-5">
                  <h2 className="text-sm font-semibold text-gray-700 mb-4">Ventas por canal</h2>
                  <PieChart
                    slices={Object.entries(data.canales)
                      .sort((a, b) => b[1].total - a[1].total)
                      .map(([k, v]) => ({
                        key: k,
                        label: CANAL_LABELS[k]?.label ?? k,
                        hex: CANAL_LABELS[k]?.hex ?? "#9ca3af",
                        value: v.total,
                        tooltipLines: [
                          fmt(v.total),
                          `${v.transacciones} venta${v.transacciones !== 1 ? "s" : ""}`,
                        ],
                      }))}
                  />
                </div>
              )}
              {data.procedencias && Object.keys(data.procedencias).length > 0 && (
                <div className="bg-white rounded-lg border border-gray-200 p-5">
                  <h2 className="text-sm font-semibold text-gray-700 mb-4">Procedencia de ventas</h2>
                  <PieChart
                    slices={Object.entries(data.procedencias)
                      .sort((a, b) => b[1].total - a[1].total)
                      .map(([k, v]) => ({
                        key: k,
                        label: PROCEDENCIA_LABELS[k]?.label ?? k,
                        hex: PROCEDENCIA_LABELS[k]?.hex ?? "#9ca3af",
                        value: v.total,
                        tooltipLines: [
                          fmt(v.total),
                          `${v.transacciones} venta${v.transacciones !== 1 ? "s" : ""}`,
                        ],
                      }))}
                  />
                </div>
              )}
            </div>
          )}

          {/* Top clientes */}
          <div className="bg-white rounded-lg border border-gray-200 p-5">
            <h2 className="text-sm font-semibold text-gray-700 mb-4">Top 10 clientes</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-gray-500 border-b border-gray-100">
                    <th className="pb-2 font-medium">#</th>
                    <th className="pb-2 font-medium">Cliente</th>
                    <th className="pb-2 font-medium text-right">Compras</th>
                    <th className="pb-2 font-medium text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topClientes.map((c, i) => (
                    <tr key={c.nombre} className="border-b border-gray-50 hover:bg-gray-50">
                      <td className="py-2 text-gray-400 text-xs">{i + 1}</td>
                      <td className="py-2 font-medium text-gray-700">{c.nombre}</td>
                      <td className="py-2 text-right text-gray-500">{c.compras}</td>
                      <td className="py-2 text-right font-medium text-gray-700">{fmt(c.total)}</td>
                    </tr>
                  ))}
                  {data.topClientes.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-gray-400">Sin datos</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
