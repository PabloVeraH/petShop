"use client";

import { useState, useCallback } from "react";
import { useUser } from "@clerk/nextjs";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ModalOverlay } from "@/components/ui/modal-overlay";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { LotesPanel } from "./components/LotesPanel";
import { ConteoFisicoModal } from "./components/ConteoFisicoModal";
import { DeshacerAperturaButton } from "./components/DeshacerAperturaButton";
import { estadoSacos, formatoSacos } from "@/lib/granel";
import { CategoriasTab } from "./components/CategoriasTab";
import { OptimizadorVencimientosTab } from "./components/OptimizadorVencimientosTab";
import { ProductoImagenesField } from "./components/ProductoImagenesField";
import { ProductoCreateSchema } from "@/lib/validation";
import { fetchJson } from "@/lib/api-client";
import type { SacoAbiertoResumen } from "@/types";
import { useValorConEspera } from "@/hooks/useValorConEspera";
import { margenProducto, margenMinimo, precioParaMargen } from "@/lib/margen";

type Producto = {
  id: string;
  nombre: string;
  sku: string;
  precio: number | null;
  costo: number | null;
  stock: number;
  stock_minimo: number;
  marca: string | null;
  peso_gramos: number | null;
  fecha_vencimiento: string | null;
  dias_alerta_expira: number;
  precio_oferta: number | null;
  en_oferta: boolean;
  categoria_id: string | null;
  codigo_barra: string | null;
  precio_venta_kg: number | null;
  imagen_url: string | null;
  imagen_url_2: string | null;
  // Granel (migración 077): gramos del saco abierto (null = sin saco abierto).
  // Desde la 096, la suma de todos los sacos abiertos, con el detalle aparte.
  saco_abierto_gramos?: number | null;
  sacos_abiertos?: SacoAbiertoResumen[];
};

type Categoria = {
  id: string;
  nombre: string;
};

type Tab = "productos" | "categorias" | "optimizador";
type AjusteModal = { producto: Producto; tipo: "entrada" | "salida" } | null;
type HistorialModal = Producto | null;

type StockMovement = {
  id: string;
  tipo: string;
  cantidad: number;
  notas: string | null;
  created_at: string;
  user_id?: string;
  user_name?: string;
};

type ProductoForm = {
  // Generado en el navegador (crypto.randomUUID()) al abrir "Nuevo producto",
  // o el id real al editar — permite que las fotos se suban a R2 organizadas
  // por producto (productos/{storeId}/{productoId}/...) antes de que la fila
  // exista en la base. Ver docs/product-images.md.
  id: string;
  nombre: string;
  sku: string;
  precio: string;
  costo: string;
  stock: string;
  stock_minimo: string;
  marca: string;
  peso_gramos: string;
  fecha_vencimiento: string;
  dias_alerta_expira: string;
  precio_oferta: string;
  en_oferta: boolean;
  categoria_id: string;
  codigo_barra: string;
  precio_venta_kg: string;
  imagen_url: string | null;
  imagen_url_2: string | null;
};

const EMPTY_FORM: ProductoForm = {
  id: "",
  nombre: "", sku: "", precio: "", costo: "",
  stock: "0", stock_minimo: "0", marca: "", peso_gramos: "",
  fecha_vencimiento: "", dias_alerta_expira: "30", precio_oferta: "", en_oferta: false,
  categoria_id: "", codigo_barra: "",
  precio_venta_kg: "",
  imagen_url: null,
  imagen_url_2: null,
};

async function getInventario(search: string, soloAlertas: boolean, soloVencimientos: boolean, desactivados: boolean): Promise<Producto[]> {
  const params = new URLSearchParams({ search });
  if (soloAlertas) params.set("alertas", "1");
  if (soloVencimientos) params.set("vencimiento", "1");
  if (desactivados) params.set("inactivos", "1");
  return fetchJson<Producto[]>(`/api/inventario?${params}`);
}

type VencimientoStatus = 'sin-fecha' | 'vigente' | 'proximo' | 'vencido';

function getVencimientoStatus(producto: Producto): VencimientoStatus {
  if (!producto.fecha_vencimiento) return 'sin-fecha';
  const diasRestantes = Math.ceil((new Date(producto.fecha_vencimiento).getTime() - new Date().getTime()) / 86400000);
  if (diasRestantes < 0) return 'vencido';
  if (diasRestantes <= (producto.dias_alerta_expira ?? 30)) return 'proximo';
  return 'vigente';
}

function formatShortDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-');
  return `${day}/${month}/${year.slice(2)}`;
}

async function getCategorias(): Promise<Categoria[]> {
  const res = await fetch("/api/categorias");
  if (!res.ok) return [];
  return res.json();
}

export default function InventoryPage() {
  const { user } = useUser();
  const meta = user?.publicMetadata as Record<string, unknown> | undefined;
  const isAdmin = !!(meta?.storeAdmin || meta?.systemAdmin);
  const isSystemAdmin = !!meta?.systemAdmin;

  const [tab, setTab] = useState<Tab>("productos");
  const [search, setSearch] = useState("");
  const [soloAlertas, setSoloAlertas] = useState(false);
  const [soloVencimientos, setSoloVencimientos] = useState(false);
  const [ajuste, setAjuste] = useState<AjusteModal>(null);
  const [ajusteCantidad, setAjusteCantidad] = useState("1");
  const [ajusteNotas, setAjusteNotas] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editando, setEditando] = useState<Producto | null>(null);
  const [form, setForm] = useState<ProductoForm>(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = useState<Producto | null>(null);
  // Resultado de "Eliminar": borrado, o solo desactivado con sus motivos.
  const [avisoEliminar, setAvisoEliminar] = useState<{ nombre: string; resultado: "eliminado" | "desactivado"; motivos: string[] } | null>(null);
  // Lista de productos desactivados, para reactivarlos (solo admin).
  const [verDesactivados, setVerDesactivados] = useState(false);
  const [historial, setHistorial] = useState<HistorialModal>(null);
  const [verLotesDe, setVerLotesDe] = useState<{
    id: string; nombre: string; dias_alerta_expira: number; stock: number; fecha_vencimiento: string | null;
  } | null>(null);
  // D22: conteo físico (solo admin) y filtro de stocks con decimales
  // heredados de S9 (granel), para encontrarlos y corregirlos por conteo.
  const [conteoDe, setConteoDe] = useState<Producto | null>(null);
  const [soloDecimales, setSoloDecimales] = useState(false);
  // Productos con margen bajo el % escrito (precio y costo con IVA), de menor a mayor.
  const [soloMargenBajo, setSoloMargenBajo] = useState(false);
  const [margenUmbral, setMargenUmbral] = useState("5");
  const queryClient = useQueryClient();

  // Busca cuando el texto deja de cambiar: antes, cada letra era una request
  // y una entrada en la caché que las invalidaciones volvían a pedir.
  const busqueda = useValorConEspera(search);
  const { data, isLoading, isError, error: inventarioError } = useQuery({
    queryKey: ["inventario", busqueda, soloAlertas, soloVencimientos, verDesactivados],
    queryFn: () => getInventario(busqueda, soloAlertas, soloVencimientos, verDesactivados),
  });

  const { data: categorias = [] } = useQuery<Categoria[]>({
    queryKey: ["categorias"],
    queryFn: getCategorias,
    staleTime: 5 * 60 * 1000,
  });

  const { data: movimientos, isLoading: loadingMovimientos } = useQuery<StockMovement[]>({
    queryKey: ["stock-movements", historial?.id],
    queryFn: () => fetchJson<StockMovement[]>(`/api/stock-movements?productoId=${historial!.id}`),
    enabled: !!historial,
  });

  // Lotes activos del producto en edición (misma key y forma que LotesPanel:
  // comparten caché e invalidaciones). Con lotes, el vencimiento vive en el
  // lote: productos.fecha_vencimiento lo recalcula un trigger con los lotes
  // vigentes (queda vacío si todos vencieron) y editarlo aquí no cambia ningún
  // lote, así que la venta seguiría bloqueada.
  const { data: lotesEditando = [] } = useQuery<unknown[]>({
    queryKey: ["lotes", editando?.id],
    queryFn: () => fetchJson<{ lotes?: unknown[] }>(`/api/lotes?producto_id=${editando!.id}`).then((d) => d.lotes ?? []),
    enabled: !!editando,
  });
  const editandoConLotes = !!editando && lotesEditando.length > 0;

  const { mutate: aplicarAjuste, isPending: guardandoAjuste, error: ajusteError, reset: resetAjusteError } = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/inventario/${ajuste!.producto.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tipo: ajuste!.tipo, cantidad: Number(ajusteCantidad), notas: ajusteNotas || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Error al ajustar stock");
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inventario"] });
      queryClient.invalidateQueries({ queryKey: ["productos"] });
      setAjuste(null); setAjusteCantidad("1"); setAjusteNotas("");
    },
  });

  // Salida de stock no puede exceder el disponible (ticket 6a5f9a8c29a2a067617111f7):
  // el backend rechaza con 422; aquí se previene y se advierte antes de enviar.
  const ajusteExcedeStock = !!ajuste && ajuste.tipo === "salida" && Number(ajusteCantidad) > ajuste.producto.stock;

  // Motivo sigue opcional (vacío es válido), pero si se escribe algo debe
  // alcanzar para trazabilidad real en el Libro Diario/auditoría (ticket
  // Trello 6a62eb3057bc5972b4ca8dcc). InventarioUpdateSchema aplica la misma
  // regla como defensa server-side.
  const ajusteMotivoError = ajusteNotas.trim().length > 0 && ajusteNotas.trim().length < 5;

  const { mutate: guardarProducto, isPending: guardandoProducto } = useMutation({
    mutationFn: async () => {
      if (!validate()) throw new Error("VALIDATION_ERROR");
      const url = editando ? `/api/productos/${editando.id}` : "/api/productos";
      const method = editando ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // El id solo se manda al crear — es el id generado en abrirNuevo()
          // bajo el cual ya se subieron las fotos a R2. Al editar, el id del
          // producto no cambia; PATCH lo toma de la URL, no del body.
          ...(editando ? {} : { id: form.id }),
          nombre: form.nombre,
          sku: form.sku,
          precio: Number(form.precio),
          costo: form.costo ? Number(form.costo) : undefined,
          stock: Number(form.stock),
          stock_minimo: Number(form.stock_minimo),
          marca: form.marca || undefined,
          peso_gramos: form.peso_gramos ? Number(form.peso_gramos) : undefined,
          fecha_vencimiento: form.fecha_vencimiento || undefined,
          dias_alerta_expira: form.fecha_vencimiento ? Number(form.dias_alerta_expira) : undefined,
          precio_oferta: form.precio_oferta ? Number(form.precio_oferta) : undefined,
          en_oferta: form.en_oferta,
          categoria_id: form.categoria_id || null,
          // Al editar se manda tal cual: "" borra el código (PATCH lo guarda
          // como null). Al crear, vacío = sin código.
          codigo_barra: editando ? form.codigo_barra : form.codigo_barra || undefined,
          precio_venta_kg: form.precio_venta_kg ? Number(form.precio_venta_kg) : null,
          imagen_url: form.imagen_url ?? null,
          imagen_url_2: form.imagen_url_2 ?? null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Error al guardar");
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inventario"] });
      queryClient.invalidateQueries({ queryKey: ["productos"] });
      setShowForm(false); setEditando(null); setForm(EMPTY_FORM); setFormError(""); setFieldErrors({});
    },
    onError: (e: Error) => {
      if (e.message === "VALIDATION_ERROR") return;
      setFormError(e.message);
    },
  });

  // El servidor decide: borra si no hay historial ni stock; si no, desactiva
  // y devuelve los motivos.
  const { mutate: eliminarProducto, isPending: eliminando, error: eliminarError, reset: resetEliminar } = useMutation({
    mutationFn: async (p: Producto) => {
      const res = await fetch(`/api/productos/${p.id}`, { method: "DELETE" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error ?? "Error al eliminar");
      return { nombre: p.nombre, resultado: d.resultado as "eliminado" | "desactivado", motivos: (d.motivos ?? []) as string[] };
    },
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: ["inventario"] });
      queryClient.invalidateQueries({ queryKey: ["productos"] });
      setConfirmDelete(null);
      setAvisoEliminar(r);
    },
  });

  const { mutate: reactivarProducto, isPending: reactivando, error: reactivarError } = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/productos/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ activo: true }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error ?? "Error al reactivar");
      return d;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["inventario"] });
      queryClient.invalidateQueries({ queryKey: ["productos"] });
    },
  });

  function abrirEditar(p: Producto) {
    setEditando(p);
    setForm({
      id: p.id,
      nombre: p.nombre, sku: p.sku,
      precio: p.precio != null ? String(p.precio) : "", costo: p.costo != null ? String(p.costo) : "",
      stock: String(p.stock), stock_minimo: String(p.stock_minimo),
      marca: p.marca ?? "", peso_gramos: p.peso_gramos != null ? String(p.peso_gramos) : "",
      fecha_vencimiento: p.fecha_vencimiento ? p.fecha_vencimiento.split("T")[0] : "",
      dias_alerta_expira: String(p.dias_alerta_expira ?? 30),
      precio_oferta: p.precio_oferta != null ? String(p.precio_oferta) : "",
      en_oferta: p.en_oferta ?? false,
      categoria_id: p.categoria_id ?? "",
      codigo_barra: p.codigo_barra ?? "",
      precio_venta_kg: p.precio_venta_kg != null ? String(p.precio_venta_kg) : "",
      imagen_url: p.imagen_url ?? null,
      imagen_url_2: p.imagen_url_2 ?? null,
    });
    setFormError("");
    setFieldErrors({});
    setShowForm(true);
  }

  function abrirNuevo() {
    // Se genera acá (no al crear el producto) para que las fotos puedan
    // subirse a R2 organizadas por producto desde el primer clic en el
    // selector de archivo, antes de que la fila exista en la base.
    setEditando(null);
    setForm({ ...EMPTY_FORM, id: crypto.randomUUID() });
    setFormError("");
    setFieldErrors({});
    setShowForm(true);
  }

  const umbral = margenUmbral.trim() === "" ? NaN : Number(margenUmbral);
  const umbralValido = umbral >= 0 && umbral < 100;
  let productos = (data ?? []).filter((p) => !soloDecimales || !Number.isInteger(Number(p.stock)));
  if (soloMargenBajo) {
    productos = umbralValido
      ? productos
          .map((p) => ({ p, m: margenProducto(p) }))
          .filter(({ m }) => m && margenMinimo(m) < umbral)
          .sort((a, b) => margenMinimo(a.m!) - margenMinimo(b.m!))
          .map(({ p }) => p)
      : [];
  }
  const sinCosto = soloMargenBajo ? (data ?? []).filter((p) => !(Number(p.costo) > 0)).length : 0;
  const totalAlertas = data?.filter((p) => p.stock <= p.stock_minimo).length ?? 0;

  function validate(): boolean {
    const payload = {
      nombre: form.nombre,
      sku: form.sku,
      precio: Number(form.precio),
      costo: form.costo ? Number(form.costo) : undefined,
      stock: Number(form.stock),
      stock_minimo: Number(form.stock_minimo),
      marca: form.marca || undefined,
      peso_gramos: form.peso_gramos ? Number(form.peso_gramos) : undefined,
      fecha_vencimiento: form.fecha_vencimiento || undefined,
      dias_alerta_expira: form.fecha_vencimiento ? Number(form.dias_alerta_expira) : undefined,
      precio_oferta: form.precio_oferta ? Number(form.precio_oferta) : undefined,
      en_oferta: form.en_oferta,
      categoria_id: form.categoria_id || null,
      codigo_barra: form.codigo_barra || undefined,
      precio_venta_kg: form.precio_venta_kg ? Number(form.precio_venta_kg) : null,
    };
    const parsed = ProductoCreateSchema.safeParse(payload);
    if (parsed.success) {
      setFieldErrors({});
      return true;
    }
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path[0] as string;
      if (!errors[path]) errors[path] = issue.message;
    }
    setFieldErrors(errors);
    return false;
  }

  const setF = (k: keyof ProductoForm) => (e: React.ChangeEvent<HTMLInputElement>) => {
    if (k === "en_oferta") {
      setForm((f) => ({ ...f, [k]: (e.target as HTMLInputElement).checked }));
    } else {
      setForm((f) => ({ ...f, [k]: e.target.value }));
    }
  };

  const cerrarForm = useCallback(() => {
    setShowForm(false); setEditando(null); setForm(EMPTY_FORM); setFormError(""); setFieldErrors({});
  }, []);
  return (
    <div className="flex flex-col gap-4 h-full">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-gray-900">Inventario</h1>
        {tab === "productos" && (
          <div className="flex items-center gap-2">
            {totalAlertas > 0 && !soloAlertas && (
              <span className="text-xs font-medium text-red-600 bg-red-50 px-3 py-1 rounded-full">
                {totalAlertas} bajo stock mínimo
              </span>
            )}
            <Button variant="outline" size="sm" onClick={() => window.location.href = "/inventory/import"}>
              Importar
            </Button>
            <Button size="sm" onClick={abrirNuevo}>+ Nuevo producto</Button>
          </div>
        )}
      </div>

      {isAdmin && (
        <div className="flex border-b border-gray-200">
          {(["productos", "categorias", "optimizador"] as Tab[]).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors capitalize ${
                tab === t
                  ? "border-green-600 text-green-700"
                  : "border-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              {t === "productos" ? "Productos" : t === "categorias" ? "Categorías" : "Optimizador Vencimientos con IA"}
            </button>
          ))}
        </div>
      )}

       {tab === "categorias" && <CategoriasTab />}
       {tab === "optimizador" && <OptimizadorVencimientosTab />}

      {tab === "productos" && (
      <>
      <div className="flex gap-2">
        <Input
          placeholder="Buscar por nombre o SKU..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-sm"
        />
        <Button
          variant={soloAlertas ? "default" : "outline"}
          size="sm"
          onClick={() => setSoloAlertas((v) => !v)}
        >
          Solo alertas
        </Button>
        <Button
          variant={soloVencimientos ? "default" : "outline"}
          size="sm"
          onClick={() => setSoloVencimientos((v) => !v)}
        >
          Solo vencimientos
        </Button>
        {isAdmin && (
          <Button
            variant={soloDecimales ? "default" : "outline"}
            size="sm"
            onClick={() => setSoloDecimales((v) => !v)}
          >
            Con decimales
          </Button>
        )}
        {isAdmin && (
          <Button
            variant={soloMargenBajo ? "default" : "outline"}
            size="sm"
            onClick={() => setSoloMargenBajo((v) => !v)}
          >
            Margen bajo
          </Button>
        )}
        {isAdmin && (
          <Button
            variant={verDesactivados ? "default" : "outline"}
            size="sm"
            onClick={() => setVerDesactivados((v) => !v)}
          >
            Desactivados
          </Button>
        )}
        {isAdmin && soloMargenBajo && (
          <label className="flex items-center gap-1 text-sm text-gray-600">
            menor a
            <input
              type="number"
              min={0}
              max={99.9}
              step="0.1"
              value={margenUmbral}
              onChange={(e) => setMargenUmbral(e.target.value)}
              aria-label="Margen mínimo (%)"
              className="w-16 border border-gray-300 rounded-md px-2 py-1 text-sm text-right focus:outline-none focus:ring-2 focus:ring-green-500"
            />
            %
          </label>
        )}
      </div>
      {verDesactivados && (
        <p className="text-xs text-gray-500 -mt-2">
          Productos desactivados: no aparecen en el POS. &quot;Reactivar&quot; los devuelve con su stock y precios.
        </p>
      )}
      {reactivarError && <p role="alert" className="text-xs text-red-500 -mt-2">{reactivarError.message}</p>}
      {soloMargenBajo && (
        <p className="text-xs text-gray-500 -mt-2">
          Margen = (precio − costo) ÷ precio, ambos con IVA (con oferta activa, el precio de oferta; a granel, por kilo).
          Precio sugerido = costo ÷ (1 − margen).{sinCosto > 0 && ` ${sinCosto} producto${sinCosto === 1 ? "" : "s"} sin costo no se revisa${sinCosto === 1 ? "" : "n"}.`}
        </p>
      )}

      <div className="flex-1 overflow-auto rounded-lg bg-white shadow-sm">
        {isLoading && <p className="text-sm text-gray-400 p-4 text-center">Cargando...</p>}
        {isError && (
          <p role="alert" className="text-sm text-red-500 p-4 text-center">
            Error al cargar inventario. {inventarioError?.message}
          </p>
        )}
        {!isLoading && !isError && productos.length === 0 && (
          <p className="text-sm text-gray-400 p-4 text-center">
            {verDesactivados && !soloMargenBajo ? "Sin productos desactivados" : soloMargenBajo ? (umbralValido ? `Sin productos bajo ${umbral}% de margen` : "Escribe un margen entre 0 y 99,9") : soloDecimales ? "Sin productos con stock decimal" : soloAlertas ? "Sin productos en alerta" : soloVencimientos ? "Sin productos con vencimiento" : "Sin productos"}
          </p>
        )}
        {!isLoading && !isError && productos.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Producto</TableHead>
                <TableHead>SKU</TableHead>
                <TableHead className="text-right">Precio (c/IVA)</TableHead>
                {soloMargenBajo && <TableHead className="text-right">Costo (c/IVA)</TableHead>}
                {soloMargenBajo && <TableHead className="text-right">Margen</TableHead>}
                {soloMargenBajo && <TableHead className="text-right">Precio sugerido</TableHead>}
                <TableHead className="text-right">Stock</TableHead>
                <TableHead className="text-right">Mín.</TableHead>
                <TableHead>Vencimiento</TableHead>
                <TableHead>Estado</TableHead>
                {isAdmin && !verDesactivados && <TableHead>Ajustar</TableHead>}
                {isAdmin && <TableHead></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {productos.map((p) => {
                const enAlerta = p.stock <= p.stock_minimo;
                const vencStatus = getVencimientoStatus(p);
                const diasRestantes = p.fecha_vencimiento
                  ? Math.ceil((new Date(p.fecha_vencimiento).getTime() - new Date().getTime()) / 86400000)
                  : null;
                return (
                  <TableRow key={p.id} className={enAlerta || vencStatus === 'vencido' ? "bg-red-50" : vencStatus === 'proximo' ? "bg-amber-50" : undefined}>
                    <TableCell className="font-medium max-w-[200px] truncate">{p.nombre}</TableCell>
                    <TableCell className="text-gray-500 text-sm max-w-[100px] truncate">{p.sku}</TableCell>
                    <TableCell className="text-right">{p.precio != null ? `$${p.precio.toLocaleString("es-CL")}` : <span className="text-gray-400 text-xs">Sin precio</span>}{p.en_oferta && p.precio_oferta && <span className="text-xs text-red-500 ml-1">${p.precio_oferta}</span>}</TableCell>
                    {soloMargenBajo && (() => {
                      const m = margenProducto(p)!;
                      const costoKg = p.peso_gramos ? (Number(p.costo) * 1000) / p.peso_gramos : 0;
                      const sugerido = precioParaMargen(Number(p.costo), umbral);
                      const sugeridoKg = precioParaMargen(costoKg, umbral);
                      const color = (v: number) => (v < 0 ? "text-red-600" : v === 0 ? "text-amber-600" : "text-gray-800");
                      return (
                        <>
                          <TableCell className="text-right">${Number(p.costo).toLocaleString("es-CL")}</TableCell>
                          <TableCell className="text-right whitespace-nowrap">
                            {m.unidad != null && <span className={`font-medium ${color(m.unidad)}`}>{m.unidad.toLocaleString("es-CL")}%</span>}
                            {m.granel != null && <span className={`block text-[11px] ${color(m.granel)}`}>granel {m.granel.toLocaleString("es-CL")}%</span>}
                          </TableCell>
                          <TableCell className="text-right whitespace-nowrap">
                            {m.unidad != null && sugerido != null && <span>${sugerido.toLocaleString("es-CL")}</span>}
                            {m.granel != null && sugeridoKg != null && <span className="block text-[11px] text-blue-600">${sugeridoKg.toLocaleString("es-CL")}/kg</span>}
                          </TableCell>
                        </>
                      );
                    })()}
                    <TableCell className="text-right font-medium">
                      {p.stock}
                      {(p.precio_venta_kg ?? 0) > 0 && (p.peso_gramos ?? 0) > 0 && (() => {
                        const s = estadoSacos(p);
                        return <span className="block text-[11px] font-normal text-blue-600" title={s.residuo > 0 ? "Stock con decimales sin saco abierto: corrígelo con Conteo físico" : undefined}>{formatoSacos(s.cerrados, s.gramosAbiertos, s.residuo)}</span>;
                      })()}
                    </TableCell>
                    <TableCell className="text-right text-gray-500">{p.stock_minimo}</TableCell>
                    <TableCell>
                      {vencStatus === 'sin-fecha' && (
                        <span className="text-sm text-gray-400">—</span>
                      )}
                      {vencStatus === 'vigente' && (
                        <span className="text-sm font-medium text-green-600">
                          vence {formatShortDate(p.fecha_vencimiento!)}
                        </span>
                      )}
                      {vencStatus === 'proximo' && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full">
                          ⚠ {diasRestantes} dias
                        </span>
                      )}
                      {vencStatus === 'vencido' && p.stock > 0 && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium bg-red-100 text-red-700 px-2 py-0.5 rounded-full">
                          ✕ Vencido
                        </span>
                      )}
                      {vencStatus === 'vencido' && p.stock === 0 && (
                        <span className="text-sm text-gray-400">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {/* Sin unidades no hay nada vencido (la columna de vencimiento muestra "—"). */}
                      {p.stock <= 0
                        ? <Badge variant="destructive">Sin stock</Badge>
                        : vencStatus === 'vencido'
                        ? <Badge variant="destructive">Vencido</Badge>
                        : enAlerta
                          ? <Badge variant="destructive">Bajo stock</Badge>
                          : <div className="flex gap-1 flex-wrap">
                            {!p.precio && <Badge variant="outline" className="text-amber-700 border-amber-400">Sin precio</Badge>}
                            {!p.costo && <Badge variant="outline" className="text-gray-500 border-gray-300">Sin costo</Badge>}
                            {p.precio && p.costo && <Badge variant="secondary">OK</Badge>}
                          </div>}
                    </TableCell>
                    {/* Ajuste +/− y conteo: solo admin (S11/D22). Es una
                        conveniencia de UX — el control real es el servidor
                        (PATCH /api/inventario/[id] y POST .../conteo exigen
                        storeAdmin/systemAdmin). */}
                    {isAdmin && !verDesactivados && (
                    <TableCell>
                      <div className="flex gap-1">
                        <button
                          onClick={() => { setAjuste({ producto: p, tipo: "entrada" }); setAjusteCantidad("1"); setAjusteNotas(""); resetAjusteError(); }}
                          className="px-1.5 py-0.5 text-[11px] rounded bg-green-50 text-green-700 hover:bg-green-100 border border-green-200"
                        >+</button>
                        <button
                          onClick={() => { setAjuste({ producto: p, tipo: "salida" }); setAjusteCantidad("1"); setAjusteNotas(""); resetAjusteError(); }}
                          className="px-1.5 py-0.5 text-[11px] rounded bg-red-50 text-red-700 hover:bg-red-100 border border-red-200"
                        >−</button>
                      </div>
                    </TableCell>
                    )}
                    {isAdmin && verDesactivados && (
                      <TableCell className="whitespace-nowrap">
                        <button
                          onClick={() => reactivarProducto(p.id)}
                          disabled={reactivando}
                          className="text-[11px] text-green-700 hover:underline px-1 disabled:opacity-50"
                        >Reactivar</button>
                      </TableCell>
                    )}
                    {isAdmin && !verDesactivados && (
                      <TableCell className="whitespace-nowrap">
                        <div className="flex gap-0.5 items-center">
                          <button onClick={() => abrirEditar(p)} className="text-[11px] text-blue-500 hover:underline px-1">Editar</button>
                          <button onClick={() => setHistorial(p)} className="text-[11px] text-gray-500 hover:underline px-1">Historial</button>
                          <button onClick={() => setConteoDe(p)} className="text-[11px] text-emerald-700 hover:underline px-1">Conteo</button>
                          <button onClick={() => setVerLotesDe({ id: p.id, nombre: p.nombre, dias_alerta_expira: p.dias_alerta_expira ?? 30, stock: p.stock, fecha_vencimiento: p.fecha_vencimiento })} className="text-[11px] text-purple-600 hover:underline px-1">Lotes</button>
                          <button onClick={() => { resetEliminar(); setConfirmDelete(p); }} className="text-[11px] text-red-500 hover:underline px-1">Eliminar</button>
                          {p.saco_abierto_gramos != null && <DeshacerAperturaButton productoId={p.id} varios={(p.sacos_abiertos?.length ?? 0) > 1} />}
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </div>

      {/* Modal crear/editar producto */}
      {showForm && (
        <ModalOverlay open onClose={cerrarForm}>
          <div className="bg-white rounded-lg shadow-xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto m-4">
            <h3 className="text-base font-semibold text-gray-800 mb-4">
              {editando ? `Editar: ${editando.nombre}` : "Nuevo producto"}
            </h3>
            <form noValidate className="space-y-3 max-h-[60vh] overflow-y-auto" onSubmit={(e) => { e.preventDefault(); guardarProducto(); }}>
              <ProductoImagenesField
                imagenUrl={form.imagen_url}
                imagenUrl2={form.imagen_url_2}
                productoId={form.id}
                onChange={(field, value) => setForm((f) => ({ ...f, [field]: value }))}
              />
              {([
                { label: "Nombre *", key: "nombre" as const, placeholder: "Alimento Premium Perro 15kg", required: true },
                { label: "SKU *", key: "sku" as const, placeholder: "PRD-001", required: true },
                { label: "Código de barra", key: "codigo_barra" as const, placeholder: "7891234567890" },
                { label: "Precio venta c/IVA *", key: "precio" as const, placeholder: "19990", type: "number", required: true },
                { label: "Costo c/IVA (opcional)", key: "costo" as const, placeholder: "12000", type: "number" },
                { label: "Stock inicial", key: "stock" as const, placeholder: "0", type: "number" },
                { label: "Stock mínimo", key: "stock_minimo" as const, placeholder: "5", type: "number" },
                { label: "Marca", key: "marca" as const, placeholder: "ProCan" },
                { label: "Peso (gramos)", key: "peso_gramos" as const, placeholder: "15000", type: "number" },
                { label: "Fecha vencimiento (opcional)", key: "fecha_vencimiento" as const, type: "date" },
              ] satisfies { label: string; key: keyof ProductoForm; placeholder?: string; type?: string; required?: boolean }[])
                .filter(({ key }) => !(editandoConLotes && key === "fecha_vencimiento"))
                .map(({ label, key, placeholder, type, required }) => (
                <div key={key}>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
                  <input
                    required={required}
                    type={type ?? "text"}
                    value={form[key]}
                    onChange={(e) => {
                      setF(key)(e);
                      if (fieldErrors[key]) setFieldErrors((prev) => ({ ...prev, [key]: "" }));
                    }}
                    onBlur={() => {
                      if (required && !form[key]) {
                        setFieldErrors((prev) => ({ ...prev, [key]: "Campo obligatorio" }));
                      }
                    }}
                    placeholder={placeholder}
                    className={`w-full border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500 ${fieldErrors[key] ? "border-red-400" : "border-gray-300"}`}
                  />
                  {fieldErrors[key] && <p className="text-xs text-red-500 mt-1">{fieldErrors[key]}</p>}
                </div>
              ))}
              {editandoConLotes && (
                <div className="rounded-md border border-purple-200 bg-purple-50 p-3">
                  <p className="text-xs text-purple-800">
                    Este producto usa lotes: la fecha de vencimiento se edita en cada lote.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setVerLotesDe({
                        id: editando!.id, nombre: editando!.nombre, dias_alerta_expira: editando!.dias_alerta_expira ?? 30,
                        stock: editando!.stock, fecha_vencimiento: editando!.fecha_vencimiento,
                      });
                      cerrarForm();
                    }}
                    className="mt-1 text-xs font-medium text-purple-700 hover:underline"
                  >
                    Editar vencimiento en Lotes
                  </button>
                </div>
              )}
              {form.fecha_vencimiento && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Días de alerta</label>
                  <input type="number" min={1} value={form.dias_alerta_expira} onChange={(e) => setForm(f => ({ ...f, dias_alerta_expira: e.target.value }))}
                    className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                </div>
              )}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Categoría</label>
                <select
                  value={form.categoria_id}
                  onChange={(e) => setForm((f) => ({ ...f, categoria_id: e.target.value }))}
                  className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
                >
                  <option value="">Sin categoría</option>
                  {categorias.map((c) => (
                    <option key={c.id} value={c.id}>{c.nombre}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Precio oferta c/IVA (opcional)</label>
                <input type="number" step="0.01" value={form.precio_oferta} onChange={(e) => setForm(f => ({ ...f, precio_oferta: e.target.value }))}
                  placeholder="Precio rebajado c/IVA"
                  className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Precio venta por kg (granel)</label>
                <input type="number" step="0.01" value={form.precio_venta_kg} onChange={(e) => setForm(f => ({ ...f, precio_venta_kg: e.target.value }))}
                  placeholder="3500"
                  className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
              </div>
              {form.precio_venta_kg && Number(form.precio_venta_kg) > 0 && (
                <p className="text-xs text-blue-600 mt-1">
                  Este producto podrá venderse a granel en el POS
                </p>
              )}
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.en_oferta}
                  onChange={(e) => setForm(f => ({ ...f, en_oferta: e.target.checked }))}
                  id="en-oferta"
                  disabled={!form.precio_oferta || Number(form.precio_oferta) <= 0}
                  className="rounded border-gray-300 disabled:opacity-40 disabled:cursor-not-allowed"
                />
                <label htmlFor="en-oferta" className={`text-sm font-medium cursor-pointer ${!form.precio_oferta || Number(form.precio_oferta) <= 0 ? 'text-gray-400' : 'text-gray-700'}`}>
                  Activar oferta
                </label>
              </div>
              {formError && <p className="text-xs text-red-500 mt-3">{formError}</p>}
              <div className="flex gap-2 mt-5">
                <Button variant="outline" type="button" onClick={cerrarForm} className="flex-1">
                  Cancelar
                </Button>
                <Button type="submit" disabled={guardandoProducto} className="flex-1">
                  {guardandoProducto ? "Guardando..." : editando ? "Guardar cambios" : "Crear producto"}
                </Button>
              </div>
            </form>
          </div>
        </ModalOverlay>
      )}

      {/* Modal ajuste de stock */}
      {ajuste && (
        <ModalOverlay open onClose={function() { setAjuste(null); setAjusteCantidad(""); setAjusteNotas(""); }}>
        <div className="bg-white rounded-lg shadow-xl p-6 w-full max-w-sm m-4">
            <h3 className="text-base font-semibold text-gray-800 mb-1">
              {ajuste!.tipo === "entrada" ? "Entrada de stock" : "Salida de stock"}
            </h3>
            <p className="text-sm text-gray-500 mb-4">{ajuste!.producto.nombre} — stock actual: {ajuste!.producto.stock}</p>
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Cantidad</label>
                <input type="number" min={1} max={ajuste!.tipo === "salida" ? ajuste!.producto.stock : undefined}
                  value={ajusteCantidad} onChange={(e) => setAjusteCantidad(e.target.value)}
                  className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Motivo (opcional)</label>
                <input type="text" value={ajusteNotas} onChange={(e) => setAjusteNotas(e.target.value)}
                  placeholder="Ej: conteo físico, devolución, merma..."
                  maxLength={255}
                  className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500" />
                <div className="flex justify-between text-xs mt-1">
                  <span className={ajusteMotivoError ? "text-red-500" : "text-transparent"}>
                    {ajusteMotivoError ? "El motivo debe tener al menos 5 caracteres" : "-"}
                  </span>
                  <span className="text-gray-400">{ajusteNotas.length}/255</span>
                </div>
              </div>
            </div>
            {ajusteExcedeStock && (
              <p className="text-xs text-red-500 mt-3">Stock insuficiente: disponible {ajuste!.producto.stock}</p>
            )}
            {ajusteError && !ajusteExcedeStock && (
              <p className="text-xs text-red-500 mt-3">{ajusteError.message}</p>
            )}
            <div className="flex gap-2 mt-5">
              <Button variant="outline" onClick={() => setAjuste(null)} className="flex-1">Cancelar</Button>
              <Button onClick={() => aplicarAjuste()} disabled={guardandoAjuste || !ajusteCantidad || Number(ajusteCantidad) <= 0 || ajusteExcedeStock || ajusteMotivoError}
                className={`flex-1 ${ajuste!.tipo === "salida" ? "bg-red-600 hover:bg-red-700" : ""}`}>
                {guardandoAjuste ? "Guardando..." : ajuste!.tipo === "entrada" ? "Agregar" : "Descontar"}
              </Button>
            </div>
          </div>
        </ModalOverlay>
      )}

      {/* Modal historial de movimientos */}
      {historial && (
        <ModalOverlay open onClose={function() { setHistorial(null); }}>
        <div className="bg-white rounded-lg shadow-xl p-6 w-full max-w-md max-h-[80vh] flex flex-col m-4">
          <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-gray-800">Historial: {historial!.nombre}</h3>
              <button onClick={() => setHistorial(null)} className="text-gray-400 hover:text-gray-600 text-lg leading-none">×</button>
            </div>
            <div className="overflow-y-auto flex-1">
              {loadingMovimientos && <p className="text-sm text-gray-400 text-center py-4">Cargando...</p>}
              {!loadingMovimientos && (!movimientos || movimientos.length === 0) && (
                <p className="text-sm text-gray-400 text-center py-4">Sin movimientos registrados</p>
              )}
              {movimientos && movimientos.length > 0 && (
                <table className="w-full text-sm">
                    <thead>
                      <tr className="text-xs text-gray-500 border-b">
                        <th className="text-left py-1">Fecha</th>
                        <th className="text-left py-1">Tipo</th>
                        <th className="text-right py-1">Cant.</th>
                        <th className="text-left py-1 pl-3">Motivo</th>
                        <th className="text-left py-1 pl-3">Usuario</th>
                      </tr>
                    </thead>
                  <tbody>
                    {movimientos.map((m) => (
                      <tr key={m.id} className="border-b last:border-0">
                        <td className="py-1.5 text-gray-500 text-xs">
                          {new Date(m.created_at).toLocaleDateString("es-CL")}
                        </td>
                        <td className="py-1.5">
                          {/* Color por el signo, no por el tipo: un ajuste_conteo positivo no es una salida. */}
                          <span className={`text-xs font-medium ${m.cantidad > 0 ? "text-green-600" : m.cantidad < 0 ? "text-red-500" : "text-gray-500"}`}>
                            {m.tipo}
                          </span>
                        </td>
                        <td className={`py-1.5 text-right font-medium ${m.cantidad > 0 ? "text-green-700" : "text-red-600"}`}>
                          {m.cantidad > 0 ? `+${m.cantidad}` : m.cantidad}
                        </td>
                        <td className="py-1.5 pl-3 text-gray-500 text-xs">{m.notas ?? "—"}</td>
                        <td className="py-1.5 pl-3 text-gray-500 text-xs">{m.user_name ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="pt-4">
              <Button variant="outline" onClick={() => setHistorial(null)} className="w-full">Cerrar</Button>
            </div>
          </div>
        </ModalOverlay>
      )}

      {/* Confirmar eliminar (solo admin; el servidor también lo exige) */}
      {confirmDelete && (
        <ModalOverlay open onClose={() => setConfirmDelete(null)}>
          <div className="bg-white rounded-lg shadow-xl p-6 w-full max-w-sm m-4">
            <h3 className="text-base font-semibold text-gray-800 mb-2">¿Está seguro?</h3>
            <p className="text-sm text-gray-500 mb-4">
              Esto borrará <strong>{confirmDelete.nombre}</strong> de la tienda, junto con sus fotos.
              Si tiene ventas, stock u otro historial, no se borrará: solo se desactivará.
            </p>
            {eliminarError && <p role="alert" className="text-xs text-red-500 mb-3">{eliminarError.message}</p>}
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setConfirmDelete(null)} className="flex-1">Cancelar</Button>
              <Button variant="destructive" onClick={() => eliminarProducto(confirmDelete)} disabled={eliminando} className="flex-1">
                {eliminando ? "Eliminando..." : "Eliminar"}
              </Button>
            </div>
          </div>
        </ModalOverlay>
      )}

      {/* Resultado de eliminar */}
      {avisoEliminar && (
        <ModalOverlay open onClose={() => setAvisoEliminar(null)}>
          <div className="bg-white rounded-lg shadow-xl p-6 w-full max-w-sm m-4">
            {avisoEliminar.resultado === "eliminado" ? (
              <>
                <h3 className="text-base font-semibold text-gray-800 mb-2">Producto eliminado</h3>
                <p className="text-sm text-gray-500 mb-4"><strong>{avisoEliminar.nombre}</strong> se borró de la tienda.</p>
              </>
            ) : (
              <>
                <h3 className="text-base font-semibold text-gray-800 mb-2">Producto desactivado</h3>
                <p className="text-sm text-gray-500 mb-4">
                  <strong>{avisoEliminar.nombre}</strong> tiene {avisoEliminar.motivos.join(", ")}, por lo que no se eliminará y solo se desactivará.
                  Puedes reactivarlo desde &quot;Desactivados&quot;.
                </p>
              </>
            )}
            <Button onClick={() => setAvisoEliminar(null)} className="w-full">Entendido</Button>
          </div>
        </ModalOverlay>
      )}

      {/* Modal LotesPanel */}
      {verLotesDe && (
        <ModalOverlay open onClose={() => setVerLotesDe(null)}>
          <div className="bg-white rounded-lg shadow-xl p-6 w-full max-w-2xl max-h-[85vh] overflow-y-auto m-4">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-gray-800">Lotes: {verLotesDe.nombre}</h3>
              <button onClick={() => setVerLotesDe(null)} className="text-gray-400 hover:text-gray-600 text-lg leading-none">×</button>
            </div>
            <LotesPanel
              productoId={verLotesDe.id}
              storeId=""
              diasAlerta={verLotesDe.dias_alerta_expira}
              esSoloLectura={!isAdmin}
              puedeAgregarLote={isSystemAdmin}
              stockProducto={verLotesDe.stock}
              fechaVencimientoProducto={verLotesDe.fecha_vencimiento}
            />
          </div>
        </ModalOverlay>
      )}

      {/* Modal conteo físico (D22) */}
      {conteoDe && (
        <ConteoFisicoModal producto={conteoDe} onClose={() => setConteoDe(null)} />
      )}
      </>
      )}
    </div>
  );
}
