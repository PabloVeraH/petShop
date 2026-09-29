/**
 * Tests BIZ-22 a BIZ-25: UI multi-sucursal (docs/sucursales/plan_sucursales.md, Fase 4).
 * Mostrar u ocultar según rol es UX: el control real es el servidor
 * (BIZ-03..09, BIZ-12..21).
 * @jest-environment jsdom
 */
import "@testing-library/jest-dom";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const mockReload = jest.fn().mockResolvedValue(undefined);
const mockGetToken = jest.fn().mockResolvedValue("tok");
const recargar = jest.fn();
jest.mock("@/lib/navegador", () => ({ recargarPagina: () => recargar() }));
jest.mock("@clerk/nextjs", () => ({
  useAuth: () => ({ getToken: mockGetToken }),
  useUser: () => ({ user: { reload: mockReload } }),
}));

import { SelectorSucursal } from "@/components/sucursales/SelectorSucursal";
import { ComparacionSucursales } from "@/components/sucursales/ComparacionSucursales";
import { NegociosCard } from "@/components/admin/NegociosCard";
import SucursalesPage from "@/app/(app)/sucursales/page";

type Resp = { status?: number; body: unknown };
const fetchMock = jest.fn();
global.fetch = fetchMock as unknown as typeof fetch;

function responder(rutas: Record<string, Resp | ((init?: RequestInit) => Resp)>) {
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    const clave = Object.keys(rutas)
      .sort((a, b) => b.length - a.length)
      .find((k) => url.startsWith(k));
    let r = clave ? rutas[clave] : { body: {} };
    if (typeof r === "function") r = r(init);
    const status = r.status ?? 200;
    return { ok: status < 400, status, headers: new Headers(), json: async () => r.body };
  });
}
function renderCon(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const clear = jest.spyOn(qc, "clear");
  render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
  return { clear };
}
const llamadas = (metodo: string) =>
  fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === metodo);

const CTX_BIZ = {
  habilitado: true,
  rol: "businessAdmin",
  negocio: { id: "n1", nombre: "Neg A" },
  sucursalActiva: { id: "s1", nombre: "Centro", businessId: "n1" },
  sucursales: [
    { id: "s1", nombre: "Centro", businessId: "n1", negocio: "Neg A" },
    { id: "s2", nombre: "Norte", businessId: "n1", negocio: "Neg A" },
  ],
};

beforeEach(() => jest.clearAllMocks());

describe("SelectorSucursal (BIZ-22)", () => {
  it("BIZ-22: no se muestra con el flag apagado ni a roles de tienda", async () => {
    for (const ctx of [{ habilitado: false }, { ...CTX_BIZ, rol: "tienda", sucursales: [] }]) {
      responder({ "/api/sucursales/contexto": { body: ctx } });
      const { container } = render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <SelectorSucursal />
        </QueryClientProvider>
      );
      await waitFor(() => expect(fetchMock).toHaveBeenCalled());
      expect(container.querySelector("select")).toBeNull();
      fetchMock.mockClear();
    }
  });

  it("BIZ-22: businessAdmin elige otra sucursal → POST, refresca usuario y token, vacía la caché y recarga", async () => {
    responder({ "/api/sucursales/contexto": { body: CTX_BIZ }, "/api/sucursales/activa": { body: { storeId: "s2" } } });
    const { clear } = renderCon(<SelectorSucursal />);
    const select = await screen.findByLabelText("Sucursal");
    expect(select).toHaveValue("s1");
    fireEvent.change(select, { target: { value: "s2" } });
    await waitFor(() => expect(recargar).toHaveBeenCalled());
    const [url, init] = llamadas("POST")[0];
    expect(url).toBe("/api/sucursales/activa");
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ storeId: "s2" });
    expect(mockReload).toHaveBeenCalled();
    expect(mockGetToken).toHaveBeenCalledWith({ skipCache: true });
    expect(clear).toHaveBeenCalled();
  });

  it("BIZ-22: error de la API se muestra y no recarga", async () => {
    responder({
      "/api/sucursales/contexto": { body: CTX_BIZ },
      "/api/sucursales/activa": { status: 404, body: { error: "Sucursal no encontrada" } },
    });
    renderCon(<SelectorSucursal />);
    fireEvent.change(await screen.findByLabelText("Sucursal"), { target: { value: "s2" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Sucursal no encontrada");
    expect(recargar).not.toHaveBeenCalled();
  });

  it("BIZ-22: systemAdmin ve las sucursales agrupadas por negocio; sin activa pide elegir", async () => {
    responder({
      "/api/sucursales/contexto": {
        body: {
          habilitado: true,
          rol: "systemAdmin",
          sucursalActiva: null,
          sucursales: [
            { id: "s1", nombre: "Centro", businessId: "n1", negocio: "Neg A" },
            { id: "s9", nombre: "Otra", businessId: "n2", negocio: "Neg B" },
          ],
        },
      },
    });
    renderCon(<SelectorSucursal />);
    const select = await screen.findByLabelText("Sucursal");
    expect(select).toHaveValue("");
    expect(within(select).getByText("Elige una sucursal")).toBeInTheDocument();
    expect(select.querySelectorAll("optgroup")).toHaveLength(2);
  });
});

describe("ComparacionSucursales (BIZ-23)", () => {
  const RESUMEN = {
    negocio: { id: "n1", nombre: "Neg A" },
    dias: 30,
    sucursales: [
      { id: "s1", nombre: "Centro", ventas: 2, total: 30000, ticketPromedio: 15000 },
      { id: "s2", nombre: "Norte", ventas: 1, total: 10000, ticketPromedio: 10000 },
    ],
    totales: { ventas: 3, total: 40000, ticketPromedio: 13333 },
  };

  it("BIZ-23: muestra cada sucursal, su % y el total del negocio; cambiar el período vuelve a pedir", async () => {
    responder({ "/api/sucursales/resumen": { body: RESUMEN } });
    renderCon(<ComparacionSucursales />);
    expect(await screen.findByText("Sucursales — Neg A")).toBeInTheDocument();
    const fila = screen.getByText("Centro").closest("tr")!;
    expect(fila).toHaveTextContent("$30.000");
    expect(fila).toHaveTextContent("75 %");
    expect(screen.getByText("Total del negocio").closest("tr")).toHaveTextContent("$40.000");
    expect(fetchMock).toHaveBeenCalledWith("/api/sucursales/resumen?dias=30", undefined);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "7" } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/sucursales/resumen?dias=7", undefined));
  });

  it("BIZ-23: error de la API visible; negocio sin sucursales avisa", async () => {
    responder({ "/api/sucursales/resumen": { status: 403, body: { error: "Forbidden" } } });
    renderCon(<ComparacionSucursales />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Forbidden");

    fetchMock.mockReset();
    responder({ "/api/sucursales/resumen": { body: { ...RESUMEN, sucursales: [], totales: { ventas: 0, total: 0, ticketPromedio: 0 } } } });
    renderCon(<ComparacionSucursales />);
    expect(await screen.findByText("El negocio no tiene sucursales.")).toBeInTheDocument();
  });
});

describe("NegociosCard (BIZ-24)", () => {
  const NEGOCIOS = [
    {
      id: "n1",
      name: "Neg A",
      license_start_date: null,
      license_end_date: "2027-01-01",
      license_warning_days: 7,
      sucursales: [{ id: "s1", nombre: "Centro" }],
      admins: [{ clerkId: "user_b", email: "b@x.cl", nombre: "Ana" }],
    },
  ];
  const cuerpo = (metodo: string, i = 0) => JSON.parse((llamadas(metodo)[i][1] as RequestInit).body as string);

  it("BIZ-24: lista y cada acción llama a su endpoint con el body correcto", async () => {
    responder({ "/api/admin/negocios": { body: NEGOCIOS } });
    responder({
      "/api/admin/negocios": (init) => ({ status: init?.method === "POST" ? 201 : 200, body: init?.method ? {} : NEGOCIOS }),
    });
    renderCon(<NegociosCard />);
    const tarjeta = await screen.findByRole("region", { name: "Negocio Neg A" });
    expect(within(tarjeta).getByText("Centro")).toBeInTheDocument();
    expect(within(tarjeta).getByText("Ana (b@x.cl)")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Nombre del negocio"), { target: { value: "Neg B" } });
    fireEvent.change(screen.getByLabelText("Primera sucursal"), { target: { value: "Sur" } });
    fireEvent.click(screen.getByRole("button", { name: "Crear negocio" }));
    await waitFor(() => expect(llamadas("POST")).toHaveLength(1));
    expect(llamadas("POST")[0][0]).toBe("/api/admin/negocios");
    expect(cuerpo("POST")).toEqual({ nombre: "Neg B", sucursal: "Sur" });

    fireEvent.change(within(tarjeta).getByLabelText("Nueva sucursal de Neg A"), { target: { value: "Norte" } });
    fireEvent.click(within(tarjeta).getByRole("button", { name: "Agregar sucursal" }));
    await waitFor(() => expect(llamadas("POST")).toHaveLength(2));
    expect(llamadas("POST")[1][0]).toBe("/api/admin/negocios/n1/sucursales");
    expect(cuerpo("POST", 1)).toEqual({ nombre: "Norte" });

    fireEvent.change(within(tarjeta).getByLabelText("Email del nuevo administrador de Neg A"), { target: { value: "c@x.cl" } });
    fireEvent.click(within(tarjeta).getByRole("button", { name: "Asignar administrador" }));
    await waitFor(() => expect(llamadas("POST")).toHaveLength(3));
    expect(llamadas("POST")[2][0]).toBe("/api/admin/negocios/n1/admins");
    expect(cuerpo("POST", 2)).toEqual({ email: "c@x.cl" });

    fireEvent.click(within(tarjeta).getByRole("button", { name: "Quitar" }));
    await waitFor(() => expect(llamadas("DELETE")).toHaveLength(1));
    expect(llamadas("DELETE")[0][0]).toBe("/api/admin/negocios/n1/admins/user_b");

    fireEvent.change(within(tarjeta).getByLabelText("Fin de licencia de Neg A"), { target: { value: "2028-06-30" } });
    fireEvent.click(within(tarjeta).getByRole("button", { name: "Guardar licencia" }));
    await waitFor(() => expect(llamadas("PATCH")).toHaveLength(1));
    expect(llamadas("PATCH")[0][0]).toBe("/api/admin/negocios/n1");
    expect(cuerpo("PATCH")).toEqual({ license_end_date: "2028-06-30", license_warning_days: 7 });
  });

  it("BIZ-24: un error de la API se muestra; carga fallida también", async () => {
    responder({
      "/api/admin/negocios/n1/admins": { status: 409, body: { error: "Un systemAdmin no puede ser businessAdmin" } },
      "/api/admin/negocios": { body: NEGOCIOS },
    });
    renderCon(<NegociosCard />);
    const tarjeta = await screen.findByRole("region", { name: "Negocio Neg A" });
    fireEvent.change(within(tarjeta).getByLabelText("Email del nuevo administrador de Neg A"), { target: { value: "s@x.cl" } });
    fireEvent.click(within(tarjeta).getByRole("button", { name: "Asignar administrador" }));
    expect(await within(tarjeta).findByRole("alert")).toHaveTextContent("Un systemAdmin no puede ser businessAdmin");

    fetchMock.mockReset();
    responder({ "/api/admin/negocios": { status: 404, body: { error: "No disponible" } } });
    renderCon(<NegociosCard />);
    expect(await screen.findByText(/Error al cargar los negocios/)).toBeInTheDocument();
  });
});

describe("/sucursales (BIZ-25)", () => {
  it("BIZ-25: la página solo muestra la comparación a businessAdmin/systemAdmin con el flag", async () => {
    responder({ "/api/sucursales/contexto": { body: { habilitado: true, rol: "tienda" } } });
    renderCon(<SucursalesPage />);
    expect(await screen.findByText("Esta sección no está disponible.")).toBeInTheDocument();

    fetchMock.mockReset();
    responder({
      "/api/sucursales/contexto": { body: CTX_BIZ },
      "/api/sucursales/resumen": { body: { negocio: { id: "n1", nombre: "Neg A" }, dias: 30, sucursales: [], totales: { ventas: 0, total: 0, ticketPromedio: 0 } } },
    });
    renderCon(<SucursalesPage />);
    expect(await screen.findByText("Sucursales — Neg A")).toBeInTheDocument();
  });
});
