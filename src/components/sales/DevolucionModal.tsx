"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ModalOverlay } from "@/components/ui/modal-overlay";
import { montoDevolucionGranel } from "@/lib/granel";
import { autoFormatRUT } from "@/lib/rut";
import { validateRUT } from "@/lib/validation";
import { getClienteByRUT } from "@/app/(app)/pos/api";
import { ClienteCreateForm } from "@/app/(app)/customers/components/ModalClienteCreate";

interface DevolucionItem {
  id: string;
  cantidad: number;
  precio_unitario: number;
  subtotal: number;
  productos: { nombre: string } | null;
  // XOR con productos (migración 068): una línea de servicio trae productos
  // en null y servicios con su nombre — sin este campo, un ítem de servicio
  // se mostraba como "Producto" genérico en vez de su nombre real.
  servicios?: { nombre: string } | null;
  // Granel (migración 077/078): cantidad en kg. La línea se devuelve completa
  // (lo pendiente); los gramos vuelven al saco abierto (G7).
  es_granel?: boolean;
  gramos?: number | null;
}

interface DevolucionModalProps {
  isOpen: boolean;
  ventaId: string;
  ventaTotal: number;
  descuento?: number;
  items: DevolucionItem[];
  clienteId: string | null;
  onClose: () => void;
  onSuccess: () => void;
}

export function DevolucionModal({
  isOpen,
  ventaId,
  items,
  descuento = 0,
  clienteId,
  onClose,
  onSuccess,
}: DevolucionModalProps) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState<1 | 2>(1);
  const [selectedItems, setSelectedItems] = useState<Record<string, { cantidad: number; restituir: boolean }>>({});
  const [tipoReembolso, setTipoReembolso] = useState<"saldo_a_favor" | "reembolso_directo">("saldo_a_favor");
  const [metodoReembolso, setMetodoReembolso] = useState("efectivo");
  const [motivo, setMotivo] = useState("");
  const [showSuccess, setShowSuccess] = useState(false);
  const [numeroNc, setNumeroNc] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  // Dueño de la NC (migración 093): toda NC es de un cliente y solo él la usa.
  // Si la venta no tenía cliente, el cajero lo busca por RUT aquí.
  const [rutDueno, setRutDueno] = useState("");
  const [creado, setCreado] = useState<{ id: string; nombre: string } | null>(null);
  const [registrando, setRegistrando] = useState(false);
  const rutValido = validateRUT(rutDueno);
  // Misma búsqueda y query key que el POS (ModalCliente).
  const { data: encontrado, isLoading: buscandoDueno, error: errorBusqueda } = useQuery({
    queryKey: ["cliente", rutDueno],
    queryFn: () => getClienteByRUT(rutDueno),
    enabled: !clienteId && rutValido,
    retry: false,
  });
  const dueno = creado ?? (rutValido && encontrado ? { id: encontrado.id, nombre: encontrado.nombre } : null);
  const clienteNc = clienteId ?? dueno?.id ?? null;

  const { mutate: crearNC, isPending } = useMutation({
    mutationFn: async () => {
      const itemsParaEnviar = Object.entries(selectedItems)
        .filter(([_, data]) => data.cantidad > 0)
        .map(([itemId, data]) => ({
          ventaItemId: itemId,
          cantidadDevuelta: data.cantidad,
          restituirStock: data.restituir,
        }));

      if (itemsParaEnviar.length === 0) throw new Error("Selecciona al menos un ítem");

      const res = await fetch("/api/notas-credito", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ventaId,
          items: itemsParaEnviar,
          tipoReembolso,
          metodoReembolso: tipoReembolso === "reembolso_directo" ? metodoReembolso : null,
          motivo: motivo || null,
          // Solo si la venta no tenía cliente: si lo tiene, la NC es suya.
          ...(clienteId ? {} : { clienteId: dueno?.id }),
        }),
      });

      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Error creando devolución");
      }

      const data = await res.json();
      return data;
    },
    onSuccess: (data) => {
      setNumeroNc(data.numeroNc);
      setShowSuccess(true);
      queryClient.invalidateQueries({ queryKey: ["venta", ventaId], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["ventas"], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["notas-credito", ventaId], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["saldo", clienteNc], refetchType: "all" });
      queryClient.invalidateQueries({ queryKey: ["inventario"] });
      queryClient.invalidateQueries({ queryKey: ["productos"] });
      queryClient.invalidateQueries({ queryKey: ["lotes"], refetchType: "all" });
      if (tipoReembolso === "saldo_a_favor" && data.notaCreditoId) {
        // noopener: misma razón que el POS (ticket Trello 6a76cba663fe913460f537d0) —
        // la popup de la NC ejecuta window.print() (autoPrint) y sin noopener compartía
        // proceso renderer con la pestaña que la abrió, congelándola mientras el diálogo
        // de impresión estuviera abierto.
        window.open(`/nota-credito/${data.notaCreditoId}?autoPrint=1`, "_blank", "noopener,width=500,height=700");
      }
      setTimeout(() => {
        onSuccess();
        resetForm();
      }, 2000);
    },
    onError: (error: Error) => {
      setErrorMsg(error.message || "Error creando devolución");
    },
  });

  const resetForm = () => {
    setStep(1);
    setSelectedItems({});
    setTipoReembolso("saldo_a_favor");
    setMetodoReembolso("efectivo");
    setMotivo("");
    setShowSuccess(false);
    setNumeroNc("");
    setErrorMsg("");
    setRutDueno("");
    setCreado(null);
    setRegistrando(false);
    onClose();
  };

  // El motivo sigue siendo opcional — vacío es válido — pero si el vendedor
  // escribe algo, debe ser suficiente para trazabilidad real (ticket Trello
  // 6a62eb3057bc5972b4ca8dcc; el backend en NotaCreditoPostSchema aplica la
  // misma regla como defensa server-side).
  const motivoError = motivo.trim().length > 0 && motivo.trim().length < 5;

  const descuentoFactor = descuento > 0 ? (100 - descuento) / 100 : 1;

  const montoTotal = Object.entries(selectedItems)
    .filter(([_, data]) => data.cantidad > 0)
    .reduce((sum, [itemId, data]) => {
      const item = items.find((i) => i.id === itemId);
      if (!item) return sum;
      // Granel (099): la parte de lo cobrado. `item.cantidad` es lo pendiente;
      // lo vendido sale de los gramos de la línea.
      if (item.es_granel && item.gramos) {
        const vendido = item.gramos / 1000;
        return sum + montoDevolucionGranel(
          { subtotal: item.subtotal, cantidad: vendido }, vendido - Number(item.cantidad), data.cantidad, descuentoFactor
        );
      }
      return sum + Math.round(Number(item.precio_unitario) * data.cantidad * descuentoFactor);
    }, 0);

  const handleToggleItem = (itemId: string) => {
    setSelectedItems((prev) => {
      const item = items.find((i) => i.id === itemId);
      if (!item) return prev;

      const isSelected = prev[itemId]?.cantidad > 0;
      return {
        ...prev,
        [itemId]: {
          cantidad: isSelected ? 0 : item.cantidad,
          restituir: prev[itemId]?.restituir ?? true,
        },
      };
    });
  };

  const handleSetCantidad = (itemId: string, cantidad: number) => {
    const item = items.find((i) => i.id === itemId);
    if (!item || cantidad < 0 || cantidad > item.cantidad) return;

    setSelectedItems((prev) => ({
      ...prev,
      [itemId]: { ...(prev[itemId] ?? { restituir: true }), cantidad },
    }));
  };

  if (!isOpen) return null;

  if (showSuccess) {
    return (
      <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
        <div className="bg-white rounded-lg p-8 max-w-md text-center space-y-4">
          <div className="text-green-600 text-4xl">✓</div>
          <h2 className="font-bold text-lg">Devolución registrada</h2>
          <p className="text-sm text-gray-600">NC: {numeroNc}</p>
          <p className="text-sm text-gray-500">Redirigiendo...</p>
        </div>
      </div>
    );
  }

  return (
    <ModalOverlay open onClose={resetForm}>
      <div className="bg-white rounded-lg max-w-md w-full max-h-[90vh] overflow-y-auto m-4">
        <div className="sticky top-0 bg-white border-b px-6 py-4 flex justify-between items-center">
          <h2 className="font-bold">Devolución {step === 2 ? "- Paso 2" : "- Paso 1"}</h2>
          <button
            onClick={resetForm}
            className="text-gray-400 hover:text-gray-600"
            disabled={isPending}
          >
            ✕
          </button>
        </div>

        <div className="p-6 space-y-4">
          {step === 1 ? (
            <>
              <p className="text-sm text-gray-600">Selecciona los productos a devolver:</p>
              <div className="space-y-3 max-h-80 overflow-y-auto">
                {items.map((item) => {
                  const prod = item.productos as unknown as { nombre: string } | null;
                  const serv = item.servicios as unknown as { nombre: string } | null;
                  const selected = (selectedItems[item.id]?.cantidad ?? 0) > 0;

                  return (
                    <div
                      key={item.id}
                      className="border rounded-lg p-3 space-y-2 cursor-pointer hover:bg-gray-50"
                      onClick={() => handleToggleItem(item.id)}
                    >
                      <div className="flex gap-3">
                        <input
                          type="checkbox"
                          checked={selected}
                          readOnly
                          className="mt-1"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleItem(item.id);
                          }}
                        />
                        <div className="flex-1">
                          <p className="font-medium text-sm">{prod?.nombre ?? serv?.nombre ?? "Producto"}</p>
                          <p className="text-xs text-gray-500">
                            {descuento > 0 ? (
                              <>
                                <span className="line-through">${Math.round(Number(item.precio_unitario)).toLocaleString("es-CL")}</span>
                                {" "}${Math.round(Number(item.precio_unitario) * descuentoFactor).toLocaleString("es-CL")} c/u ({descuento}% desc.)
                              </>
                            ) : (
                              <>${Math.round(Number(item.precio_unitario)).toLocaleString("es-CL")} {item.es_granel ? "/kg" : "c/u"}</>
                            )}
                          </p>
                        </div>
                      </div>

                      {selected && (
                        <div className="ml-6 space-y-2">
                          {item.es_granel ? (
                            <p className="text-xs text-gray-600">
                              Granel: se devuelven {Math.round(item.cantidad * 1000).toLocaleString("es-CL")} g (línea completa)
                            </p>
                          ) : (
                          <div className="flex items-center gap-2">
                            <label className="text-xs text-gray-600">Cantidad:</label>
                            <Input
                              type="number"
                              min={1}
                              max={item.cantidad}
                              value={selectedItems[item.id]?.cantidad ?? 1}
                              onChange={(e) =>
                                handleSetCantidad(item.id, parseInt(e.target.value) || 1)
                              }
                              className="w-16 h-8 text-xs"
                              onClick={(e) => e.stopPropagation()}
                              onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === "Enter") e.preventDefault();
                              }}
                            />
                            <span className="text-xs text-gray-500">/ {item.cantidad}</span>
                          </div>
                          )}
                          <label className="flex items-center gap-2 text-xs">
                            <input
                              type="checkbox"
                              checked={selectedItems[item.id]?.restituir ?? true}
                              readOnly
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedItems((prev) => ({
                                  ...prev,
                                  [item.id]: { ...prev[item.id]!, restituir: !(prev[item.id]?.restituir ?? true) },
                                }));
                              }}
                            />
                            <span>Restituir al stock</span>
                          </label>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {montoTotal > 0 && (
                <div className="border-t pt-3">
                  <div className="flex justify-between font-medium text-sm">
                    <span>Monto a devolver:</span>
                    <span className="text-green-700">
                      ${Math.round(montoTotal).toLocaleString("es-CL")}
                    </span>
                  </div>
                </div>
              )}

              <div className="flex gap-2 pt-4">
                <Button variant="outline" onClick={resetForm} disabled={isPending} className="flex-1">
                  Cancelar
                </Button>
                <Button
                  onClick={() => montoTotal > 0 && setStep(2)}
                  disabled={montoTotal === 0}
                  className="flex-1"
                >
                  Continuar
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="bg-gray-50 rounded-lg p-3 space-y-1">
                <p className="text-xs text-gray-600">Monto a devolver:</p>
                <p className="text-lg font-bold text-green-700">
                  ${Math.round(montoTotal).toLocaleString("es-CL")}
                </p>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Tipo de reembolso:</label>
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <input
                      type="radio"
                      name="reembolso"
                      value="saldo_a_favor"
                      checked={tipoReembolso === "saldo_a_favor"}
                      onChange={(e) => setTipoReembolso(e.target.value as "saldo_a_favor")}
                    />
                    <span>Nota de Crédito (voucher imprimible)</span>
                  </label>
                  <p className="text-xs text-gray-500 ml-6">
                    Se genera un voucher con vigencia de 30 días para usar en próximas compras
                  </p>
                </div>
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <input
                      type="radio"
                      name="reembolso"
                      value="reembolso_directo"
                      checked={tipoReembolso === "reembolso_directo"}
                      onChange={(e) => setTipoReembolso(e.target.value as "reembolso_directo")}
                    />
                    <span>Reembolso directo</span>
                  </label>
                  {tipoReembolso === "reembolso_directo" && (
                    <select
                      value={metodoReembolso}
                      onChange={(e) => setMetodoReembolso(e.target.value)}
                      className="ml-6 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring/50"
                    >
                      <option value="efectivo">Efectivo</option>
                      <option value="debito">Débito</option>
                      <option value="credito">Crédito</option>
                      <option value="transferencia">Transferencia</option>
                    </select>
                  )}
                </div>
              </div>

              {!clienteId && (
                <div className="space-y-1 rounded-md border border-amber-200 bg-amber-50 p-3" data-testid="dueno-nc">
                  <label htmlFor="rut-dueno" className="text-sm font-medium">Cliente de la nota de crédito (obligatorio):</label>
                  <p className="text-xs text-gray-600">La venta no tiene cliente. La NC queda a nombre de este cliente y solo él podrá usarla.</p>
                  {dueno ? (
                    <p className="text-sm">
                      <span className="font-medium">{dueno.nombre}</span>{" "}
                      <button type="button" className="text-xs text-blue-700 underline" onClick={() => { setCreado(null); setRutDueno(""); }}>
                        Cambiar
                      </button>
                    </p>
                  ) : registrando ? (
                    <ClienteCreateForm
                      rutInicial={rutDueno}
                      onCancel={() => setRegistrando(false)}
                      onCreated={(c) => {
                        setCreado({ id: c.id, nombre: c.nombre });
                        setRegistrando(false);
                        queryClient.invalidateQueries({ queryKey: ["cliente", rutDueno] });
                        queryClient.invalidateQueries({ queryKey: ["clientes"] });
                      }}
                    />
                  ) : (
                    <>
                      <input
                        id="rut-dueno"
                        type="text"
                        placeholder="RUT del cliente"
                        value={rutDueno}
                        onChange={(e) => setRutDueno(autoFormatRUT(e.target.value))}
                        onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
                        className="w-full rounded-md border border-input px-3 py-2 text-sm"
                        disabled={isPending}
                      />
                      {rutDueno.includes("-") && !rutValido && <p className="text-xs text-red-500">RUT inválido</p>}
                      {buscandoDueno && <p className="text-xs text-gray-400">Buscando...</p>}
                      {rutValido && !buscandoDueno && !errorBusqueda && encontrado === null && (
                        <div className="space-y-1">
                          <p className="text-xs text-yellow-700">No hay un cliente con ese RUT.</p>
                          <Button type="button" variant="outline" size="sm" onClick={() => setRegistrando(true)}>
                            Registrar cliente
                          </Button>
                        </div>
                      )}
                    </>
                  )}
                  {errorBusqueda && <p role="alert" className="text-xs text-red-600">{errorBusqueda.message || "No se pudo buscar el cliente"}</p>}
                </div>
              )}

              <div className="space-y-1">
                <label className="text-sm font-medium">Motivo (opcional):</label>
                <input
                  type="text"
                  placeholder="Ej: Producto defectuoso, cambio de opinión..."
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  maxLength={255}
                  className="w-full rounded-md border border-input px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring/50"
                  disabled={isPending}
                />
                <div className="flex justify-between text-xs">
                  <span className={motivoError ? "text-red-500" : "text-transparent"}>
                    {motivoError ? "El motivo debe tener al menos 5 caracteres" : "-"}
                  </span>
                  <span className="text-gray-400">{motivo.length}/255</span>
                </div>
              </div>

              <div className="flex gap-2 pt-4">
                <Button
                  variant="outline"
                  onClick={() => setStep(1)}
                  disabled={isPending}
                  className="flex-1"
                >
                  ← Atrás
                </Button>
                <Button
                  onClick={() => crearNC()}
                  disabled={isPending || motivoError || !clienteNc}
                  className="flex-1"
                >
                  {isPending ? "Procesando..." : "Confirmar devolución"}
                </Button>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="rounded-md bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700"
                >
                  {errorMsg}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </ModalOverlay>
  );
}
