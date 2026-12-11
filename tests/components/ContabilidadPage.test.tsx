/**
 * Tests CP-01 a CP-31: ContabilidadPage
 * @jest-environment jsdom
 *
 * CP-01  REGRESIÓN — click en "Cierre de Mes" abre modal, NO ejecuta directamente
 * CP-02  Modal muestra período correcto
 * CP-03  Cancelar cierra el modal sin llamar al API
 * CP-04  Confirmar llama a /api/contabilidad/cierre-mes con POST
 * CP-05  Éxito muestra banner verde con mes_cerrado y numero_asientos
 * CP-06  Error 409 muestra banner rojo con el mensaje de la API
 * CP-07  Error de red muestra banner rojo genérico
 * CP-08  Botón "Cierre de Mes" está deshabilitado mientras cerrandoMes=true
 * CP-09  asiento $0/$0 muestra indicador ⚠ y botón 'Eliminar'
 * CP-10  click en 'Eliminar' abre modal de confirmación con el número de asiento
 * CP-11  Cancelar cierra el modal sin llamar al DELETE
 * CP-12  REGRESIÓN — confirmar eliminación llama a DELETE y cierra el modal
 * CP-13  Período cerrado deshabilita botón y muestra badge ✓ Cerrado
 * CP-14  Botón Cierre de Mes deshabilitado impide abrir modal en período cerrado
 * CP-15  Error 409 concurrente refresca libro-diario y muestra "✓ Cerrado"
 * CP-16  REGRESIÓN — botón PDF (y Excel) visible en tab Balance de Comprobación
 * CP-17  REGRESIÓN — botón PDF (y Excel) visible en tab Estado de Resultado
 * CP-18  al alternar entre tabs solo un botón PDF visible, con href correcto
 * CP-19  el título (h1) refleja el tab activo
 * CP-20  Al abrir modal se fetchea vista previa del cierre
 * CP-21  Modal muestra datos de la vista previa (asientos, COGS, balance)
 * CP-22  Vista previa en loading no bloquea apertura del modal
 * CP-23  Confirmar cierre funciona aunque preview haya fallado
 * CP-24  REGRESIÓN — preview.ya_tiene_cierre muestra advertencia y deshabilita confirmar
 * CP-25  subtítulo descriptivo cambia al navegar entre tabs
 * CP-26  label muestra "Acumulado hasta" solo en Balance de Comprobación
 * CP-27  label muestra "Período" en Libro Diario y Estado de Resultado
 * CP-28  nota azul de saldos acumulados visible solo en tab Balance
 * CP-29  Botón Backfill visible solo para storeAdmin/systemAdmin
 * CP-30  Click en Backfill abre modal de confirmación con descripción de la operación
 * CP-31  Éxito de backfill muestra banner con creados/errores
 * CP-32  Botón "+ Aporte de Capital" visible solo para storeAdmin/systemAdmin
 * CP-33  Click abre el modal del formulario de aporte
 * CP-34  Monto vacío o 0 muestra error y no llama al API
 * CP-35  Envío válido llama a POST /api/contabilidad/aporte-capital y muestra banner de éxito
 * CP-36  Error del API se muestra dentro del modal sin cerrarlo
 * CP-37  El modal muestra un campo "Fecha del aporte" precargado
 * CP-38  Envío válido incluye la fecha del aporte en el body del POST
 * CP-39  REGRESIÓN (ticket 6a77ed665c4d8a8c726111ac) — 409 de período cerrado muestra mensaje accionable sin cerrar el modal
 * CP-40  REGRESIÓN — un informe que falla (500) muestra un aviso en cada tab, no montos en $0
 * CVD-C-01…05  Filtro "Vendedor": opciones, pide los 3 informes y exporta con el vendedor,
 *              "Sin vendedor", período cerrado desde la API, errores visibles
 */
import "@testing-library/jest-dom";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

// ── Mocks ────────────────────────────────────────────────────────────────────

jest.mock("@/components/ui/button", () => ({
  Button: ({
    children,
    onClick,
    disabled,
    className,
    variant,
    size,
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: string;
    size?: string;
  }) => (
    <button onClick={onClick} disabled={disabled} className={className}>
      {children}
    </button>
  ),
}));

// Mock useAdminAuth — default: storeAdmin
let mockAdminRole = "storeAdmin";
jest.mock("@/hooks/useAdminAuth", () => ({
  useAdminAuth: () => ({ userId: "u1", role: mockAdminRole, storeId: "s1", isLoading: false }),
}));

// Respuestas configurables por test
let mockLibroDiarioResponse: object = {
  periodo: "junio 2026",
  desde: "2026-06-01",
  hasta: "2026-06-30",
  empresa: { nombre: "PetShop Test", rut: "76.000.000-0" },
  asientos: [],
  resumen: { total_asientos: 5, total_debitos: 50000, total_creditos: 50000, balanceado: true },
};

let mockPreviewResponse: object = {
  periodo: "2026-06",
  desde: "2026-06-01",
  hasta: "2026-06-30",
  numero_asientos: 5,
  total_debitos: 50000,
  total_creditos: 50000,
  balanceado: true,
  cogs_estimado: 8000,
  ya_tiene_cierre: false,
  asientos_cierre_count: 1,
};

let mockCierreResponse: { ok: boolean; status: number; body: object } = {
  ok: true,
  status: 201,
  body: {
    mes_cerrado: "2026-06",
    desde: "2026-06-01",
    hasta: "2026-06-30",
    numero_asientos: 5,
    total_debitos: 50000,
    total_creditos: 50000,
    balanceado: true,
    asientos_cierre: [],
  },
};

let mockBackfillResponse: { ok: boolean; status: number; body: object } = {
  ok: true,
  status: 200,
  body: {
    ok: true,
    creados: 5,
    errores: 0,
    detalle_creados: ["VENTA (ingreso):F001", "VENTA (COGS):F001", "NC:NC001", "COMPRA:OC001", "VENTA (ingreso):F002"],
    detalle_errores: [],
  },
};

let mockAporteResponse: { ok: boolean; status: number; body: object } = {
  ok: true,
  status: 201,
  body: { ok: true, asientoId: "asiento-aporte-uuid" },
};

function defaultFetchMock(url: string) {
  if (String(url).includes("cierre-mes/preview")) {
    return Promise.resolve({
      ok: true,
      status: 200,
      json: async () => mockPreviewResponse,
    });
  }
  if (String(url).includes("cierre-mes")) {
    return Promise.resolve({
      ok: mockCierreResponse.ok,
      status: mockCierreResponse.status,
      json: async () => mockCierreResponse.body,
    });
  }
  if (String(url).includes("/api/contabilidad/backfill")) {
    return Promise.resolve({
      ok: mockBackfillResponse.ok,
      status: mockBackfillResponse.status,
      json: async () => mockBackfillResponse.body,
    });
  }
  if (String(url).includes("/api/contabilidad/aporte-capital")) {
    return Promise.resolve({
      ok: mockAporteResponse.ok,
      status: mockAporteResponse.status,
      json: async () => mockAporteResponse.body,
    });
  }
  return Promise.resolve({
    ok: true,
    status: 200,
    json: async () => mockLibroDiarioResponse,
  });
}

global.fetch = jest.fn().mockImplementation(defaultFetchMock);

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeWrapper() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

function setup() {
  render(<ContabilidadPage />, { wrapper: makeWrapper() });
}

import ContabilidadPage from "@/app/(app)/contabilidad/page";

// ── Suite ─────────────────────────────────────────────────────────────────────

describe("ContabilidadPage — Cierre de Mes: modal y feedback", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Restore default fetch mock (tests like CP-07 may override)
    (global.fetch as jest.Mock).mockReset();
    (global.fetch as jest.Mock).mockImplementation(defaultFetchMock);
    mockLibroDiarioResponse = {
      periodo: "junio 2026",
      desde: "2026-06-01",
      hasta: "2026-06-30",
      empresa: { nombre: "PetShop Test", rut: "76.000.000-0" },
      asientos: [],
      resumen: { total_asientos: 5, total_debitos: 50000, total_creditos: 50000, balanceado: true },
    };
    mockPreviewResponse = {
      periodo: "2026-06",
      desde: "2026-06-01",
      hasta: "2026-06-30",
      numero_asientos: 5,
      total_debitos: 50000,
      total_creditos: 50000,
      balanceado: true,
      cogs_estimado: 8000,
      ya_tiene_cierre: false,
      asientos_cierre_count: 1,
    };
    mockCierreResponse = {
      ok: true,
      status: 201,
      body: {
        mes_cerrado: "2026-06",
        desde: "2026-06-01",
        hasta: "2026-06-30",
        numero_asientos: 5,
        total_debitos: 50000,
        total_creditos: 50000,
        balanceado: true,
        asientos_cierre: [],
      },
    };
  });

  // CP-01 — REGRESIÓN principal
  it("CP-01: click en 'Cierre de Mes' abre modal de confirmación sin llamar al API", async () => {
    setup();

    const btn = screen.getByRole("button", { name: /Cierre de Mes/i });
    fireEvent.click(btn);

    // Modal aparece
    expect(screen.getByText(/Confirmar Cierre de Mes/i)).toBeInTheDocument();
    // El API NO fue llamado todavía
    expect(global.fetch).not.toHaveBeenCalledWith(
      expect.stringContaining("cierre-mes"),
      expect.anything()
    );
  });

  // CP-02
  it("CP-02: el modal muestra el período seleccionado", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Cierre de Mes/i }));
    // El mes por defecto es el mes actual, verificamos que haya texto de período
    expect(screen.getByText(/Confirmar Cierre de Mes/i)).toBeInTheDocument();
    expect(screen.getByText(/cierre contable del período/i)).toBeInTheDocument();
  });

  // CP-03
  it("CP-03: Cancelar cierra el modal sin llamar al API", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Cierre de Mes/i }));
    expect(screen.getByText(/Confirmar Cierre de Mes/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Cancelar$/i }));

    expect(screen.queryByText(/Confirmar Cierre de Mes/i)).not.toBeInTheDocument();
    expect(global.fetch).not.toHaveBeenCalledWith(
      expect.stringContaining("cierre-mes"),
      expect.anything()
    );
  });

  // CP-04
  it("CP-04: 'Confirmar cierre' llama a /api/contabilidad/cierre-mes con POST", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Cierre de Mes/i }));
    fireEvent.click(screen.getByRole("button", { name: /Confirmar cierre/i }));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/contabilidad/cierre-mes",
        expect.objectContaining({ method: "POST" })
      );
    });
  });

  // CP-05
  it("CP-05: éxito muestra banner verde con mes_cerrado y numero_asientos", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Cierre de Mes/i }));
    fireEvent.click(screen.getByRole("button", { name: /Confirmar cierre/i }));

    await waitFor(() => {
      expect(screen.getByText(/✓ Cierre realizado/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/2026-06/)).toBeInTheDocument();
    expect(screen.getByText(/Asientos procesados:/i)).toBeInTheDocument();
    // "5" aparece tanto en la tarjeta de resumen como en el banner de éxito
    expect(screen.getAllByText("5").length).toBeGreaterThanOrEqual(1);
    // Modal de confirmación desaparece
    expect(screen.queryByText(/Confirmar Cierre de Mes/i)).not.toBeInTheDocument();
  });

  // CP-06
  it("CP-06: error 409 muestra banner rojo con el mensaje de la API", async () => {
    mockCierreResponse = {
      ok: false,
      status: 409,
      body: { error: "El período 2026-06 ya tiene un asiento de cierre" },
    };

    setup();
    fireEvent.click(screen.getByRole("button", { name: /Cierre de Mes/i }));
    fireEvent.click(screen.getByRole("button", { name: /Confirmar cierre/i }));

    await waitFor(() => {
      expect(screen.getByText(/✗ Error en el cierre/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/ya tiene un asiento de cierre/i)).toBeInTheDocument();
    // Modal de confirmación desaparece
    expect(screen.queryByText(/Confirmar Cierre de Mes/i)).not.toBeInTheDocument();
  });

  // CP-07
  it("CP-07: error de red muestra banner rojo con mensaje de error", async () => {
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (String(url).includes("cierre-mes")) {
        return Promise.reject(new Error("Network error"));
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => mockLibroDiarioResponse });
    });

    setup();
    fireEvent.click(screen.getByRole("button", { name: /Cierre de Mes/i }));
    fireEvent.click(screen.getByRole("button", { name: /Confirmar cierre/i }));

    await waitFor(() => {
      expect(screen.getByText(/✗ Error en el cierre/i)).toBeInTheDocument();
    });
  });

  // CP-08
  it("CP-08: el banner de éxito se puede descartar con el botón ✕", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Cierre de Mes/i }));
    fireEvent.click(screen.getByRole("button", { name: /Confirmar cierre/i }));

    await waitFor(() => {
      expect(screen.getByText(/✓ Cierre realizado/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /^Cerrar$/i }));
    expect(screen.queryByText(/✓ Cierre realizado/i)).not.toBeInTheDocument();
  });

  // CP-13 — REGRESIÓN: si el período ya tiene CIERRE_MES, el botón se deshabilita y
  // muestra badge "✓ Cerrado" (prevención antes de abrir modal)
  it("CP-13: período cerrado deshabilita botón Cierre de Mes y muestra badge ✓ Cerrado", async () => {
    mockLibroDiarioResponse = {
      periodo: "junio 2026",
      desde: "2026-06-01",
      hasta: "2026-06-30",
      empresa: { nombre: "PetShop Test", rut: "76.000.000-0" },
      asientos: [
        {
          id: "cierre-1",
          numero_asiento: 99,
          fecha: "2026-06-30",
          tipo_movimiento: "CIERRE_MES",
          referencia_numero: "2026-06",
          descripcion: "Cierre 2026-06 - Costo de ventas",
          total_debito: 5000,
          total_credito: 5000,
          esta_balanceado: true,
        },
      ],
      periodo_cerrado: true,
      resumen: { total_asientos: 6, total_debitos: 55000, total_creditos: 55000, balanceado: true },
    };

    setup();

    await waitFor(() => {
      expect(screen.getByText(/✓ Cerrado/i)).toBeInTheDocument();
    });

    const btn = screen.getByRole("button", { name: /Cierre de Mes/i });
    expect(btn).toBeDisabled();
  });

  // CP-14 — REGRESIÓN: cuando el período ya está cerrado, el botón Cierre de Mes está
  // deshabilitado y no se puede abrir el modal (prevención total antes de confirmar)
  it("CP-14: botón Cierre de Mes deshabilitado impide abrir modal en período cerrado", async () => {
    mockLibroDiarioResponse = {
      periodo: "junio 2026",
      desde: "2026-06-01",
      hasta: "2026-06-30",
      empresa: { nombre: "PetShop Test", rut: "76.000.000-0" },
      asientos: [
        {
          id: "cierre-1",
          numero_asiento: 99,
          fecha: "2026-06-30",
          tipo_movimiento: "CIERRE_MES",
          referencia_numero: "2026-06",
          descripcion: "Cierre 2026-06 - Costo de ventas",
          total_debito: 5000,
          total_credito: 5000,
          esta_balanceado: true,
        },
      ],
      periodo_cerrado: true,
      resumen: { total_asientos: 6, total_debitos: 55000, total_creditos: 55000, balanceado: true },
    };

    setup();

    await waitFor(() => {
      expect(screen.getByText(/✓ Cerrado/i)).toBeInTheDocument();
    });

    // El botón está deshabilitado
    const btn = screen.getByRole("button", { name: /Cierre de Mes/i });
    expect(btn).toBeDisabled();

    // Click en botón deshabilitado no abre el modal
    fireEvent.click(btn);
    expect(screen.queryByText(/Confirmar Cierre de Mes/i)).not.toBeInTheDocument();
  });

  // CP-15 — la UI refresca el estado después de un 409 concurrente
  it("CP-15: error 409 concurrente refresca libro-diario y muestra ✓ Cerrado", async () => {
    let libroDiarioCallCount = 0;
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (String(url).includes("cierre-mes")) {
        return Promise.resolve({
          ok: false,
          status: 409,
          json: async () => ({ error: "cerrado por otro" }),
        });
      }
      if (String(url).includes("libro-diario")) {
        libroDiarioCallCount++;
        // First fetch: no cierre entries
        if (libroDiarioCallCount === 1) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              periodo: "junio 2026",
              desde: "2026-06-01",
              hasta: "2026-06-30",
              empresa: { nombre: "PetShop Test", rut: "76.000.000-0" },
              asientos: [],
              resumen: { total_asientos: 5, total_debitos: 50000, total_creditos: 50000, balanceado: true },
            }),
          });
        }
        // Second fetch (after invalidation): now with CIERRE_MES
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            periodo: "junio 2026",
            desde: "2026-06-01",
            hasta: "2026-06-30",
            empresa: { nombre: "PetShop Test", rut: "76.000.000-0" },
            asientos: [{
              id: "cierre-1",
              numero_asiento: 99,
              fecha: "2026-06-30",
              tipo_movimiento: "CIERRE_MES",
              referencia_numero: "2026-06",
              descripcion: "Cierre 2026-06",
              total_debito: 5000,
              total_credito: 5000,
              esta_balanceado: true,
            }],
            periodo_cerrado: true,
            resumen: { total_asientos: 6, total_debitos: 55000, total_creditos: 55000, balanceado: true },
          }),
        });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
    });

    setup();

    // Verify initial state: button enabled, no badge
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Cierre de Mes/i })).not.toBeDisabled();
    });
    expect(screen.queryByText(/✓ Cerrado/i)).not.toBeInTheDocument();

    // Try to close
    fireEvent.click(screen.getByRole("button", { name: /Cierre de Mes/i }));
    fireEvent.click(screen.getByRole("button", { name: /Confirmar cierre/i }));

    // Error appears
    await waitFor(() => {
      expect(screen.getByText(/✗ Error en el cierre/i)).toBeInTheDocument();
    });

    // After invalidation, libro-diario re-fetches and shows closed state
    await waitFor(() => {
      expect(screen.getByText(/✓ Cerrado/i)).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /Cierre de Mes/i })).toBeDisabled();
  });

  // CP-20 — al abrir modal se fetchea preview
  it("CP-20: al abrir modal se fetchea vista previa del cierre", async () => {
    setup();

    fireEvent.click(screen.getByRole("button", { name: /Cierre de Mes/i }));

    await waitFor(() => {
      // Solo primer argumento (URL) — GET fetch no pasa segundo argumento
      const calls = (global.fetch as jest.Mock).mock.calls.filter(
        (c: unknown[]) => String(c[0]).includes("cierre-mes/preview")
      );
      expect(calls.length).toBeGreaterThanOrEqual(1);
    });
  });

  // CP-21 — modal muestra datos de preview: asientos, COGS, balance
  it("CP-21: modal muestra datos de la vista previa (asientos, COGS, balance)", async () => {
    setup();

    fireEvent.click(screen.getByRole("button", { name: /Cierre de Mes/i }));

    await waitFor(() => {
      expect(screen.getByText(/Vista previa del período/i)).toBeInTheDocument();
    });

    // Preview data should be visible
    // Some values appear in both resumen cards AND preview grid:
    expect(screen.getAllByText("5").length).toBeGreaterThanOrEqual(2);      // asientos
    expect(screen.getAllByText("$50.000").length).toBeGreaterThanOrEqual(2); // débitos y créditos
    expect(screen.getAllByText(/✓ Cuadrado/i).length).toBeGreaterThanOrEqual(2);
    // Values unique to the preview section:
    expect(screen.getByText("$8.000")).toBeInTheDocument();  // cogs_estimado (only in preview)
    expect(screen.getByText("1")).toBeInTheDocument();        // asientos_cierre_count (only in preview)
  });

  // CP-22 — preview loading no bloquea el modal
  it("CP-22: vista previa en loading no bloquea apertura del modal", async () => {
    // Make preview hang by using a promise that never resolves quickly
    const hangController = new AbortController();
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (String(url).includes("cierre-mes/preview")) {
        return new Promise(() => {}); // never resolves
      }
      if (String(url).includes("cierre-mes")) {
        return Promise.resolve({
          ok: mockCierreResponse.ok,
          status: mockCierreResponse.status,
          json: async () => mockCierreResponse.body,
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => mockLibroDiarioResponse,
      });
    });

    setup();

    fireEvent.click(screen.getByRole("button", { name: /Cierre de Mes/i }));

    // Modal is visible even while preview loads
    expect(screen.getByText(/Confirmar Cierre de Mes/i)).toBeInTheDocument();
    expect(screen.getByText(/Cargando vista previa/i)).toBeInTheDocument();

    // Cancel button works
    fireEvent.click(screen.getByRole("button", { name: /^Cancelar$/i }));
    expect(screen.queryByText(/Confirmar Cierre de Mes/i)).not.toBeInTheDocument();
  });

  // CP-23 — confirmar cierre funciona aunque preview haya fallado
  it("CP-23: confirmar cierre funciona aunque preview haya fallado", async () => {
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (String(url).includes("cierre-mes/preview")) {
        return Promise.resolve({
          ok: false,
          status: 500,
          json: async () => ({ error: "preview error" }),
        });
      }
      if (String(url).includes("cierre-mes")) {
        return Promise.resolve({
          ok: mockCierreResponse.ok,
          status: mockCierreResponse.status,
          json: async () => mockCierreResponse.body,
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => mockLibroDiarioResponse,
      });
    });

    setup();

    fireEvent.click(screen.getByRole("button", { name: /Cierre de Mes/i }));

    await waitFor(() => {
      expect(screen.getByText(/No se pudo cargar la vista previa/i)).toBeInTheDocument();
    });

    // Confirm still works
    fireEvent.click(screen.getByRole("button", { name: /Confirmar cierre/i }));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/contabilidad/cierre-mes",
        expect.objectContaining({ method: "POST" })
      );
    });

    await waitFor(() => {
      expect(screen.getByText(/✓ Cierre realizado/i)).toBeInTheDocument();
    });
  });

  // CP-24 — REGRESIÓN: preview.ya_tiene_cierre es defensa adicional a
  // periodoCerrado (derivado de `libro`, que puede estar stale si otro
  // admin cerró el período concurrentemente). Si la vista previa —
  // fetcheada fresca al abrir el modal — reporta ya_tiene_cierre=true,
  // debe mostrarse la advertencia y deshabilitarse "Confirmar cierre"
  // aunque `libro` (posiblemente desactualizado) no lo refleje todavía.
  it("CP-24: REGRESIÓN — muestra advertencia y deshabilita confirmar cuando preview.ya_tiene_cierre=true", async () => {
    mockPreviewResponse = { ...mockPreviewResponse, ya_tiene_cierre: true };
    setup();

    fireEvent.click(screen.getByRole("button", { name: /Cierre de Mes/i }));

    await waitFor(() => {
      expect(screen.getByText(/Este período ya está cerrado/i)).toBeInTheDocument();
    });

    expect(screen.getByRole("button", { name: /Confirmar cierre/i })).toBeDisabled();
  });

  // CP-16 — REGRESIÓN: el botón PDF (y Excel) desaparecía al navegar a Balance de Comprobación
  it("CP-16: REGRESIÓN — botón PDF (y Excel) visible en tab Balance de Comprobación con href correcto", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Balance de Comprobación/i }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Balance de Comprobación" })).toBeInTheDocument();
    });
    const pdfLink = screen.getByRole("button", { name: "PDF" }).closest("a");
    expect(pdfLink).toHaveAttribute("href", expect.stringContaining("/api/contabilidad/balance-prueba/pdf"));
    const excelLink = screen.getByRole("button", { name: "Excel" }).closest("a");
    expect(excelLink).toHaveAttribute("href", expect.stringContaining("/api/contabilidad/balance-prueba/excel"));
  });

  // CP-17 — REGRESIÓN: el botón PDF (y Excel) desaparecía al navegar a Estado de Resultado
  it("CP-17: REGRESIÓN — botón PDF (y Excel) visible en tab Estado de Resultado con href correcto", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Estado de Resultado/i }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Estado de Resultado" })).toBeInTheDocument();
    });
    const pdfLink = screen.getByRole("button", { name: "PDF" }).closest("a");
    expect(pdfLink).toHaveAttribute("href", expect.stringContaining("/api/contabilidad/estado-resultado/pdf"));
    const excelLink = screen.getByRole("button", { name: "Excel" }).closest("a");
    expect(excelLink).toHaveAttribute("href", expect.stringContaining("/api/contabilidad/estado-resultado/excel"));
  });

  // CP-18 — al alternar entre tabs no deben quedar botones de exportación duplicados/obsoletos
  it("CP-18: al alternar entre tabs solo hay un botón PDF visible, con el href de la tab activa", async () => {
    setup();
    expect(screen.getAllByRole("button", { name: "PDF" })).toHaveLength(1); // Libro Diario (tab por defecto)
    expect(screen.getByRole("button", { name: "PDF" }).closest("a"))
      .toHaveAttribute("href", expect.stringContaining("/api/contabilidad/libro-diario/pdf"));

    fireEvent.click(screen.getByRole("button", { name: /Balance de Comprobación/i }));
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: "PDF" })).toHaveLength(1);
    });
    expect(screen.getByRole("button", { name: "PDF" }).closest("a"))
      .toHaveAttribute("href", expect.stringContaining("/api/contabilidad/balance-prueba/pdf"));

    fireEvent.click(screen.getByRole("button", { name: /Estado de Resultado/i }));
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: "PDF" })).toHaveLength(1);
    });
    expect(screen.getByRole("button", { name: "PDF" }).closest("a"))
      .toHaveAttribute("href", expect.stringContaining("/api/contabilidad/estado-resultado/pdf"));

    fireEvent.click(screen.getByRole("button", { name: /Libro Diario/i }));
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: "PDF" })).toHaveLength(1);
    });
    expect(screen.getByRole("button", { name: "PDF" }).closest("a"))
      .toHaveAttribute("href", expect.stringContaining("/api/contabilidad/libro-diario/pdf"));
  });

  // CP-19 — el título de la página debe reflejar el tab activo
  it("CP-19: el título (h1) refleja el tab activo", async () => {
    setup();
    expect(screen.getByRole("heading", { name: "Libro Diario" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Balance de Comprobación/i }));
    expect(screen.getByRole("heading", { name: "Balance de Comprobación" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Estado de Resultado/i }));
    expect(screen.getByRole("heading", { name: "Estado de Resultado" })).toBeInTheDocument();
  });
});

// ─────────────────────────────────────────────────────────────────────────────

describe("ContabilidadPage — Eliminar asiento $0/$0", () => {
  const ASIENTO_ZERO = {
    id: "entry-uuid-zero-001",
    numero_asiento: 43,
    fecha: "2026-06-15",
    tipo_movimiento: "PAGO_PROVEEDOR",
    referencia_numero: null,
    descripcion: "Pago a Proveedor ABC — $0",
    total_debito: 0,
    total_credito: 0,
    esta_balanceado: true,
  };

  const LIBRO_CON_ZERO = {
    periodo: "junio 2026",
    desde: "2026-06-01",
    hasta: "2026-06-30",
    empresa: { nombre: "PetShop Test", rut: "76.000.000-0" },
    asientos: [ASIENTO_ZERO],
    resumen: { total_asientos: 1, total_debitos: 0, total_creditos: 0, balanceado: true },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (global.fetch as jest.Mock).mockReset();
    (global.fetch as jest.Mock).mockImplementation((url: string, options?: RequestInit) => {
      if (String(url).includes("cierre-mes")) {
        return Promise.resolve({ ok: true, status: 201, json: async () => ({}) });
      }
      if (options?.method === "DELETE") {
        return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true }) });
      }
      return Promise.resolve({ ok: true, status: 200, json: async () => LIBRO_CON_ZERO });
    });
  });

  // CP-09 — REGRESIÓN: el ⚠️ debe mostrar botón "Eliminar" para entradas $0/$0
  it("CP-09: asiento $0/$0 muestra indicador ⚠ y botón 'Eliminar'", async () => {
    render(<ContabilidadPage />, { wrapper: makeWrapper() });

    await waitFor(() => expect(screen.getByText("⚠")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /Eliminar/i })).toBeInTheDocument();
  });

  // CP-10
  it("CP-10: click en 'Eliminar' abre modal de confirmación con el número de asiento", async () => {
    render(<ContabilidadPage />, { wrapper: makeWrapper() });

    await waitFor(() => screen.getByRole("button", { name: /Eliminar/i }));
    fireEvent.click(screen.getByRole("button", { name: /Eliminar/i }));

    expect(screen.getByText(/Eliminar asiento inválido/i)).toBeInTheDocument();
    expect(screen.getByText(/#43/)).toBeInTheDocument();
  });

  // CP-11
  it("CP-11: Cancelar cierra el modal sin llamar al DELETE", async () => {
    render(<ContabilidadPage />, { wrapper: makeWrapper() });

    await waitFor(() => screen.getByRole("button", { name: /Eliminar/i }));
    fireEvent.click(screen.getByRole("button", { name: /Eliminar/i }));

    expect(screen.getByText(/Eliminar asiento inválido/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Cancelar$/i }));

    expect(screen.queryByText(/Eliminar asiento inválido/i)).not.toBeInTheDocument();
    expect(global.fetch).not.toHaveBeenCalledWith(
      expect.stringContaining("asientos"),
      expect.objectContaining({ method: "DELETE" })
    );
  });

  // CP-12 — REGRESIÓN: confirmar debe llamar DELETE /api/contabilidad/asientos/[id]
  it(
    "CP-12: REGRESIÓN — confirmar eliminación llama a DELETE /api/contabilidad/asientos/[id] " +
      "y cierra el modal",
    async () => {
      render(<ContabilidadPage />, { wrapper: makeWrapper() });

      await waitFor(() => screen.getByRole("button", { name: /Eliminar/i }));
      fireEvent.click(screen.getByRole("button", { name: /Eliminar/i }));

      fireEvent.click(screen.getByRole("button", { name: /Sí, eliminar/i }));

      await waitFor(() => {
        expect(global.fetch).toHaveBeenCalledWith(
          `/api/contabilidad/asientos/${ASIENTO_ZERO.id}`,
          expect.objectContaining({ method: "DELETE" })
        );
      });

      await waitFor(() =>
        expect(screen.queryByText(/Eliminar asiento inválido/i)).not.toBeInTheDocument()
      );
    }
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// Suite: aclaración visual — diferencia de semántica de período entre tabs
// ─────────────────────────────────────────────────────────────────────────────

const MOCK_BALANCE_RESPONSE = {
  fecha: "2026-06-30",
  periodo: "Hasta 2026-06-30",
  cuentas: [
    { codigo: "1.1.1", nombre: "Caja", tipo: "activo", debitos: 100000, creditos: 20000, saldo: 80000 },
  ],
  total_debitos: 100000,
  total_creditos: 20000,
  balanceado: false,
};

const MOCK_RESULTADO_RESPONSE = {
  empresa: { nombre: "PetShop Test" },
  periodo: "junio de 2026",
  desde: "2026-06-01",
  hasta: "2026-06-30",
  ingresos: { venta_productos: 500000, devoluciones: -10000, total_ingresos_operacionales: 490000 },
  gastos: { costo_venta: 300000, total_gastos: 300000 },
  utilidad_bruta: 190000,
  utilidad_neta: 190000,
};

function setupWithAllMocks() {
  (global.fetch as jest.Mock).mockImplementation((url: string) => {
    if (String(url).includes("libro-diario")) {
      return Promise.resolve({ ok: true, status: 200, json: async () => mockLibroDiarioResponse });
    }
    if (String(url).includes("balance-prueba")) {
      return Promise.resolve({ ok: true, status: 200, json: async () => MOCK_BALANCE_RESPONSE });
    }
    if (String(url).includes("estado-resultado")) {
      return Promise.resolve({ ok: true, status: 200, json: async () => MOCK_RESULTADO_RESPONSE });
    }
    if (String(url).includes("cierre-mes")) {
      return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
    }
    return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
  });
  render(<ContabilidadPage />, { wrapper: makeWrapper() });
}

describe("ContabilidadPage — aclaración visual de período (CP-25 a CP-28)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (global.fetch as jest.Mock).mockReset();
    mockLibroDiarioResponse = {
      periodo: "junio 2026",
      desde: "2026-06-01",
      hasta: "2026-06-30",
      empresa: { nombre: "PetShop Test", rut: "76.000.000-0" },
      asientos: [],
      resumen: { total_asientos: 5, total_debitos: 50000, total_creditos: 50000, balanceado: true },
    };
  });

  it.each([
    ["Libro Diario", "libro-diario", /Sin asientos en este período/i],
    ["Balance de Comprobación", "balance-prueba", /Sin movimientos registrados/i],
    ["Estado de Resultado", "estado-resultado", /Total Ingresos/i],
  ])("CP-40: REGRESIÓN — si falla %s se avisa en vez de mostrar el informe vacío", async (tab, ruta, textoVacio) => {
    (global.fetch as jest.Mock).mockImplementation((url: string) =>
      Promise.resolve(String(url).includes(ruta)
        ? { ok: false, status: 500, json: async () => ({ error: "Error interno del servidor" }) }
        : { ok: true, status: 200, json: async () => mockLibroDiarioResponse })
    );
    render(<ContabilidadPage />, { wrapper: makeWrapper() });
    fireEvent.click(screen.getByRole("button", { name: tab }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/No se pudo cargar el informe/i);
    expect(screen.queryByText(textoVacio)).not.toBeInTheDocument();
  });

  it("CP-25: subtítulo descriptivo cambia al navegar entre tabs (período vs acumulado)", async () => {
    setupWithAllMocks();

    await waitFor(() => {
      expect(screen.getByText(/Asientos contables del período seleccionado/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Balance de Comprobación/i }));
    await waitFor(() => {
      expect(screen.getByText(/Saldos acumulados desde el inicio de operaciones/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Estado de Resultado/i }));
    await waitFor(() => {
      expect(screen.getByText(/Ingresos, costos y utilidad del período seleccionado/i)).toBeInTheDocument();
    });
  });

  it("CP-26: label muestra 'Acumulado hasta' en Balance de Comprobación", async () => {
    setupWithAllMocks();

    fireEvent.click(screen.getByRole("button", { name: /Balance de Comprobación/i }));
    await waitFor(() => {
      expect(screen.getByText(/Acumulado hasta:/i)).toBeInTheDocument();
    });
  });

  it("CP-27: label muestra 'Período' en Libro Diario y Estado de Resultado", async () => {
    setupWithAllMocks();

    await waitFor(() => {
      expect(screen.getByText("Período:")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Estado de Resultado/i }));
    await waitFor(() => {
      expect(screen.getByText("Período:")).toBeInTheDocument();
    });
  });

  it("CP-28: nota azul de saldos acumulados visible solo en tab Balance", async () => {
    setupWithAllMocks();

    await waitFor(() => {
      expect(screen.queryByText(/Saldos acumulados desde el inicio/i)).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Balance de Comprobación/i }));
    await waitFor(() => {
      expect(screen.getByText(/Saldos acumulados desde el inicio de operaciones hasta la fecha de corte/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Libro Diario/i }));
    await waitFor(() => {
      expect(screen.queryByText(/Saldos acumulados desde el inicio/i)).not.toBeInTheDocument();
    });
  });
});

describe("ContabilidadPage — Backfill (CP-29 a CP-31)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (global.fetch as jest.Mock).mockReset();
    (global.fetch as jest.Mock).mockImplementation(defaultFetchMock);
    mockAdminRole = "storeAdmin";
  });

  it("CP-29: botón Backfill visible para storeAdmin", async () => {
    mockAdminRole = "storeAdmin";
    render(<ContabilidadPage />, { wrapper: makeWrapper() });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Backfill/i })).toBeInTheDocument();
    });
  });

  it("CP-29: botón Backfill visible para systemAdmin", async () => {
    mockAdminRole = "systemAdmin";
    render(<ContabilidadPage />, { wrapper: makeWrapper() });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Backfill/i })).toBeInTheDocument();
    });
  });

  it("CP-29: botón Backfill NO visible para storeWorker", async () => {
    mockAdminRole = "storeWorker";
    render(<ContabilidadPage />, { wrapper: makeWrapper() });

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /Backfill/i })).not.toBeInTheDocument();
    });
  });

  it("CP-30: click en Backfill abre modal de confirmación", async () => {
    render(<ContabilidadPage />, { wrapper: makeWrapper() });

    await waitFor(() => {
      fireEvent.click(screen.getByRole("button", { name: /Backfill/i }));
    });

    expect(screen.getByText(/Confirmar Backfill Contable/i)).toBeInTheDocument();
    expect(screen.getByText(/Ejecutar Backfill/i)).toBeInTheDocument();
    expect(screen.getByText(/Cancelar/i)).toBeInTheDocument();
  });

  it("CP-30: cancelar cierra el modal sin llamar al API", async () => {
    render(<ContabilidadPage />, { wrapper: makeWrapper() });

    await waitFor(() => {
      fireEvent.click(screen.getByRole("button", { name: /Backfill/i }));
    });

    fireEvent.click(screen.getByText(/Cancelar/i));

    await waitFor(() => {
      expect(screen.queryByText(/Confirmar Backfill Contable/i)).not.toBeInTheDocument();
    });
  });

  it("CP-31: backfill exitoso muestra banner con creados/errores/detalle", async () => {
    mockBackfillResponse = {
      ok: true,
      status: 200,
      body: {
        ok: true,
        creados: 5,
        errores: 0,
        detalle_creados: ["VENTA (ingreso):F001", "VENTA (COGS):F001", "NC:NC001"],
        detalle_errores: [],
      },
    };
    render(<ContabilidadPage />, { wrapper: makeWrapper() });

    await waitFor(() => {
      fireEvent.click(screen.getByRole("button", { name: /Backfill/i }));
    });

    fireEvent.click(screen.getByText(/Ejecutar Backfill/i));

    await waitFor(() => {
      expect(screen.getByText(/Backfill completado/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/Asientos creados:/)).toBeInTheDocument();
    expect(screen.getByText(/VENTA \(ingreso\):F001/i)).toBeInTheDocument();

    expect(screen.queryByText(/Confirmar Backfill Contable/i)).not.toBeInTheDocument();
  });

  it("CP-31: backfill con errores muestra contador de errores en rojo", async () => {
    mockBackfillResponse = {
      ok: true,
      status: 200,
      body: {
        ok: true,
        creados: 2,
        errores: 1,
        detalle_creados: ["VENTA (ingreso):F001"],
        detalle_errores: ["COMPRA:OC099 — precio no definido"],
      },
    };
    render(<ContabilidadPage />, { wrapper: makeWrapper() });

    await waitFor(() => {
      fireEvent.click(screen.getByRole("button", { name: /Backfill/i }));
    });

    fireEvent.click(screen.getByText(/Ejecutar Backfill/i));

    await waitFor(() => {
      expect(screen.getByText(/Backfill completado/i)).toBeInTheDocument();
    });
  });
});

describe("ContabilidadPage — Aporte de Capital (CP-32 a CP-36)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (global.fetch as jest.Mock).mockReset();
    (global.fetch as jest.Mock).mockImplementation(defaultFetchMock);
    mockAdminRole = "storeAdmin";
    mockAporteResponse = { ok: true, status: 201, body: { ok: true, asientoId: "asiento-aporte-uuid" } };
  });

  it("CP-32: botón '+ Aporte de Capital' visible para storeAdmin", async () => {
    mockAdminRole = "storeAdmin";
    render(<ContabilidadPage />, { wrapper: makeWrapper() });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Aporte de Capital/i })).toBeInTheDocument();
    });
  });

  it("CP-32: botón '+ Aporte de Capital' visible para systemAdmin", async () => {
    mockAdminRole = "systemAdmin";
    render(<ContabilidadPage />, { wrapper: makeWrapper() });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Aporte de Capital/i })).toBeInTheDocument();
    });
  });

  it("CP-32: botón '+ Aporte de Capital' NO visible para storeWorker", async () => {
    mockAdminRole = "storeWorker";
    render(<ContabilidadPage />, { wrapper: makeWrapper() });

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /Aporte de Capital/i })).not.toBeInTheDocument();
    });
  });

  it("CP-33: click abre el modal del formulario de aporte", async () => {
    render(<ContabilidadPage />, { wrapper: makeWrapper() });

    await waitFor(() => {
      fireEvent.click(screen.getByRole("button", { name: /Aporte de Capital/i }));
    });

    expect(screen.getByText(/Registrar Aporte de Capital/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Registrar aporte/i })).toBeInTheDocument();
  });

  it("CP-34: monto vacío muestra error y no llama al API", async () => {
    render(<ContabilidadPage />, { wrapper: makeWrapper() });

    await waitFor(() => {
      fireEvent.click(screen.getByRole("button", { name: /Aporte de Capital/i }));
    });

    fireEvent.click(screen.getByText("Registrar aporte"));

    await waitFor(() => {
      expect(screen.getByText(/El monto debe ser mayor a 0/i)).toBeInTheDocument();
    });

    expect(global.fetch).not.toHaveBeenCalledWith(
      expect.stringContaining("/api/contabilidad/aporte-capital"),
      expect.anything()
    );
  });

  it("CP-35: envío válido llama a POST /api/contabilidad/aporte-capital con los datos del formulario y muestra banner de éxito", async () => {
    let capturedBody: Record<string, unknown> | null = null;
    (global.fetch as jest.Mock).mockImplementation((url: string, options?: RequestInit) => {
      if (String(url).includes("/api/contabilidad/aporte-capital") && options?.method === "POST") {
        capturedBody = JSON.parse(options.body as string);
        return Promise.resolve({ ok: true, status: 201, json: async () => ({ ok: true, asientoId: "asiento-aporte-uuid" }) });
      }
      return defaultFetchMock(url);
    });

    render(<ContabilidadPage />, { wrapper: makeWrapper() });

    await waitFor(() => {
      fireEvent.click(screen.getByRole("button", { name: /Aporte de Capital/i }));
    });

    const montoInput = screen.getByText(/Monto \(\$\)/i).parentElement!.querySelector("input")!;
    fireEvent.change(montoInput, { target: { value: "500000" } });

    const cuentaSelect = screen.getByText(/Cuenta destino/i).parentElement!.querySelector("select")!;
    fireEvent.change(cuentaSelect, { target: { value: "banco" } });

    fireEvent.click(screen.getByText("Registrar aporte"));

    await waitFor(() => {
      expect(capturedBody).not.toBeNull();
    });
    expect(capturedBody).toMatchObject({ cuentaDestino: "banco", monto: 500000 });

    await waitFor(() => {
      expect(screen.getByText(/Aporte de capital registrado/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Registrar Aporte de Capital/i)).not.toBeInTheDocument();
  });

  it("CP-36: error del API se muestra dentro del modal sin cerrarlo", async () => {
    mockAporteResponse = { ok: false, status: 403, body: { error: "Forbidden" } };
    render(<ContabilidadPage />, { wrapper: makeWrapper() });

    await waitFor(() => {
      fireEvent.click(screen.getByRole("button", { name: /Aporte de Capital/i }));
    });

    const montoInput = screen.getByText(/Monto \(\$\)/i).parentElement!.querySelector("input")!;
    fireEvent.change(montoInput, { target: { value: "100000" } });

    fireEvent.click(screen.getByText("Registrar aporte"));

    await waitFor(() => {
      expect(screen.getByText("Forbidden")).toBeInTheDocument();
    });
    expect(screen.getByText(/Registrar Aporte de Capital/i)).toBeInTheDocument();
  });

  it("CP-37: el modal muestra un campo 'Fecha del aporte' precargado", async () => {
    render(<ContabilidadPage />, { wrapper: makeWrapper() });

    await waitFor(() => {
      fireEvent.click(screen.getByRole("button", { name: /Aporte de Capital/i }));
    });

    const fechaInput = screen.getByText(/Fecha del aporte/i).parentElement!.querySelector("input")!;
    expect(fechaInput).toBeInTheDocument();
    expect(fechaInput.value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("CP-38: envío válido incluye la fecha del aporte en el body del POST", async () => {
    let capturedBody: Record<string, unknown> | null = null;
    (global.fetch as jest.Mock).mockImplementation((url: string, options?: RequestInit) => {
      if (String(url).includes("/api/contabilidad/aporte-capital") && options?.method === "POST") {
        capturedBody = JSON.parse(options.body as string);
        return Promise.resolve({ ok: true, status: 201, json: async () => ({ ok: true, asientoId: "asiento-aporte-uuid" }) });
      }
      return defaultFetchMock(url);
    });

    render(<ContabilidadPage />, { wrapper: makeWrapper() });

    await waitFor(() => {
      fireEvent.click(screen.getByRole("button", { name: /Aporte de Capital/i }));
    });

    const montoInput = screen.getByText(/Monto \(\$\)/i).parentElement!.querySelector("input")!;
    fireEvent.change(montoInput, { target: { value: "500000" } });

    const fechaInput = screen.getByText(/Fecha del aporte/i).parentElement!.querySelector("input")!;
    fireEvent.change(fechaInput, { target: { value: "2026-09-01" } });

    fireEvent.click(screen.getByText("Registrar aporte"));

    await waitFor(() => {
      expect(capturedBody).not.toBeNull();
    });
    expect(capturedBody).toMatchObject({ cuentaDestino: "caja", monto: 500000, fecha: "2026-09-01" });

    await waitFor(() => {
      expect(screen.getByText(/Aporte de capital registrado/i)).toBeInTheDocument();
    });
  });

  it("CP-39: REGRESIÓN (ticket 6a77ed665c4d8a8c726111ac) — 409 de período cerrado muestra el mensaje accionable en el modal sin cerrarlo", async () => {
    mockAporteResponse = {
      ok: false,
      status: 409,
      body: { error: "El período 2026-08 ya está cerrado. Elige una fecha dentro de un período abierto para registrar el aporte de capital." },
    };
    render(<ContabilidadPage />, { wrapper: makeWrapper() });

    await waitFor(() => {
      fireEvent.click(screen.getByRole("button", { name: /Aporte de Capital/i }));
    });

    const montoInput = screen.getByText(/Monto \(\$\)/i).parentElement!.querySelector("input")!;
    fireEvent.change(montoInput, { target: { value: "100000" } });

    fireEvent.click(screen.getByText("Registrar aporte"));

    await waitFor(() => {
      expect(screen.getByText(/El período 2026-08 ya está cerrado/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Registrar Aporte de Capital/i)).toBeInTheDocument();
  });
});

// ── Filtro por vendedor ──────────────────────────────────────────────────────

describe("ContabilidadPage — filtro por vendedor", () => {
  const WORKERS = [
    { clerk_id: "user_ana", nombre: "Ana", email: "ana@x.cl" },
    { clerk_id: "user_beto", nombre: "  ", email: "beto@x.cl" },
  ];
  const urls = () => (global.fetch as jest.Mock).mock.calls.map((c) => String(c[0]));
  const selector = () => screen.getByLabelText("Vendedor") as HTMLSelectElement;

  function fetchConWorkers(workers: unknown = WORKERS, informe?: (url: string) => object | null) {
    (global.fetch as jest.Mock).mockImplementation((url: string) => {
      if (String(url) === "/api/workers") return Promise.resolve({ ok: true, status: 200, json: async () => workers });
      const propio = informe?.(String(url));
      if (propio) return Promise.resolve(propio);
      return defaultFetchMock(url);
    });
  }

  beforeEach(() => {
    jest.clearAllMocks();
    (global.fetch as jest.Mock).mockReset();
    mockAdminRole = "storeAdmin";
    mockLibroDiarioResponse = {
      periodo: "junio 2026",
      desde: "2026-06-01",
      hasta: "2026-06-30",
      empresa: { nombre: "PetShop Test", rut: "76.000.000-0" },
      asientos: [],
      resumen: { total_asientos: 0, total_debitos: 0, total_creditos: 0, balanceado: true },
    };
  });

  it("CVD-C-01: muestra Todos, Sin vendedor y los vendedores de la tienda (nombre o correo)", async () => {
    fetchConWorkers();
    setup();

    await waitFor(() => expect(screen.getByRole("option", { name: "Ana" })).toBeInTheDocument());
    expect(screen.getByRole("option", { name: "beto@x.cl" })).toHaveValue("user_beto");
    expect(within(selector()).getByRole("option", { name: "Todos" })).toHaveValue("");
    expect(screen.getByRole("option", { name: "Sin vendedor" })).toHaveValue("sin-vendedor");
    expect(selector()).toHaveValue("");
    // Sin filtro los informes se piden como antes.
    expect(urls().filter((u) => u.includes("/api/contabilidad/")).every((u) => !u.includes("vendedor="))).toBe(true);
  });

  it("CVD-C-02: al elegir un vendedor se recalculan las 3 pestañas y las exportaciones llevan el filtro", async () => {
    fetchConWorkers();
    setup();
    await waitFor(() => expect(screen.getByRole("option", { name: "Ana" })).toBeInTheDocument());

    fireEvent.change(selector(), { target: { value: "user_ana" } });

    await waitFor(() => expect(urls()).toContainEqual(expect.stringMatching(/\/api\/contabilidad\/libro-diario\?.*&vendedor=user_ana$/)));
    expect(screen.getByText(/Solo ventas, anulaciones y devoluciones de este vendedor/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "PDF" }).closest("a")).toHaveAttribute("href", expect.stringContaining("&vendedor=user_ana"));
    expect(screen.getByRole("button", { name: "Excel" }).closest("a")).toHaveAttribute("href", expect.stringContaining("&vendedor=user_ana"));

    fireEvent.click(screen.getByRole("button", { name: /Balance de Comprobación/i }));
    await waitFor(() => expect(urls()).toContainEqual(expect.stringMatching(/\/api\/contabilidad\/balance-prueba\?fecha=.*&vendedor=user_ana$/)));
    expect(screen.getByRole("button", { name: "PDF" }).closest("a")).toHaveAttribute("href", expect.stringContaining("&vendedor=user_ana"));
    expect(screen.getByRole("button", { name: "Excel" }).closest("a")).toHaveAttribute("href", expect.stringContaining("&vendedor=user_ana"));

    fireEvent.click(screen.getByRole("button", { name: /Estado de Resultado/i }));
    await waitFor(() => expect(urls()).toContainEqual(expect.stringMatching(/\/api\/contabilidad\/estado-resultado\?.*&vendedor=user_ana$/)));
    expect(screen.getByRole("button", { name: "PDF" }).closest("a")).toHaveAttribute("href", expect.stringContaining("&vendedor=user_ana"));
    expect(screen.getByRole("button", { name: "Excel" }).closest("a")).toHaveAttribute("href", expect.stringContaining("&vendedor=user_ana"));

    // Volver a "Todos" quita el filtro.
    fireEvent.change(selector(), { target: { value: "" } });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "PDF" }).closest("a")).not.toHaveAttribute("href", expect.stringContaining("vendedor="))
    );
  });

  it("CVD-C-03: 'Sin vendedor' pide los informes con vendedor=sin-vendedor", async () => {
    fetchConWorkers();
    setup();

    fireEvent.change(selector(), { target: { value: "sin-vendedor" } });

    await waitFor(() => expect(urls()).toContainEqual(expect.stringMatching(/libro-diario\?.*&vendedor=sin-vendedor$/)));
  });

  it("CVD-C-04: el período cerrado lo informa la API aunque el filtro oculte el asiento de cierre", async () => {
    mockLibroDiarioResponse = { ...mockLibroDiarioResponse, asientos: [], periodo_cerrado: true };
    fetchConWorkers();
    setup();
    fireEvent.change(selector(), { target: { value: "user_ana" } });

    await waitFor(() => expect(screen.getByText(/✓ Cerrado/i)).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /Cierre de Mes/i })).toBeDisabled();
  });

  it("CVD-C-05: si la lista de vendedores falla el filtro sigue usable; un informe filtrado que falla muestra el aviso", async () => {
    fetchConWorkers({ error: "Error interno" }, (url) =>
      url.includes("vendedor=sin-vendedor") ? { ok: false, status: 404, json: async () => ({ error: "Vendedor no encontrado" }) } : null
    );
    setup();
    await waitFor(() => expect(urls()).toContain("/api/workers"));
    expect(within(selector()).getAllByRole("option").map((o) => o.textContent)).toEqual(["Todos", "Sin vendedor"]);

    fireEvent.change(selector(), { target: { value: "sin-vendedor" } });

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/No se pudo cargar el informe/i));
  });
});
