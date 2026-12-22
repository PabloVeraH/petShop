/**
 * Tests DV-01 a DV-10: DevolucionModal — selección de ítems, habilitar Continuar y flujo paso 2
 * @jest-environment jsdom
 */
import "@testing-library/jest-dom";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

// ── Mocks ─────────────────────────────────────────────────────────────────────

jest.mock("@/components/ui/button", () => ({
  Button: ({
    children, onClick, disabled,
  }: {
    children: ReactNode; onClick?: () => void; disabled?: boolean;
  }) => (
    <button onClick={onClick} disabled={disabled}>{children}</button>
  ),
}));

jest.mock("@/components/ui/input", () => ({
  Input: ({
    value, onChange, onClick, onKeyDown, min, max, type, className, placeholder,
  }: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input
      type={type}
      placeholder={placeholder}
      value={value}
      onChange={onChange}
      onClick={onClick}
      onKeyDown={onKeyDown}
      min={min}
      max={max}
      className={className}
    />
  ),
}));

const mockInvalidateQueries = jest.fn();
jest.mock("@tanstack/react-query", () => ({
  ...jest.requireActual("@tanstack/react-query"),
  useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
}));

global.fetch = jest.fn();

// ── Fixtures ──────────────────────────────────────────────────────────────────

const ITEM_1 = {
  id: "item-1",
  cantidad: 2,
  precio_unitario: 10000,
  subtotal: 20000,
  productos: { nombre: "Alimento Premium 1kg" },
};

const ITEM_2 = {
  id: "item-2",
  cantidad: 1,
  precio_unitario: 5000,
  subtotal: 5000,
  productos: { nombre: "Juguete Pelota" },
};

const BASE_PROPS = {
  isOpen: true,
  ventaId: "venta-test-123",
  ventaTotal: 25000,
  items: [ITEM_1, ITEM_2],
  clienteId: "cliente-1",
  onClose: jest.fn(),
  onSuccess: jest.fn(),
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  }
  return Wrapper;
}

function setup(overrideProps = {}) {
  const props = { ...BASE_PROPS, ...overrideProps };
  render(
    <DevolucionModal {...props} />,
    { wrapper: makeWrapper() }
  );
  return props;
}

import { DevolucionModal } from "@/components/sales/DevolucionModal";

// ── Suite ─────────────────────────────────────────────────────────────────────

describe("DevolucionModal — Paso 1: selección de ítems", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ numeroNc: "NC-20260624-ABC12345", notaCreditoId: "nc-id-1" }),
    });
  });

  // DV-01: REGRESIÓN — el checkbox responde al click y activa el botón Continuar
  it("DV-01: al hacer click en el checkbox del primer ítem, el botón Continuar se habilita", () => {
    setup();
    const continuar = screen.getByRole("button", { name: /Continuar/i });
    expect(continuar).toBeDisabled();

    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[0]);

    expect(continuar).not.toBeDisabled();
  });

  // DV-02: REGRESIÓN — click en el div contenedor también selecciona el ítem
  it("DV-02: hacer click en el div del producto también selecciona el ítem", () => {
    setup();
    const continuar = screen.getByRole("button", { name: /Continuar/i });

    // Clickear el texto del producto dentro del div clickeable
    fireEvent.click(screen.getByText("Alimento Premium 1kg"));

    expect(continuar).not.toBeDisabled();
  });

  // DV-03: checkbox refleja el estado seleccionado después del click
  it("DV-03: checkbox queda marcado después de seleccionar el ítem", () => {
    setup();
    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes[0]).not.toBeChecked();

    fireEvent.click(checkboxes[0]);

    expect(checkboxes[0]).toBeChecked();
  });

  // DV-04: segundo click en checkbox deselecciona el ítem
  it("DV-04: segundo click en checkbox deselecciona el ítem y deshabilita Continuar", () => {
    setup();
    const checkboxes = screen.getAllByRole("checkbox");
    const continuar = screen.getByRole("button", { name: /Continuar/i });

    fireEvent.click(checkboxes[0]);
    expect(continuar).not.toBeDisabled();
    expect(checkboxes[0]).toBeChecked();

    fireEvent.click(checkboxes[0]);
    expect(continuar).toBeDisabled();
    expect(checkboxes[0]).not.toBeChecked();
  });

  // DV-05: seleccionar múltiples ítems acumula el monto correctamente
  it("DV-05: seleccionar dos ítems muestra la suma de ambos montos", () => {
    setup();
    const checkboxes = screen.getAllByRole("checkbox");

    fireEvent.click(checkboxes[0]); // ITEM_1: 2 × $10.000 = $20.000
    fireEvent.click(checkboxes[1]); // ITEM_2: 1 × $5.000  = $5.000

    expect(screen.getByText(/Monto a devolver/i)).toBeInTheDocument();
    expect(screen.getByText("$25.000")).toBeInTheDocument();
  });

  // DV-06: campo cantidad aparece solo cuando el ítem está seleccionado
  it("DV-06: campo de cantidad aparece solo después de seleccionar el ítem", () => {
    setup();
    // El input type=number (spinbutton) no existe antes de seleccionar
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("checkbox")[0]);

    expect(screen.getByRole("spinbutton")).toBeInTheDocument();
  });

  // DV-07: sin selección el modal permanece en paso 1 con Continuar deshabilitado
  it("DV-07: sin seleccionar ítems el botón Continuar permanece deshabilitado", () => {
    setup();
    const continuar = screen.getByRole("button", { name: /Continuar/i });
    fireEvent.click(continuar); // click intencionado en botón deshabilitado
    // Sigue en paso 1 — título no cambia a "Paso 2"
    expect(screen.queryByText(/Paso 2/i)).not.toBeInTheDocument();
    expect(continuar).toBeDisabled();
  });

  // DV-08: modal no se renderiza cuando isOpen=false
  it("DV-08: cuando isOpen=false el modal no se muestra", () => {
    setup({ isOpen: false });
    expect(screen.queryByText(/Devolución/i)).not.toBeInTheDocument();
  });

  // DV-11: REGRESIÓN — con descuento 10%, monto a devolver es proporcional
  it("DV-11: con descuento 10%, el monto a devolver refleja el precio pagado", () => {
    setup({ descuento: 10 });
    // ITEM_1: 2 × $10.000 × 0.9 = $18.000
    fireEvent.click(screen.getAllByRole("checkbox")[0]);

    expect(screen.getByText("$18.000")).toBeInTheDocument();
    expect(screen.queryByText("$20.000")).not.toBeInTheDocument();
  });

  // DV-12: sin descuento (0%), monto normal sin línea de descuento
  it("DV-12: con descuento 0%, el monto es el precio original completo", () => {
    setup({ descuento: 0 });
    // ITEM_1: 2 × $10.000 = $20.000
    fireEvent.click(screen.getByText("Alimento Premium 1kg"));
    // ITEM_2: 1 × $5.000 = $5.000
    fireEvent.click(screen.getByText("Juguete Pelota"));

    expect(screen.getByText("$25.000")).toBeInTheDocument();
  });

  // DV-13: con descuento, el precio por unidad muestra tachado + nuevo precio
  it("DV-13: con descuento 10%, el precio unitario se muestra tachado con el nuevo precio", () => {
    setup({ descuento: 10 });
    fireEvent.click(screen.getAllByRole("checkbox")[0]);

    // El texto original $10.000 debe aparecer tachado y el nuevo $9.000 visible
    const priceTexts = screen.getAllByText(/c\/u/);
    expect(priceTexts[0]).toHaveTextContent("$9.000");
  });
});

describe("DevolucionModal — Paso 2: tipo de reembolso", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ numeroNc: "NC-20260624-XYZ99999", notaCreditoId: "nc-id-2" }),
    });
  });

  function selectItemAndAdvance() {
    const checkboxes = screen.getAllByRole("checkbox");
    fireEvent.click(checkboxes[0]);
    fireEvent.click(screen.getByRole("button", { name: /Continuar/i }));
  }

  // DV-09: avanzar a paso 2 después de seleccionar un ítem
  it("DV-09: tras seleccionar un ítem y clickear Continuar se muestra el paso 2", () => {
    setup();
    selectItemAndAdvance();
    expect(screen.getByText(/Paso 2/i)).toBeInTheDocument();
    expect(screen.getByText(/Tipo de reembolso/i)).toBeInTheDocument();
  });

  // DV-10: botón Confirmar llama al API y muestra pantalla de éxito
  it("DV-10: al confirmar la devolución se llama a /api/notas-credito y se muestra éxito", async () => {
    setup();
    selectItemAndAdvance();

    fireEvent.click(screen.getByRole("button", { name: /Confirmar devolución/i }));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/notas-credito",
        expect.objectContaining({ method: "POST" })
      );
    });

    await waitFor(() => {
      expect(screen.getByText(/Devolución registrada/i)).toBeInTheDocument();
    });
  });

  // DV-15: REGRESIÓN — motivo completo se envía en el body, no truncado por focus steal
  it("DV-15: el motivo completo con acentos se envía en el body del fetch", async () => {
    setup();
    selectItemAndAdvance();

    const motivoInput = screen.getByPlaceholderText(/Producto defectuoso/i);
    fireEvent.change(motivoInput, { target: { value: "QA test - devolución Arena Arenero" } });

    fireEvent.click(screen.getByRole("button", { name: /Confirmar devolución/i }));

    await waitFor(() => {
      expect(screen.getByText(/Devolución registrada/i)).toBeInTheDocument();
    });

    const fetchCall = (global.fetch as jest.Mock).mock.calls.find(
      ([url]: [string]) => url === "/api/notas-credito"
    );
    expect(fetchCall).toBeDefined();
    const body = JSON.parse(fetchCall![1].body);
    expect(body.motivo).toBe("QA test - devolución Arena Arenero");
  });

  // DV-16: REGRESIÓN — motivo vacío se envía como null
  it("DV-16: motivo vacío se envía como null en el body", async () => {
    setup();
    selectItemAndAdvance();

    fireEvent.click(screen.getByRole("button", { name: /Confirmar devolución/i }));

    await waitFor(() => {
      expect(screen.getByText(/Devolución registrada/i)).toBeInTheDocument();
    });

    const fetchCall = (global.fetch as jest.Mock).mock.calls.find(
      ([url]: [string]) => url === "/api/notas-credito"
    );
    expect(fetchCall).toBeDefined();
    const body = JSON.parse(fetchCall![1].body);
    expect(body.motivo).toBeNull();
  });

  // DV-17: REGRESIÓN — escribir en Motivo no vuelve a robar el foco del
  // ModalOverlay real (no mockeado en este archivo). DV-15 solo prueba que
  // el valor final llega íntegro al fetch con un solo fireEvent.change (todo
  // el texto de una vez), lo cual nunca ejercita el mecanismo real del bug:
  // cada keystroke dispara onChange → setMotivo → re-render → resetForm (no
  // memoizado) obtiene una referencia nueva → ModalOverlay recibe un onClose
  // nuevo. Antes del fix (commit 1270b13), el efecto de foco de ModalOverlay
  // dependía de [open, onClose], así que esa referencia nueva lo hacía
  // volver a llamar ref.current?.focus() en cada keystroke, robando el foco
  // del input Motivo. Este test verifica el mecanismo real: que escribir no
  // dispara un nuevo focus() del overlay tras el que ya ocurrió al abrir.
  it("DV-17: REGRESIÓN — escribir en Motivo no vuelve a robar el foco del ModalOverlay", async () => {
    const focusSpy = jest.spyOn(HTMLElement.prototype, "focus");
    setup();
    selectItemAndAdvance();
    const llamadasAlAbrir = focusSpy.mock.calls.length;
    expect(llamadasAlAbrir).toBeGreaterThan(0);

    const motivoInput = screen.getByPlaceholderText(/Producto defectuoso/i);
    fireEvent.change(motivoInput, { target: { value: "QA test - devolución Arena Arenero" } });

    expect(motivoInput).toHaveValue("QA test - devolución Arena Arenero");
    expect(focusSpy).toHaveBeenCalledTimes(llamadasAlAbrir);

    focusSpy.mockRestore();
  });

  // DV-14: REGRESIÓN — confirmar devolución invalida ["ventas"] con refetchType "all"
  it("DV-14: REGRESIÓN — devolución invalida ['ventas'] con refetchType 'all'", async () => {
    setup();
    selectItemAndAdvance();

    fireEvent.click(screen.getByRole("button", { name: /Confirmar devolución/i }));

    await waitFor(() => {
      expect(screen.getByText(/Devolución registrada/i)).toBeInTheDocument();
    });

    // Debe invalidar el detalle de la venta, con refetchType "all" (el
    // detalle puede estar desmontado si la devolución se disparó desde otra
    // vista — mismo patrón que VT-03/IV-04/CT-04/LP-04).
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["venta", "venta-test-123"], refetchType: "all" });
    // Debe invalidar el listado con refetchType "all"
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["ventas"], refetchType: "all" });
    // También debe invalidar queries relacionadas, también con refetchType "all"
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["notas-credito", "venta-test-123"], refetchType: "all" });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["saldo", "cliente-1"], refetchType: "all" });
    // La devolución puede restituir stock → inventario/productos/lotes deben invalidarse
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["inventario"] });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["productos"] });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["lotes"], refetchType: "all" });
    // NO debe llamar ninguna de las cuatro sin refetchType (versión bugueada)
    expect(mockInvalidateQueries).not.toHaveBeenCalledWith({ queryKey: ["ventas"] });
    expect(mockInvalidateQueries).not.toHaveBeenCalledWith({ queryKey: ["venta", "venta-test-123"] });
    expect(mockInvalidateQueries).not.toHaveBeenCalledWith({ queryKey: ["notas-credito", "venta-test-123"] });
    expect(mockInvalidateQueries).not.toHaveBeenCalledWith({ queryKey: ["saldo", "cliente-1"] });
    expect(mockInvalidateQueries).not.toHaveBeenCalledWith({ queryKey: ["inventario"], refetchType: "all" });
    expect(mockInvalidateQueries).not.toHaveBeenCalledWith({ queryKey: ["productos"], refetchType: "all" });
    expect(mockInvalidateQueries).not.toHaveBeenCalledWith({ queryKey: ["lotes"] });
  });

  // DV-18 — MEJORA (ticket Trello 6a62eb3057bc5972b4ca8dcc): motivo sigue
  // opcional, pero si se escribe algo debe alcanzar un mínimo de trazabilidad
  // real. Muestra el error y bloquea "Confirmar devolución" sin llamar al API.
  it("DV-18: motivo con menos de 5 caracteres muestra error y bloquea Confirmar devolución", async () => {
    setup();
    selectItemAndAdvance();

    const motivoInput = screen.getByPlaceholderText(/Producto defectuoso/i);
    fireEvent.change(motivoInput, { target: { value: "abc" } });

    expect(screen.getByText(/El motivo debe tener al menos 5 caracteres/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Confirmar devolución/i })).toBeDisabled();

    const fetchCallsAntes = (global.fetch as jest.Mock).mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: /Confirmar devolución/i }));
    expect((global.fetch as jest.Mock).mock.calls.length).toBe(fetchCallsAntes);
  });

  // DV-19: REGRESIÓN (ticket Trello 6a76cc3f6fc812dda0a2ce43) — si el POST a
  // /api/notas-credito falla (ej. 500 del RPC crear_nota_credito_tx), el modal
  // debe mostrar el mensaje de error al usuario en vez de quedarse abierto en
  // silencio. El ticket reportaba "el modal permanece abierto sin feedback".
  it("DV-19: error del API muestra el mensaje en el modal (no queda en silencio)", async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      json: async () => ({ error: 'Error creando nota de crédito: record "v_item" has no field "item"' }),
    });
    setup();
    selectItemAndAdvance();

    fireEvent.click(screen.getByRole("button", { name: /Confirmar devolución/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        'Error creando nota de crédito: record "v_item" has no field "item"'
      );
    });
    // El modal sigue abierto (el usuario puede corregir y reintentar), no se muestra éxito
    expect(screen.queryByText(/Devolución registrada/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Paso 2/i)).toBeInTheDocument();
    expect(BASE_PROPS.onClose).not.toHaveBeenCalled();
  });

  // DV-20: REGRESIÓN (ticket Trello 6a76cba663fe913460f537d0) — la popup de la
  // NC (autoPrint → window.print()) debe abrirse con "noopener". Sin él, la popup
  // same-origin compartía el proceso renderer con la pestaña que la abrió y el
  // diálogo de impresión bloqueaba el hilo principal (freeze 10-60s). Igual que
  // PP-17 en el POS.
  it("DV-20: la popup de la NC se abre con 'noopener' (no congela la pestaña origen)", async () => {
    const mockOpen = jest.fn().mockReturnValue(null);
    const originalOpen = window.open;
    window.open = mockOpen as unknown as typeof window.open;
    try {
      setup();
      selectItemAndAdvance();

      fireEvent.click(screen.getByRole("button", { name: /Confirmar devolución/i }));

      await waitFor(() => {
        expect(screen.getByText(/Devolución registrada/i)).toBeInTheDocument();
      });

      expect(mockOpen).toHaveBeenCalledWith(
        "/nota-credito/nc-id-2?autoPrint=1",
        "_blank",
        expect.stringContaining("noopener")
      );
    } finally {
      window.open = originalOpen;
    }
  });
});

// ── Fase 1b — devolución de granel (migración 078, G7) ─────────────────────
// La línea granel (kg) se devuelve completa; los gramos vuelven al saco
// abierto en la BD (verificado en stock_canales_fase1b_verificacion.sql G9).
describe("DevolucionModal — granel", () => {
  const ITEM_GRANEL = {
    id: "item-granel",
    cantidad: 0.6,               // pendiente: 1000 g vendidos − 400 g ya devueltos
    precio_unitario: 5000,       // por kg
    subtotal: 5000,
    productos: { nombre: "Alimento granel" },
    es_granel: true,
    gramos: 1000,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ numeroNc: "NC-20260924-GRANEL01", notaCreditoId: "nc-granel" }),
    });
  });

  it("DV-21: línea granel muestra los gramos a devolver y no ofrece editar la cantidad", () => {
    setup({ items: [ITEM_GRANEL] });
    expect(screen.getByText(/\$5\.000 \/kg/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    expect(screen.getByText(/se devuelven 600 g/)).toBeInTheDocument();
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
  });

  it("DV-22: confirmar envía la cantidad pendiente en kg (0.6) a POST /api/notas-credito", async () => {
    setup({ items: [ITEM_GRANEL] });
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    fireEvent.click(screen.getByRole("button", { name: /Continuar/i }));
    fireEvent.click(screen.getByRole("button", { name: /Confirmar devolución/i }));

    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith("/api/notas-credito", expect.objectContaining({ method: "POST" })));
    const body = JSON.parse((global.fetch as jest.Mock).mock.calls.find(([u]: [string]) => u === "/api/notas-credito")[1].body);
    expect(body.items).toEqual([{ ventaItemId: "item-granel", cantidadDevuelta: 0.6, restituirStock: true }]);
  });
});

// VGV-C-08 — granel (099): el monto que se muestra es lo cobrado, igual que
// crear_nota_credito_tx (VGV-SQL-03/04/05), no kg × precio.
describe("DevolucionModal — monto de una línea a granel vendida por valor", () => {
  const linea = (pendiente: number) => ({
    id: "item-valor", cantidad: pendiente, precio_unitario: 11000, subtotal: 2000,
    productos: { nombre: "Alimento" }, es_granel: true, gramos: 182,
  });
  const avanzar = () => {
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    fireEvent.click(screen.getByRole("button", { name: /Continuar/i }));
  };

  it("VGV-C-08: completa $2.000 (no $2.002); con 10 % $1.800; el resto tras devolver 61 g, $1.330", () => {
    setup({ items: [linea(0.182)] });
    avanzar();
    expect(screen.getByText(/\$2\.000/)).toBeInTheDocument();
    expect(screen.queryByText(/\$2\.002/)).not.toBeInTheDocument();
    cleanup();

    setup({ items: [linea(0.182)], descuento: 10 });
    avanzar();
    expect(screen.getByText(/\$1\.800/)).toBeInTheDocument();
    cleanup();

    setup({ items: [linea(0.121)] });
    avanzar();
    expect(screen.getByText(/\$1\.330/)).toBeInTheDocument(); // 2000 − 670
  });
});

// DV-23…DV-25 — dueño de la NC (migración 093): toda NC es de un cliente y
// solo él la usa. El control real es crear_nota_credito_tx (PV009, I-836 y
// PMX-SQL-20); aquí, que el cajero pueda registrarlo cuando la venta no tenía.
describe("DevolucionModal — cliente de la NC (DV-23 a DV-25)", () => {
  // Mismo paso 1 que el resto del archivo: marcar el primer ítem y continuar.
  function selectItemAndAdvance() {
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    fireEvent.click(screen.getByRole("button", { name: /Continuar/i }));
  }

  const OK_NC = { ok: true, json: async () => ({ numeroNc: "NC-1", notaCreditoId: "nc-1" }) };
  const bodyPost = () => {
    const call = (global.fetch as jest.Mock).mock.calls.find(([url, init]) => url === "/api/notas-credito" && init?.method === "POST");
    return call ? JSON.parse(call[1].body) : undefined;
  };

  beforeEach(() => jest.clearAllMocks());

  it("DV-23: venta con cliente → no pide cliente y no envía clienteId (la NC es del cliente de la venta)", async () => {
    (global.fetch as jest.Mock).mockResolvedValue(OK_NC);
    setup();
    selectItemAndAdvance();
    expect(screen.queryByTestId("dueno-nc")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Confirmar devolución/i }));
    await waitFor(() => expect(bodyPost()).toBeDefined());
    expect(bodyPost()).not.toHaveProperty("clienteId");
  });

  const RUT_FMT = "11.111.111-1";
  const escribirRut = (v: string) =>
    fireEvent.change(screen.getByPlaceholderText("RUT del cliente"), { target: { value: v } });
  const llamadasClientes = () =>
    (global.fetch as jest.Mock).mock.calls.filter(([url]) => String(url).startsWith("/api/clientes"));

  it("DV-24: venta sin cliente → Confirmar bloqueado hasta encontrar el cliente por RUT; el POST lleva su id", async () => {
    (global.fetch as jest.Mock).mockImplementation((url: string) =>
      Promise.resolve(url.startsWith("/api/clientes")
        ? { ok: true, json: async () => ({ id: "cli-9", nombre: "Ana Pérez", rut: RUT_FMT }) }
        : OK_NC));
    setup({ clienteId: null });
    selectItemAndAdvance();
    expect(screen.getByTestId("dueno-nc")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Confirmar devolución/i })).toBeDisabled();

    escribirRut(RUT_FMT); // la búsqueda se dispara sola (sin botón Buscar)
    expect(await screen.findByText("Ana Pérez")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Confirmar devolución/i }));
    await waitFor(() => expect(bodyPost()).toEqual(expect.objectContaining({ clienteId: "cli-9" })));
  });

  it("DV-25: RUT sin cliente registrado → mensaje y sigue bloqueado", async () => {
    (global.fetch as jest.Mock).mockImplementation((url: string) =>
      Promise.resolve(url.startsWith("/api/clientes") ? { ok: true, json: async () => null } : OK_NC));
    setup({ clienteId: null });
    selectItemAndAdvance();
    escribirRut("22.222.222-2");
    expect(await screen.findByText(/No hay un cliente con ese RUT/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Registrar cliente/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Confirmar devolución/i })).toBeDisabled();
  });

  it("DV-26: RUT sin puntos se autoformatea y la búsqueda usa /api/clientes?rut=<formateado>", async () => {
    (global.fetch as jest.Mock).mockImplementation((url: string) =>
      Promise.resolve(url.startsWith("/api/clientes") ? { ok: true, json: async () => null } : OK_NC));
    setup({ clienteId: null });
    selectItemAndAdvance();
    escribirRut("111111111");
    expect(screen.getByPlaceholderText("RUT del cliente")).toHaveValue(RUT_FMT);
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith("/api/clientes?rut=11.111.111-1", undefined));
  });

  it("DV-27: registrar en línea → POST /api/clientes con rut y nombre; el cliente nuevo es el dueño de la NC", async () => {
    (global.fetch as jest.Mock).mockImplementation((url: string, init?: { method?: string }) => {
      if (url === "/api/clientes" && init?.method === "POST")
        return Promise.resolve({ ok: true, json: async () => ({ id: "cli-nuevo", nombre: "Luis Soto", rut: RUT_FMT }) });
      return Promise.resolve(url.startsWith("/api/clientes") ? { ok: true, json: async () => null } : OK_NC);
    });
    setup({ clienteId: null });
    selectItemAndAdvance();
    escribirRut(RUT_FMT);
    fireEvent.click(await screen.findByRole("button", { name: /Registrar cliente/i }));

    // Formulario en línea con el RUT ya escrito; inputs: RUT, Nombre, Email, Teléfono
    const inputs = screen.getAllByRole("textbox");
    expect(screen.getByDisplayValue(RUT_FMT)).toBeInTheDocument();
    fireEvent.change(inputs[1], { target: { value: "Luis Soto" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    expect(await screen.findByText("Luis Soto")).toBeInTheDocument();
    const post = (global.fetch as jest.Mock).mock.calls.find(([u, i]) => u === "/api/clientes" && i?.method === "POST");
    expect(post[1].headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(post[1].body)).toEqual(expect.objectContaining({ rut: RUT_FMT, nombre: "Luis Soto" }));
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["cliente", RUT_FMT] });
    expect(mockInvalidateQueries).toHaveBeenCalledWith({ queryKey: ["clientes"] });

    fireEvent.click(screen.getByRole("button", { name: /Confirmar devolución/i }));
    await waitFor(() => expect(bodyPost()).toEqual(expect.objectContaining({ clienteId: "cli-nuevo" })));
  });

  it("DV-28: error del alta se ve en pantalla y no se fija dueño", async () => {
    (global.fetch as jest.Mock).mockImplementation((url: string, init?: { method?: string }) => {
      if (url === "/api/clientes" && init?.method === "POST")
        return Promise.resolve({ ok: false, json: async () => ({ error: "RUT ya registrado" }) });
      return Promise.resolve(url.startsWith("/api/clientes") ? { ok: true, json: async () => null } : OK_NC);
    });
    setup({ clienteId: null });
    selectItemAndAdvance();
    escribirRut(RUT_FMT);
    fireEvent.click(await screen.findByRole("button", { name: /Registrar cliente/i }));
    const inputs = screen.getAllByRole("textbox");
    fireEvent.change(inputs[1], { target: { value: "Luis Soto" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("RUT ya registrado");
    expect(screen.getByRole("button", { name: "Guardar" })).toBeInTheDocument(); // sigue en el formulario
    expect(bodyPost()).toBeUndefined();
  });

  it("DV-29: cancelar el alta vuelve al buscador y la NC sigue bloqueada", async () => {
    (global.fetch as jest.Mock).mockImplementation((url: string) =>
      Promise.resolve(url.startsWith("/api/clientes") ? { ok: true, json: async () => null } : OK_NC));
    setup({ clienteId: null });
    selectItemAndAdvance();
    escribirRut(RUT_FMT);
    fireEvent.click(await screen.findByRole("button", { name: /Registrar cliente/i }));
    fireEvent.click(screen.getAllByRole("button", { name: "Cancelar" }).pop()!);

    expect(screen.getByPlaceholderText("RUT del cliente")).toHaveValue(RUT_FMT);
    expect(screen.queryByRole("button", { name: "Guardar" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Confirmar devolución/i })).toBeDisabled();
    expect(llamadasClientes().some(([, i]) => i?.method === "POST")).toBe(false);
  });
});
