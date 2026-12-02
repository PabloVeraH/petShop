/**
 * Tests RC-01 a RC-20, RHV-C-01 a RHV-C-11, RFD-C-01 a RFD-C-07 y RMP-C-01 a RMP-C-03: ReportesTab — renderizado, PieChart, tooltip y export CSV
 * @jest-environment jsdom
 */
import "@testing-library/jest-dom";
import { act, render, screen, waitFor, fireEvent } from "@testing-library/react";
import { hoyNegocioISO, sumarDiasISO } from "@/lib/dates";

// ── Mock data ─────────────────────────────────────────────────────────────────

const MOCK_DATA = {
  periodo: 30,
  totalPeriodo: 875136,
  totalTransacciones: 11,
  ticketPromedio: 79558,
  ventasPorDia: [["2026-04-10", { total: 100000, transacciones: 3 }]] as [string, { total: number; transacciones: number }][],
  topProductos: [{ nombre: "Alimento Premium", cantidad: 5, revenue: 50000 }],
  topClientes: [{ nombre: "Juan Pérez", total: 50000, compras: 2 }],
  metodos: { efectivo: 500000 },
  // pos 80%, rappi 20%
  canales: {
    pos:   { total: 700000, transacciones: 8 },
    rappi: { total: 175136, transacciones: 3 },
  },
  // presencial 65%, instagram 32%, whatsapp 3%
  procedencias: {
    presencial: { total: 568211, transacciones: 8 },
    instagram:  { total: 280150, transacciones: 3 },
    whatsapp:   { total: 26775,  transacciones: 1 },
  },
  prediccion7dias: 200000,
  promedioDiario: 28571,
};

// ── Fetch mock ────────────────────────────────────────────────────────────────

// Por defecto (lista de vendedores, GET /api/workers): vacía. Cada test
// antepone con mockFetch() la respuesta de /api/reports.
global.fetch = jest.fn();
beforeEach(() => {
  (global.fetch as jest.Mock).mockReset().mockResolvedValue({ ok: true, json: async () => [] });
});

// Sesión de Clerk en el cliente: admin por defecto (botones de export visibles).
let mockUserMeta: Record<string, unknown> = { storeAdmin: true };
jest.mock("@clerk/nextjs", () => ({ useUser: () => ({ user: { publicMetadata: mockUserMeta } }) }));

function mockFetch(data: object = MOCK_DATA) {
  (global.fetch as jest.Mock).mockResolvedValueOnce({ json: async () => data });
}

// ── Import after mocks ────────────────────────────────────────────────────────

import ReportesTab from "@/app/(app)/dashboard/components/ReportesTab";

// ── Helpers ───────────────────────────────────────────────────────────────────

function setup(data: object = MOCK_DATA) {
  mockFetch(data);
  render(<ReportesTab />);
}

async function waitForData() {
  await waitFor(() =>
    expect(screen.getByText("Total Ventas período")).toBeInTheDocument(),
  );
}

// ── Suite: renderizado básico ─────────────────────────────────────────────────

describe("ReportesTab — renderizado básico", () => {
  // RC-01
  it("RC-01: muestra 'Cargando...' mientras la petición está en vuelo", () => {
    (global.fetch as jest.Mock).mockReturnValueOnce(new Promise(() => {}));
    render(<ReportesTab />);
    expect(screen.getByText("Cargando...")).toBeInTheDocument();
  });

  // RC-02
  it("RC-02: renderiza KPIs con los valores formateados tras cargar datos", async () => {
    setup();
    await waitForData();
    // totalPeriodo: fmt(875136) = "$875.136" en es-CL
    expect(screen.getByText("$875.136")).toBeInTheDocument();
    // totalTransacciones
    expect(screen.getByText("11")).toBeInTheDocument();
  });

  // RC-03
  it("RC-03: renderiza el encabezado 'Ventas por canal' cuando hay datos", async () => {
    setup();
    await waitForData();
    expect(screen.getByText("Ventas por canal")).toBeInTheDocument();
  });

  // RC-04
  it("RC-04: oculta la sección 'Ventas por canal' cuando canales está vacío", async () => {
    setup({ ...MOCK_DATA, canales: {} });
    await waitForData();
    expect(screen.queryByText("Ventas por canal")).not.toBeInTheDocument();
  });

  // RC-05
  it("RC-05: renderiza el encabezado 'Procedencia de ventas' cuando hay datos", async () => {
    setup();
    await waitForData();
    expect(screen.getByText("Procedencia de ventas")).toBeInTheDocument();
  });

  // RC-06
  it("RC-06: oculta la sección 'Procedencia de ventas' cuando procedencias está vacío", async () => {
    setup({ ...MOCK_DATA, procedencias: {} });
    await waitForData();
    expect(screen.queryByText("Procedencia de ventas")).not.toBeInTheDocument();
  });
});

// ── Suite: PieChart — etiquetas de porcentaje ─────────────────────────────────

describe("ReportesTab — PieChart etiquetas de porcentaje", () => {
  // RC-07
  it("RC-07: muestra etiquetas de % en tramos ≥ 5% (canales: POS 80%, Rappi 20%)", async () => {
    setup();
    await waitForData();
    expect(screen.getByText("80%")).toBeInTheDocument();
    expect(screen.getByText("20%")).toBeInTheDocument();
  });

  // RC-08
  it("RC-08: omite etiqueta de % en tramos < 5% (whatsapp ≈ 3%)", async () => {
    setup();
    await waitForData();
    expect(screen.queryByText("3%")).not.toBeInTheDocument();
  });

  // RC-09
  it("RC-09: renderiza la leyenda con el nombre de cada procedencia", async () => {
    setup();
    await waitForData();
    expect(screen.getByText("Presencial")).toBeInTheDocument();
    expect(screen.getByText("Instagram")).toBeInTheDocument();
    expect(screen.getByText("WhatsApp")).toBeInTheDocument();
  });

  // RC-10
  it("RC-10: muestra 'Sin datos' cuando todos los totales del gráfico son 0", async () => {
    setup({
      ...MOCK_DATA,
      canales:     { pos: { total: 0, transacciones: 0 } },
      procedencias: { presencial: { total: 0, transacciones: 0 } },
    });
    await waitForData();
    const sinDatos = screen.getAllByText("Sin datos");
    // Un "Sin datos" por cada PieChart (canales y procedencias)
    expect(sinDatos.length).toBeGreaterThanOrEqual(2);
  });
});

// ── Suite: PieChart — tooltip ─────────────────────────────────────────────────

describe("ReportesTab — PieChart tooltip", () => {
  // RC-11
  it("RC-11: muestra tooltip con nombre, monto y cantidad de ventas al entrar en un tramo de canal", async () => {
    setup();
    await waitForData();

    // Los paths de canales están en el primer SVG del DOM.
    // El primer path corresponde al canal con mayor total: pos (700 000 → 80%)
    // El primer gráfico de torta es el de canales.
    const firstCanalPath = document.querySelector("svg[viewBox=\"0 0 240 240\"]")!.querySelector("path")!;
    fireEvent.mouseEnter(firstCanalPath, { clientX: 100, clientY: 100 });

    await waitFor(() => expect(screen.getByText("$700.000")).toBeInTheDocument());
    expect(screen.getByText("8 ventas")).toBeInTheDocument();
  });

  // RC-12
  it("RC-12: oculta el tooltip al salir del tramo", async () => {
    setup();
    await waitForData();

    // El primer gráfico de torta es el de canales.
    const firstCanalPath = document.querySelector("svg[viewBox=\"0 0 240 240\"]")!.querySelector("path")!;
    fireEvent.mouseEnter(firstCanalPath, { clientX: 100, clientY: 100 });
    await waitFor(() => expect(screen.getByText("$700.000")).toBeInTheDocument());

    fireEvent.mouseLeave(firstCanalPath);
    await waitFor(() => expect(screen.queryByText("$700.000")).not.toBeInTheDocument());
  });
});

// ── Suite: selector de período ────────────────────────────────────────────────

describe("ReportesTab — selector de período", () => {
  // RC-13
  it("RC-13: al hacer click en '7 días' re-fetch con periodo=7", async () => {
    setup();
    await waitForData();

    mockFetch();
    fireEvent.click(screen.getByText("7 días"));

    await waitFor(() =>
      expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining("periodo=7")),
    );
  });
});

// ── Suite: export CSV (solo admins) ──────────────────────────────────────────
// El gate de la UI es conveniencia: el control real es GET /api/reports/export
// → 403 para quien no sea storeAdmin de la tienda ni systemAdmin (I-746).

describe("ReportesTab — export CSV", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUserMeta = { storeAdmin: true };
  });

  it("RC-14: el storeWorker no ve los botones de export; storeAdmin y systemAdmin sí", async () => {
    mockUserMeta = {};
    mockFetch();
    const { unmount } = render(<ReportesTab />);
    expect(screen.queryByText("↓ Ventas CSV")).not.toBeInTheDocument();
    expect(screen.queryByText("↓ Inventario CSV")).not.toBeInTheDocument();
    expect(screen.queryByText("↓ Métodos de Pago")).not.toBeInTheDocument();
    unmount();

    for (const meta of [{ storeAdmin: true }, { systemAdmin: true }]) {
      mockUserMeta = meta;
      mockFetch();
      const r = render(<ReportesTab />);
      expect(screen.getByText("↓ Ventas CSV")).toBeInTheDocument();
      expect(screen.getByText("↓ Inventario CSV")).toBeInTheDocument();
      expect(screen.getByText("↓ Métodos de Pago")).toBeInTheDocument();
      r.unmount();
    }
  });

  it("RC-15: 'Ventas CSV' pide /api/reports/export con el período en pantalla y descarga el archivo", async () => {
    setup();
    await waitForData();
    const click = jest.fn();
    const origCreate = document.createElement.bind(document);
    const spy = jest.spyOn(document, "createElement").mockImplementation((tag: string) =>
      tag === "a" ? ({ click, href: "", download: "" } as unknown as HTMLAnchorElement) : origCreate(tag));
    (URL as unknown as Record<string, unknown>).createObjectURL = jest.fn(() => "blob:x");
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: true, status: 200, blob: async () => new Blob(["a,b"]) });

    fireEvent.click(screen.getByText("↓ Ventas CSV"));

    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(global.fetch).toHaveBeenLastCalledWith("/api/reports/export?tipo=ventas&periodo=30");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    spy.mockRestore();
  });

  it("RC-16: si la API rechaza (403) muestra el error y no descarga nada", async () => {
    setup();
    await waitForData();
    const click = jest.fn();
    const origCreate = document.createElement.bind(document);
    const spy = jest.spyOn(document, "createElement").mockImplementation((tag: string) =>
      tag === "a" ? ({ click, href: "", download: "" } as unknown as HTMLAnchorElement) : origCreate(tag));
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: false, status: 403, json: async () => ({ error: "Forbidden" }) });

    fireEvent.click(screen.getByText("↓ Ventas CSV"));

    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo exportar: No tienes permiso para exportar.");
    expect(click).not.toHaveBeenCalled();
    expect(screen.getByText("↓ Ventas CSV")).not.toBeDisabled();
    spy.mockRestore();
  });
});

// ── Suite: "Hoy" y filtro por vendedor (pedido de la tienda 2026-11-24) ──────

describe("ReportesTab — Hoy y vendedor", () => {
  const VENDEDORES = [
    { clerk_id: "user_ana", nombre: "Ana Peña", email: "ana@x.cl" },
    { clerk_id: "user_sin", nombre: null, email: "sin@x.cl" },
  ];
  const llamadas = () => (global.fetch as jest.Mock).mock.calls.map(([u]) => String(u));
  const reportes = () => llamadas().filter((u) => u.startsWith("/api/reports?"));

  // Responde según la URL; `reporte` permite variar /api/reports por prueba.
  function rutas(reporte: (u: string) => unknown = () => ({ ok: true, json: async () => MOCK_DATA })) {
    (global.fetch as jest.Mock).mockReset().mockImplementation((url: string) => {
      if (url === "/api/workers") return Promise.resolve({ ok: true, json: async () => VENDEDORES });
      if (url.startsWith("/api/reports/export")) return Promise.resolve({ ok: true, status: 200, blob: async () => new Blob(["a"]) });
      return Promise.resolve(reporte(url));
    });
  }

  function capturarDescarga() {
    const enlace = { click: jest.fn(), href: "", download: "" };
    const orig = document.createElement.bind(document);
    const spy = jest.spyOn(document, "createElement").mockImplementation((tag: string) =>
      tag === "a" ? (enlace as unknown as HTMLAnchorElement) : orig(tag));
    (URL as unknown as Record<string, unknown>).createObjectURL = jest.fn(() => "blob:x");
    return { enlace, spy };
  }

  beforeEach(() => { mockUserMeta = { storeAdmin: true }; rutas(); });

  it("RHV-C-01: 'Días' agrupa Hoy, 7, 30 y 90 días en ese orden; Hoy pide periodo=hoy y queda a la vista en el botón", async () => {
    render(<ReportesTab />);
    await waitForData();
    const botones = screen.getAllByRole("button").map((b) => b.textContent);
    expect(botones.slice(0, 5)).toEqual(["Días: 30 días", "Hoy", "7 días", "30 días", "90 días"]);
    fireEvent.click(screen.getByText("Hoy"));
    await waitFor(() => expect(reportes().at(-1)).toBe("/api/reports?periodo=hoy"));
    expect(screen.getByRole("button", { name: "Días: Hoy" })).toBeInTheDocument();
  });

  it("RHV-C-02: con Hoy la predicción dice 'No aplica' (no 'Mínimo 10 ventas')", async () => {
    rutas(() => ({ ok: true, json: async () => ({ ...MOCK_DATA, periodo: "hoy", prediccion7dias: null }) }));
    render(<ReportesTab />);
    await waitForData();
    expect(screen.getByText("No aplica")).toBeInTheDocument();
    expect(screen.getByText("Elige 7 días o más")).toBeInTheDocument();
    expect(screen.queryByText("Mínimo 10 ventas requeridas")).not.toBeInTheDocument();
  });

  it("RHV-C-03: el selector lista a los vendedores (sin nombre, el correo) y filtra junto con los demás", async () => {
    render(<ReportesTab />);
    await screen.findByRole("option", { name: "Ana Peña" });
    const opciones = [...screen.getByLabelText<HTMLSelectElement>("Vendedor").options].map((o) => o.text);
    expect(opciones).toEqual(["Todos los vendedores", "Ana Peña", "sin@x.cl"]);

    fireEvent.change(screen.getByLabelText("Canal"), { target: { value: "pos" } });
    fireEvent.change(screen.getByLabelText("Vendedor"), { target: { value: "user_ana" } });
    await waitFor(() => expect(reportes().at(-1)).toBe("/api/reports?periodo=30&canal=pos&vendedor=user_ana"));
    await waitForData();
    fireEvent.change(screen.getByLabelText("Vendedor"), { target: { value: "" } });
    await waitFor(() => expect(reportes().at(-1)).toBe("/api/reports?periodo=30&canal=pos"));
  });

  it("RHV-C-04: el CSV de ventas lleva período, canal y vendedor, y el nombre del archivo los indica", async () => {
    render(<ReportesTab />);
    await screen.findByRole("option", { name: "Ana Peña" });
    fireEvent.click(screen.getByText("Hoy"));
    fireEvent.change(screen.getByLabelText("Canal"), { target: { value: "pos" } });
    fireEvent.change(screen.getByLabelText("Vendedor"), { target: { value: "user_ana" } });
    await waitForData();
    const { enlace, spy } = capturarDescarga();
    fireEvent.click(screen.getByText("↓ Ventas CSV"));
    await waitFor(() => expect(enlace.click).toHaveBeenCalled());
    expect(llamadas().at(-1)).toBe("/api/reports/export?tipo=ventas&periodo=hoy&canal=pos&vendedor=user_ana");
    expect(enlace.download).toMatch(/^ventas-hoy-pos-ana-pena-\d{4}-\d{2}-\d{2}\.csv$/);
    spy.mockRestore();
  });

  it("RHV-C-05: el CSV de inventario no lleva filtros de ventas", async () => {
    render(<ReportesTab />);
    await screen.findByRole("option", { name: "Ana Peña" });
    fireEvent.change(screen.getByLabelText("Vendedor"), { target: { value: "user_ana" } });
    await waitForData();
    const { enlace, spy } = capturarDescarga();
    fireEvent.click(screen.getByText("↓ Inventario CSV"));
    await waitFor(() => expect(enlace.click).toHaveBeenCalled());
    expect(llamadas().at(-1)).toBe("/api/reports/export?tipo=inventario");
    expect(enlace.download).toMatch(/^inventario-\d{4}/);
    spy.mockRestore();
  });

  // Conveniencia de UX: el control real es el servidor (RHV-I-06).
  it("RHV-C-06: el storeWorker no ve el selector ni pide la lista de vendedores", async () => {
    mockUserMeta = { storeWorker: true };
    render(<ReportesTab />);
    await waitForData();
    expect(screen.queryByLabelText("Vendedor")).not.toBeInTheDocument();
    expect(llamadas()).not.toContain("/api/workers");
    expect(screen.getByText("Hoy")).toBeInTheDocument();
  });

  it("RHV-C-07: si la lista de vendedores falla, el reporte funciona con 'Todos los vendedores'", async () => {
    (global.fetch as jest.Mock).mockReset().mockImplementation((url: string) =>
      url === "/api/workers" ? Promise.reject(new Error("red")) : Promise.resolve({ ok: true, json: async () => MOCK_DATA }));
    render(<ReportesTab />);
    await waitForData();
    expect(screen.getByLabelText<HTMLSelectElement>("Vendedor").options).toHaveLength(1);
  });

  it.each([
    ["la API responde error", () => Promise.resolve({ ok: false, status: 500, json: async () => ({ error: "Error interno" }) })],
    ["no hay red", () => Promise.reject(new Error("red"))],
  ])("RHV-C-08: si %s al filtrar, muestra el error y no deja a la vista los datos del filtro anterior", async (_n, falla) => {
    rutas((u) => (u.includes("vendedor=") ? falla() : { ok: true, json: async () => MOCK_DATA }));
    render(<ReportesTab />);
    await screen.findByRole("option", { name: "Ana Peña" });
    await waitForData();
    fireEvent.change(screen.getByLabelText("Vendedor"), { target: { value: "user_ana" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudieron cargar los reportes");
    expect(screen.queryByText("$875.136")).not.toBeInTheDocument();
    // Se recupera al volver a "Todos".
    fireEvent.change(screen.getByLabelText("Vendedor"), { target: { value: "" } });
    await waitForData();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("RHV-C-09 (REGRESIÓN): una respuesta atrasada del filtro anterior no pisa la del actual", async () => {
    let soltar30: (v: unknown) => void = () => {};
    rutas((u) => u.includes("periodo=30")
      ? new Promise((r) => { soltar30 = r; })
      : { ok: true, json: async () => ({ ...MOCK_DATA, totalPeriodo: 111 }) });
    render(<ReportesTab />);
    fireEvent.click(screen.getByText("Hoy"));
    expect(await screen.findByText("$111")).toBeInTheDocument();
    await act(async () => { soltar30({ ok: true, json: async () => ({ ...MOCK_DATA, totalPeriodo: 999 }) }); });
    expect(screen.getByText("$111")).toBeInTheDocument();
    expect(screen.queryByText("$999")).not.toBeInTheDocument();
  });
});

// ── Suite: indicador de carga al cambiar de filtro ───────────────────────────

describe("ReportesTab — indicador de carga", () => {
  let soltar: (v: unknown) => void;

  // La primera carga responde al tiro; las siguientes quedan en vuelo.
  async function cargadoYEnVuelo() {
    let n = 0;
    (global.fetch as jest.Mock).mockReset().mockImplementation((url: string) => {
      if (url === "/api/workers") return Promise.resolve({ ok: true, json: async () => [{ clerk_id: "user_ana", nombre: "Ana", email: "a@x.cl" }] });
      if (n++ === 0) return Promise.resolve({ ok: true, json: async () => MOCK_DATA });
      return new Promise((r) => { soltar = r; });
    });
    mockUserMeta = { storeAdmin: true };
    render(<ReportesTab />);
    await waitForData();
    await screen.findByRole("option", { name: "Ana" });
  }
  const contenido = () => screen.getByText("Total Ventas período").closest(".space-y-6")!;

  it.each([
    ["días", () => fireEvent.click(screen.getByText("Hoy"))],
    ["canal", () => fireEvent.change(screen.getByLabelText("Canal"), { target: { value: "pos" } })],
    ["vendedor", () => fireEvent.change(screen.getByLabelText("Vendedor"), { target: { value: "user_ana" } })],
  ])("RHV-C-10: al cambiar %s aparece el ícono girando sobre los datos atenuados y desaparece al llegar los nuevos", async (_f, cambiar) => {
    await cargadoYEnVuelo();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(contenido()).not.toHaveClass("opacity-40");

    cambiar();
    const aviso = screen.getByRole("status");
    expect(aviso).toHaveTextContent("Cargando...");
    expect(aviso.querySelector("svg.animate-spin")).toBeInTheDocument();
    expect(contenido()).toHaveClass("opacity-40");

    await act(async () => { soltar({ ok: true, json: async () => ({ ...MOCK_DATA, totalPeriodo: 111 }) }); });
    expect(screen.getByText("$111")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(contenido()).not.toHaveClass("opacity-40");
  });

  it("RHV-C-11: también desaparece si la carga falla, y no aparece al elegir el mismo período", async () => {
    await cargadoYEnVuelo();
    fireEvent.click(screen.getByText("30 días"));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("Hoy"));
    expect(screen.getByRole("status")).toBeInTheDocument();
    await act(async () => { soltar({ ok: false, json: async () => ({ error: "Error interno" }) }); });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("No se pudieron cargar los reportes");
  });
});

// RC-17…20: tooltip "X ventas" en las barras de "Top 10 productos" y
// "Métodos de pago". Respeta los filtros: lee los datos vigentes.
describe("ReportesTab — tooltip de ventas en barras (RC-17…20)", () => {
  const CON_VENTAS = {
    ...MOCK_DATA,
    topProductos: [{ nombre: "Alimento Premium", cantidad: 5, revenue: 50000, ventas: 3 }],
    metodos: { efectivo: 500000, debito: 20000 },
    metodosVentas: { efectivo: 9, debito: 1 },
  };
  const tooltip = () => screen.queryByRole("tooltip");

  function rutas(porUrl: (u: string) => object) {
    (global.fetch as jest.Mock).mockReset().mockImplementation((url: string) =>
      Promise.resolve({ ok: true, json: async () => (url.startsWith("/api/reports?") ? porUrl(url) : []) }));
  }

  it("RC-17: pasar el mouse por la barra de un producto muestra 'N ventas'; al salir se oculta", async () => {
    setup(CON_VENTAS);
    await waitForData();
    const barra = screen.getByTestId("barra-Alimento Premium");
    fireEvent.mouseEnter(barra, { clientX: 50, clientY: 50 });
    expect(tooltip()).toHaveTextContent("Alimento Premium");
    expect(tooltip()).toHaveTextContent("3 ventas");
    fireEvent.mouseLeave(barra);
    expect(tooltip()).not.toBeInTheDocument();
  });

  it("RC-18: en Métodos de pago muestra las ventas del método, en singular con 1", async () => {
    setup(CON_VENTAS);
    await waitForData();
    fireEvent.mouseEnter(screen.getByTestId("barra-efectivo"), { clientX: 50, clientY: 50 });
    expect(tooltip()).toHaveTextContent("9 ventas");
    fireEvent.mouseLeave(screen.getByTestId("barra-efectivo"));
    fireEvent.mouseEnter(screen.getByTestId("barra-debito"), { clientX: 50, clientY: 50 });
    expect(tooltip()).toHaveTextContent("1 venta");
    expect(tooltip()).not.toHaveTextContent("1 ventas");
  });

  it("RC-19: al cambiar un filtro con el mouse encima muestra el número nuevo; si la barra desaparece, el tooltip se cierra", async () => {
    rutas((u) => u.includes("canal=pos")
      ? { ...CON_VENTAS, topProductos: [{ ...CON_VENTAS.topProductos[0], ventas: 1 }] }
      : u.includes("canal=rappi")
      ? { ...CON_VENTAS, topProductos: [], metodos: {}, metodosVentas: {} }
      : CON_VENTAS);
    render(<ReportesTab />);
    await waitForData();
    fireEvent.mouseEnter(screen.getByTestId("barra-Alimento Premium"), { clientX: 50, clientY: 50 });
    expect(tooltip()).toHaveTextContent("3 ventas");

    fireEvent.change(screen.getByLabelText("Canal"), { target: { value: "pos" } });
    await waitFor(() => expect(tooltip()).toHaveTextContent("1 venta"));

    fireEvent.change(screen.getByLabelText("Canal"), { target: { value: "rappi" } });
    await waitFor(() => expect(screen.queryByTestId("barra-Alimento Premium")).not.toBeInTheDocument());
    expect(tooltip()).not.toBeInTheDocument();
  });

  it("RC-20: sin conteo en la respuesta (servidor anterior) no muestra tooltip", async () => {
    setup(MOCK_DATA);
    await waitForData();
    fireEvent.mouseEnter(screen.getByTestId("barra-Alimento Premium"), { clientX: 50, clientY: 50 });
    fireEvent.mouseEnter(screen.getByTestId("barra-efectivo"), { clientX: 50, clientY: 50 });
    expect(tooltip()).not.toBeInTheDocument();
  });
});

// RFD-C: botón "Fecha" con calendario para un día puntual (pedido 2026-12-02).
describe("ReportesTab — un día elegido en el calendario (RFD-C)", () => {
  const PRIMERA = "2026-04-01";
  const HOY = hoyNegocioISO();
  const llamadas = () => (global.fetch as jest.Mock).mock.calls.map(([u]) => String(u));
  const reportes = () => llamadas().filter((u) => u.startsWith("/api/reports?"));
  let responder: (u: string) => unknown;

  beforeEach(() => {
    mockUserMeta = { storeAdmin: true };
    responder = (u) => ({ ok: true, json: async () => ({ ...MOCK_DATA, primeraVenta: PRIMERA, ...(u.includes("fecha=") ? { periodo: 30, fecha: "x", prediccion7dias: null } : {}) }) });
    (global.fetch as jest.Mock).mockReset().mockImplementation((url: string) => {
      if (url === "/api/workers") return Promise.resolve({ ok: true, json: async () => [] });
      if (url.startsWith("/api/reports/export")) return Promise.resolve({ ok: true, status: 200, blob: async () => new Blob(["a"]) });
      return Promise.resolve(responder(url));
    });
  });

  // El campo de fecha va siempre en el DOM, invisible sobre el botón "Fecha".
  const etiquetaFecha = () => screen.getByText(/^Fecha/);
  const botonDias = () => screen.getByRole("button", { name: /^Días/ });
  async function abrirCalendario() {
    render(<ReportesTab />);
    await waitForData();
    return screen.getByLabelText("Día del reporte") as HTMLInputElement;
  }

  it("RFD-C-01: 'Fecha' va junto a 'Días' y al tocarlo abre el calendario del primer día con ventas a hoy, sin pedir nada aún", async () => {
    const showPicker = jest.fn();
    (HTMLInputElement.prototype as unknown as Record<string, unknown>).showPicker = showPicker;
    const input = await abrirCalendario();
    expect(etiquetaFecha()).toHaveTextContent(/^Fecha$/);
    expect(etiquetaFecha().previousElementSibling).toContainElement(botonDias());
    expect(etiquetaFecha()).toContainElement(input);
    expect(input).toHaveAttribute("type", "date");
    expect(input).toHaveAttribute("min", PRIMERA);
    expect(input).toHaveAttribute("max", HOY);
    fireEvent.click(input);
    expect(showPicker).toHaveBeenCalledTimes(1);
    expect(reportes()).toHaveLength(1);
    delete (HTMLInputElement.prototype as unknown as Record<string, unknown>).showPicker;
  });

  it("RFD-C-02: el día elegido se pide y se ve en el mismo botón 'Fecha'; al elegir en 'Días' vuelve a decir 'Fecha'", async () => {
    const input = await abrirCalendario();
    fireEvent.change(input, { target: { value: "2026-04-05" } });
    await waitFor(() => expect(reportes().at(-1)).toBe("/api/reports?fecha=2026-04-05"));
    expect(etiquetaFecha()).toHaveTextContent("Fecha: 05-04-2026");
    expect(etiquetaFecha()).toHaveClass("bg-green-600");
    expect(botonDias()).toHaveTextContent(/^Días$/);
    expect(botonDias()).not.toHaveClass("bg-green-600");
    await waitFor(() => expect(screen.getByText("No aplica")).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText("Canal"), { target: { value: "pos" } });
    await waitFor(() => expect(reportes().at(-1)).toBe("/api/reports?fecha=2026-04-05&canal=pos"));

    fireEvent.click(screen.getByText("7 días"));
    await waitFor(() => expect(reportes().at(-1)).toBe("/api/reports?periodo=7&canal=pos"));
    expect(etiquetaFecha()).toHaveTextContent(/^Fecha$/);
    expect(etiquetaFecha()).not.toHaveClass("bg-green-600");
    expect(botonDias()).toHaveTextContent("Días: 7 días");
    expect(botonDias()).toHaveClass("bg-green-600");
  });

  it("RFD-C-03: un día futuro, anterior a la primera venta o vacío (escrito a mano) no se pide", async () => {
    const input = await abrirCalendario();
    for (const v of [sumarDiasISO(HOY, 1), "2026-03-31", ""]) fireEvent.change(input, { target: { value: v } });
    await act(async () => {});
    expect(reportes()).toHaveLength(1);
    expect(etiquetaFecha()).toHaveTextContent(/^Fecha$/);
    expect(etiquetaFecha()).not.toHaveClass("bg-green-600");
  });

  it("RFD-C-07 (REGRESIÓN): después de elegir en 'Días', volver a elegir el mismo día en 'Fecha' lo pide de nuevo", async () => {
    const input = await abrirCalendario();
    fireEvent.change(input, { target: { value: "2026-04-05" } });
    await waitFor(() => expect(reportes().at(-1)).toBe("/api/reports?fecha=2026-04-05"));
    fireEvent.click(screen.getByText("30 días"));
    await waitFor(() => expect(reportes().at(-1)).toBe("/api/reports?periodo=30"));
    expect(input).toHaveValue("");

    fireEvent.change(input, { target: { value: "2026-04-05" } });
    await waitFor(() => expect(reportes().at(-1)).toBe("/api/reports?fecha=2026-04-05"));
    expect(etiquetaFecha()).toHaveTextContent("Fecha: 05-04-2026");
  });

  it("RFD-C-06: tocar 'Días' abre y cierra sus opciones (tablet); elegir una o salir del menú lo cierra", async () => {
    await abrirCalendario();
    expect(botonDias()).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(botonDias());
    expect(botonDias()).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(botonDias());
    expect(botonDias()).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(botonDias());
    fireEvent.click(screen.getByText("90 días"));
    expect(botonDias()).toHaveAttribute("aria-expanded", "false");
    await waitFor(() => expect(reportes().at(-1)).toBe("/api/reports?periodo=90"));

    fireEvent.click(botonDias());
    fireEvent.focusOut(screen.getByText("Hoy"), { relatedTarget: screen.getByText("7 días") });
    expect(botonDias()).toHaveAttribute("aria-expanded", "true");
    fireEvent.focusOut(screen.getByText("Hoy"), { relatedTarget: screen.getByLabelText("Canal") });
    expect(botonDias()).toHaveAttribute("aria-expanded", "false");
  });

  it("RFD-C-04: el CSV de ventas lleva el día elegido y el nombre del archivo lo indica", async () => {
    const input = await abrirCalendario();
    fireEvent.change(input, { target: { value: "2026-04-05" } });
    await waitFor(() => expect(reportes().at(-1)).toBe("/api/reports?fecha=2026-04-05"));
    const enlace = { click: jest.fn(), href: "", download: "" };
    const orig = document.createElement.bind(document);
    const spy = jest.spyOn(document, "createElement").mockImplementation((tag: string) =>
      tag === "a" ? (enlace as unknown as HTMLAnchorElement) : orig(tag));
    (URL as unknown as Record<string, unknown>).createObjectURL = jest.fn(() => "blob:x");
    fireEvent.click(screen.getByText("↓ Ventas CSV"));
    await waitFor(() => expect(enlace.click).toHaveBeenCalled());
    expect(llamadas().at(-1)).toBe("/api/reports/export?tipo=ventas&fecha=2026-04-05");
    expect(enlace.download).toMatch(/^ventas-2026-04-05-\d{4}-\d{2}-\d{2}\.csv$/);
    spy.mockRestore();
  });

  it("RFD-C-05: si la API rechaza el día, se muestra el error y no quedan los datos anteriores", async () => {
    const input = await abrirCalendario();
    responder = () => ({ ok: false, json: async () => ({ error: "Fecha inválida" }) });
    fireEvent.change(input, { target: { value: "2026-04-05" } });
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("No se pudieron cargar los reportes"));
    expect(screen.queryByText("Total Ventas período")).not.toBeInTheDocument();
  });
});

// RMP-C: botón "Métodos de Pago" (CSV con el total por método, pedido 2026-12-02).
describe("ReportesTab — CSV de métodos de pago (RMP-C)", () => {
  const llamadas = () => (global.fetch as jest.Mock).mock.calls.map(([u]) => String(u));
  let exportar: () => unknown;

  beforeEach(() => {
    mockUserMeta = { storeAdmin: true };
    exportar = () => ({ ok: true, status: 200, blob: async () => new Blob(["a"]) });
    (global.fetch as jest.Mock).mockReset().mockImplementation((url: string) => {
      if (url === "/api/workers") return Promise.resolve({ ok: true, json: async () => [{ clerk_id: "user_ana", nombre: "Ana Peña", email: "a@x.cl" }] });
      if (url.startsWith("/api/reports/export")) return Promise.resolve(exportar());
      return Promise.resolve({ ok: true, json: async () => ({ ...MOCK_DATA, primeraVenta: "2026-04-01" }) });
    });
  });

  function capturarDescarga() {
    const enlace = { click: jest.fn(), href: "", download: "" };
    const orig = document.createElement.bind(document);
    const spy = jest.spyOn(document, "createElement").mockImplementation((tag: string) =>
      tag === "a" ? (enlace as unknown as HTMLAnchorElement) : orig(tag));
    (URL as unknown as Record<string, unknown>).createObjectURL = jest.fn(() => "blob:x");
    return { enlace, spy };
  }

  it("RMP-C-01: pide tipo=metodos con período, canal y vendedor en pantalla; el archivo los indica", async () => {
    render(<ReportesTab />);
    await screen.findByRole("option", { name: "Ana Peña" });
    fireEvent.click(screen.getByText("Hoy"));
    fireEvent.change(screen.getByLabelText("Canal"), { target: { value: "pos" } });
    fireEvent.change(screen.getByLabelText("Vendedor"), { target: { value: "user_ana" } });
    await waitForData();
    const { enlace, spy } = capturarDescarga();
    fireEvent.click(screen.getByText("↓ Métodos de Pago"));
    await waitFor(() => expect(enlace.click).toHaveBeenCalled());
    expect(llamadas().at(-1)).toBe("/api/reports/export?tipo=metodos&periodo=hoy&canal=pos&vendedor=user_ana");
    expect(enlace.download).toMatch(/^metodos-pago-hoy-pos-ana-pena-\d{4}-\d{2}-\d{2}\.csv$/);
    spy.mockRestore();
  });

  it("RMP-C-02: con un día elegido en el calendario pide esa fecha", async () => {
    render(<ReportesTab />);
    await waitForData();
    fireEvent.change(screen.getByLabelText("Día del reporte"), { target: { value: "2026-04-05" } });
    await waitFor(() => expect(llamadas()).toContain("/api/reports?fecha=2026-04-05"));
    const { enlace, spy } = capturarDescarga();
    fireEvent.click(screen.getByText("↓ Métodos de Pago"));
    await waitFor(() => expect(enlace.click).toHaveBeenCalled());
    expect(llamadas().at(-1)).toBe("/api/reports/export?tipo=metodos&fecha=2026-04-05");
    expect(enlace.download).toMatch(/^metodos-pago-2026-04-05-\d{4}/);
    spy.mockRestore();
  });

  it("RMP-C-03: si la API falla muestra el error, no descarga y el botón vuelve a quedar disponible", async () => {
    exportar = () => ({ ok: false, status: 500, json: async () => ({ error: "Error interno" }) });
    render(<ReportesTab />);
    await waitForData();
    const { enlace, spy } = capturarDescarga();
    fireEvent.click(screen.getByText("↓ Métodos de Pago"));
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo exportar: Error interno");
    expect(enlace.click).not.toHaveBeenCalled();
    expect(screen.getByText("↓ Métodos de Pago")).not.toBeDisabled();
    spy.mockRestore();
  });
});
