/**
 * Tests RHV-I-01 a RHV-I-17 (18 a 21 en workers*.test.ts): período "Hoy" y filtro por vendedor en
 * GET /api/reports y GET /api/reports/export (pedido de la tienda 2026-11-24).
 */
import { NextRequest } from "next/server";

const STORE_ID = "123e4567-e89b-12d3-a456-426614174000";
const VENDEDOR = "user_ana";
const ADMIN = { publicMetadata: { storeAdmin: true, storeId: STORE_ID } };

const mockGetStoreId = jest.fn();
const mockFrom = jest.fn();
const mockLogAudit = jest.fn();
let mockClaims: Record<string, unknown> | null = null;

jest.mock("@/lib/auth", () => ({ getStoreId: mockGetStoreId }));
jest.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ sessionClaims: mockClaims }) }));
jest.mock("@/lib/supabase", () => ({ createServiceClient: jest.fn(() => ({ from: mockFrom })) }));
jest.mock("@/lib/audit", () => ({
  withErrorLogging: (h: unknown) => h,
  getRequestMetadata: () => ({ ipAddress: "1.1.1.1", userAgent: "jest" }),
  logAudit: (...a: unknown[]) => { mockLogAudit(...a); return Promise.resolve(); },
}));

type Venta = Record<string, unknown>;
type Chain = Record<string, jest.Mock>;
let chains: Record<string, Chain[]> = {};

// `range` corta de verdad, como la API (máximo 1.000 filas por consulta).
function tablas(datos: Record<string, Venta[]>, errorEnConsulta: Record<string, number> = {}) {
  chains = {};
  mockFrom.mockImplementation((t: string) => {
    const c: Chain = {};
    let filas = (datos[t] ?? []).slice(0, 1000);
    for (const k of ["select", "eq", "neq", "gte", "lte", "lt", "gt", "in", "not", "order", "limit"]) c[k] = jest.fn().mockReturnValue(c);
    c.range = jest.fn().mockImplementation((a: number, b: number) => {
      filas = (datos[t] ?? []).slice(a, Math.min(b + 1, a + 1000));
      return c;
    });
    (chains[t] ??= []).push(c);
    const falla = chains[t].length === errorEnConsulta[t];
    c.then = jest.fn().mockImplementation((resolve: (v: unknown) => void) =>
      resolve(falla ? { data: null, error: { message: "boom" } } : { data: filas, error: null }));
    return c;
  });
}

const venta = (i: number, extra: Venta = {}): Venta => ({
  id: `v${i}`, numero_comprobante: `N-${i}`, created_at: "2026-11-24T15:00:00", total: 1000, subtotal: 1000,
  descuento: 0, impuesto: 160, metodo_pago: "efectivo", canal: "pos", estado: "completada",
  procedencia: "presencial", worker_clerk_id: VENDEDOR, clientes: null, ...extra,
});

async function reporte(qs: string) {
  const { GET } = await import("@/app/api/reports/route");
  return GET(new NextRequest(`http://localhost/api/reports${qs}`));
}
async function exportar(qs: string) {
  const { GET } = await import("@/app/api/reports/export/route");
  return GET(new NextRequest(`http://localhost/api/reports/export${qs}`));
}
const lineas = async (r: Response) => (await r.text()).trim().split("\n").slice(1);

beforeEach(() => {
  jest.clearAllMocks();
  // 23:30 del 24 en Chile (UTC−3) = 02:30 UTC del 25: "hoy" sigue siendo el 24.
  jest.useFakeTimers({ now: new Date("2026-11-25T02:30:00.000Z"), doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
  mockGetStoreId.mockResolvedValue({ userId: "u1", storeId: STORE_ID });
  mockClaims = ADMIN;
  tablas({ ventas: [venta(1), venta(2)] });
});
afterEach(() => jest.useRealTimers());

describe("GET /api/reports — Hoy y vendedor", () => {
  it("RHV-I-01: periodo=hoy parte a las 00:00 de Chile, también de noche (cuando en UTC ya es mañana)", async () => {
    const body = await (await reporte("?periodo=hoy")).json();
    expect(chains.ventas[0].gte).toHaveBeenCalledWith("created_at", "2026-11-24T03:00:00.000Z");
    expect(body.periodo).toBe("hoy");
    expect(body.totalPeriodo).toBe(2000);
  });

  it("RHV-I-02: con Hoy no hay predicción, aunque haya 10 ventas o más (el día está a medias)", async () => {
    tablas({ ventas: Array.from({ length: 12 }, (_, i) => venta(i)) });
    const body = await (await reporte("?periodo=hoy")).json();
    expect(body.prediccion7dias).toBeNull();
    expect(body.promedioDiario).toBe(12000);
  });

  it("RHV-I-03: 7, 30 y 90 días siguen siendo los últimos N días; períodos inválidos → 400 sin consultar", async () => {
    await reporte("?periodo=7");
    const desde = new Date("2026-11-25T02:30:00.000Z");
    desde.setDate(desde.getDate() - 7);
    expect(chains.ventas[0].gte).toHaveBeenCalledWith("created_at", desde.toISOString());

    mockFrom.mockClear();
    for (const p of ["0", "-1", "366", "ayer", "1.5", "HOY"]) {
      expect((await reporte(`?periodo=${p}`)).status).toBe(400);
    }
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("RHV-I-04: vendedor filtra las ventas de la tienda de la sesión, junto con período y canal", async () => {
    expect((await reporte(`?periodo=hoy&canal=pos&vendedor=${VENDEDOR}`)).status).toBe(200);
    const eq = chains.ventas[0].eq;
    expect(eq).toHaveBeenCalledWith("store_id", STORE_ID);
    expect(eq).toHaveBeenCalledWith("worker_clerk_id", VENDEDOR);
    expect(eq).toHaveBeenCalledWith("canal", "pos");
    expect(chains.ventas[0].neq).toHaveBeenCalledWith("estado", "anulada");
  });

  it("RHV-I-05: sin vendedor (o vacío) no filtra por vendedor", async () => {
    await reporte("?periodo=30&vendedor=");
    expect(chains.ventas[0].eq.mock.calls.some(([c]) => c === "worker_clerk_id")).toBe(false);
  });

  it.each([
    ["storeWorker", { publicMetadata: { storeWorker: true, storeId: STORE_ID } }],
    ["storeAdmin de OTRA tienda", { publicMetadata: { storeAdmin: true, storeId: "otra" } }],
    ["sin metadata", {}],
  ])("RHV-I-06 (seguridad): %s con ?vendedor= → 403 sin consultar nada", async (_r, claims) => {
    mockClaims = claims;
    const res = await reporte(`?vendedor=${VENDEDOR}`);
    expect(res.status).toBe(403);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("RHV-I-07: el storeWorker sigue viendo el reporte sin vendedor; systemAdmin puede filtrar; sin sesión → 401", async () => {
    mockClaims = { publicMetadata: { storeWorker: true, storeId: STORE_ID } };
    expect((await reporte("?periodo=hoy")).status).toBe(200);
    mockClaims = { publicMetadata: { systemAdmin: true } };
    expect((await reporte(`?vendedor=${VENDEDOR}`)).status).toBe(200);
    mockGetStoreId.mockResolvedValue(null);
    expect((await reporte(`?vendedor=${VENDEDOR}`)).status).toBe(401);
  });

  it("RHV-I-08 (seguridad): store_id enviado por el cliente se ignora; vendedor de más de 255 caracteres → 400", async () => {
    await reporte(`?vendedor=${VENDEDOR}&store_id=otra&storeId=otra`);
    expect(chains.ventas[0].eq).toHaveBeenCalledWith("store_id", STORE_ID);
    expect(chains.ventas[0].eq).not.toHaveBeenCalledWith("store_id", "otra");
    expect((await reporte(`?vendedor=${"x".repeat(256)}`)).status).toBe(400);
  });
});

describe("GET /api/reports — más de 1.000 ventas", () => {
  const item = (i: number): Venta => ({ id: `i${i}`, venta_id: `v${i % 250}`, producto_id: "p1", cantidad: 1, subtotal: 1000, productos: { nombre: "Alimento" } });

  it("RHV-I-15 (REGRESIÓN): los totales suman todas las ventas, no las primeras 1.000", async () => {
    const N = 2300;
    tablas({ ventas: Array.from({ length: N }, (_, i) => venta(i)) });
    const body = await (await reporte("?periodo=90")).json();
    expect(body.totalTransacciones).toBe(N);
    expect(body.totalPeriodo).toBe(N * 1000);
    expect(body.metodos).toEqual({ efectivo: N * 1000 });
    expect(body.canales.pos.transacciones).toBe(N);
    // La última consulta a ventas es la del primer día con ventas (sin páginas).
    const paginas = chains.ventas.slice(0, -1);
    expect(paginas.map((c) => c.range.mock.calls[0])).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
    for (const c of paginas) {
      expect(c.eq).toHaveBeenCalledWith("store_id", STORE_ID);
      expect(c.neq).toHaveBeenCalledWith("estado", "anulada");
      expect(c.gte).toHaveBeenCalledTimes(1);
    }
  });

  it("RHV-I-16: las líneas se piden por lotes de 100 ventas, todas una vez, y cada lote se lee completo", async () => {
    tablas({ ventas: Array.from({ length: 250 }, (_, i) => venta(i)), venta_items: Array.from({ length: 1200 }, (_, i) => item(i)) });
    const body = await (await reporte("?periodo=30")).json();
    const pedidos = chains.venta_items.map((c) => c.in.mock.calls[0][1] as string[]);
    expect(Math.max(...pedidos.map((p) => p.length))).toBe(100);
    expect(new Set(pedidos.flat())).toEqual(new Set(Array.from({ length: 250 }, (_, i) => `v${i}`)));
    // 3 lotes × 1.200 líneas del simulador (no distingue venta): nada se corta en 1.000.
    // ventas: las 250 ventas distintas de las líneas, juntando todos los lotes (I-846).
    expect(body.topProductos).toEqual([{ nombre: "Alimento", cantidad: 3600, revenue: 3_600_000, ventas: 250 }]);
  });

  it("RHV-I-17: si falla la lectura de ventas (cualquier página) o de sus líneas → 500, no totales a medias; sin ventas no pide líneas", async () => {
    for (const falla of [{ ventas: 1 }, { ventas: 2 }, { venta_items: 1 }] as Record<string, number>[]) {
      tablas({ ventas: Array.from({ length: 1500 }, (_, i) => venta(i)) }, falla);
      const res = await reporte("?periodo=90");
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: "Error interno" });
    }
    tablas({ ventas: [] });
    const body = await (await reporte("?periodo=hoy")).json();
    expect(body).toMatchObject({ totalPeriodo: 0, totalTransacciones: 0, ticketPromedio: 0, topProductos: [] });
    expect(chains.venta_items).toBeUndefined();
  });
});

describe("GET /api/reports/export — filtros", () => {
  it("RHV-I-09: el CSV respeta período, canal y vendedor, siempre en la tienda de la sesión", async () => {
    const res = await exportar(`?tipo=ventas&periodo=hoy&canal=pos&vendedor=${VENDEDOR}&store_id=otra`);
    expect(res.status).toBe(200);
    const c = chains.ventas[0];
    expect(c.gte).toHaveBeenCalledWith("created_at", "2026-11-24T03:00:00.000Z");
    expect(c.eq).toHaveBeenCalledWith("store_id", STORE_ID);
    expect(c.eq).toHaveBeenCalledWith("canal", "pos");
    expect(c.eq).toHaveBeenCalledWith("worker_clerk_id", VENDEDOR);
    expect(c.eq).not.toHaveBeenCalledWith("store_id", "otra");
    expect(await lineas(res)).toHaveLength(2);
  });

  it("RHV-I-10: pantalla y CSV usan el mismo inicio de período", async () => {
    for (const p of ["hoy", "7", "30", "90"]) {
      tablas({ ventas: [] });
      await reporte(`?periodo=${p}`);
      await exportar(`?tipo=ventas&periodo=${p}`);
      expect(chains.ventas.at(-1)!.gte.mock.calls).toEqual(chains.ventas[0].gte.mock.calls);
    }
  });

  it("RHV-I-11: las anuladas siguen en el CSV con su Estado; sin filtros no limita fecha, canal ni vendedor", async () => {
    tablas({ ventas: [venta(1), venta(2, { estado: "anulada" })] });
    const filas = await lineas(await exportar("?tipo=ventas"));
    expect(filas[1]).toContain(",anulada,");
    const c = chains.ventas[0];
    expect(c.neq).not.toHaveBeenCalled();
    expect(c.gte).not.toHaveBeenCalled();
    expect(c.eq.mock.calls).toEqual([["store_id", STORE_ID]]);
  });

  it("RHV-I-12 (REGRESIÓN): con más de 1.000 ventas salen todas, una vez cada una y en orden, con sus pagos", async () => {
    const N = 2300;
    tablas({ ventas: Array.from({ length: N }, (_, i) => venta(i)) });
    const filas = await lineas(await exportar("?tipo=ventas&periodo=90"));
    expect(filas).toHaveLength(N);
    expect(filas.map((f) => f.split(",")[0])).toEqual(Array.from({ length: N }, (_, i) => `N-${i}`));
    expect(chains.ventas.map((c) => c.range.mock.calls[0])).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
    // Cada página conserva el filtro de tienda y de fecha.
    for (const c of chains.ventas) {
      expect(c.eq).toHaveBeenCalledWith("store_id", STORE_ID);
      expect(c.gte).toHaveBeenCalledTimes(1);
      expect(c.lte).toHaveBeenCalledWith("created_at", "2026-11-25T02:30:00.000Z");
    }
    for (const c of chains.pagos) {
      expect(c.in.mock.calls[0][1].length).toBeLessThanOrEqual(100);
      expect(c.eq).toHaveBeenCalledWith("store_id", STORE_ID);
    }
    expect(chains.pagos.flatMap((c) => c.in.mock.calls[0][1])).toHaveLength(N);
  });

  it("RHV-I-13: si falla una consulta de ventas (la primera u otra) → 500, nunca un CSV vacío o a medias", async () => {
    for (const n of [1, 2]) {
      tablas({ ventas: Array.from({ length: 1500 }, (_, i) => venta(i)) }, { ventas: n });
      const res = await exportar("?tipo=ventas&periodo=90");
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: "Error interno" });
    }
    expect(mockLogAudit).not.toHaveBeenCalled();
  });

  it("RHV-I-14 (seguridad): storeWorker → 403 y filtro inválido → 400 sin consultar; la auditoría guarda los filtros", async () => {
    mockClaims = { publicMetadata: { storeWorker: true, storeId: STORE_ID } };
    expect((await exportar("?tipo=ventas&periodo=hoy")).status).toBe(403);
    mockClaims = ADMIN;
    expect((await exportar("?tipo=ventas&periodo=ayer")).status).toBe(400);
    expect(mockFrom).not.toHaveBeenCalled();

    await exportar(`?tipo=ventas&periodo=hoy&vendedor=${VENDEDOR}`);
    expect(mockLogAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: "EXPORT", storeId: STORE_ID, userId: "u1",
      newValues: { periodo: "hoy", canal: "todos", vendedor: VENDEDOR },
    }));
  });
});

// RFD-I: un día puntual elegido en el calendario (pedido de la tienda 2026-12-02).
describe("GET /api/reports y export — un día elegido (?fecha=)", () => {
  it("RFD-I-01: fecha filtra de las 00:00 a las 00:00 del día siguiente en Chile, manda sobre periodo y no predice", async () => {
    tablas({ ventas: Array.from({ length: 12 }, (_, i) => venta(i)) });
    const body = await (await reporte("?fecha=2026-11-20&periodo=90")).json();
    const c = chains.ventas[0];
    expect(c.gte.mock.calls).toEqual([["created_at", "2026-11-20T03:00:00.000Z"]]);
    expect(c.lt).toHaveBeenCalledWith("created_at", "2026-11-21T03:00:00.000Z");
    expect(c.eq).toHaveBeenCalledWith("store_id", STORE_ID);
    expect(body).toMatchObject({ fecha: "2026-11-20", totalPeriodo: 12000, prediccion7dias: null, promedioDiario: 12000 });
  });

  it("RFD-I-02: hoy (aunque en UTC ya sea mañana) se acepta; un día futuro o mal formado → 400 sin consultar", async () => {
    expect((await reporte("?fecha=2026-11-24")).status).toBe(200);
    mockFrom.mockClear();
    for (const f of ["2026-11-25", "2027-01-01", "2026-02-30", "2026-13-01", "24-11-2026", "hoy", ""]) {
      expect((await reporte(`?fecha=${f}`)).status).toBe(400);
      expect((await exportar(`?tipo=ventas&fecha=${f}`)).status).toBe(400);
    }
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("RFD-I-03: primeraVenta es el día (en Chile) de la venta no anulada más antigua de la tienda; sin ventas → null", async () => {
    tablas({ ventas: [venta(1, { created_at: "2026-03-01T02:00:00" })] });
    const body = await (await reporte("?periodo=30&store_id=otra")).json();
    expect(body.primeraVenta).toBe("2026-02-28");
    const primera = chains.ventas.at(-1)!;
    expect(primera.eq.mock.calls).toEqual([["store_id", STORE_ID]]);
    expect(primera.neq).toHaveBeenCalledWith("estado", "anulada");
    expect(primera.order).toHaveBeenCalledWith("created_at");
    expect(primera.limit).toHaveBeenCalledWith(1);

    tablas({ ventas: [] });
    expect((await (await reporte("?periodo=30")).json()).primeraVenta).toBeNull();
  });

  it("RFD-I-04 (seguridad): con fecha el storeWorker ve el reporte pero no puede filtrar por vendedor; sin sesión → 401", async () => {
    mockClaims = { publicMetadata: { storeWorker: true, storeId: STORE_ID } };
    expect((await reporte("?fecha=2026-11-20")).status).toBe(200);
    mockFrom.mockClear();
    expect((await reporte(`?fecha=2026-11-20&vendedor=${VENDEDOR}`)).status).toBe(403);
    expect(mockFrom).not.toHaveBeenCalled();
    mockGetStoreId.mockResolvedValue(null);
    expect((await reporte("?fecha=2026-11-20")).status).toBe(401);
  });

  it("RFD-I-05: el CSV usa el mismo día que la pantalla y la auditoría guarda la fecha", async () => {
    tablas({ ventas: [] });
    await reporte("?fecha=2026-11-20");
    await exportar("?tipo=ventas&fecha=2026-11-20");
    const [pantalla, csv] = [chains.ventas[0], chains.ventas.at(-1)!];
    expect(csv.gte.mock.calls).toEqual(pantalla.gte.mock.calls);
    expect(csv.lt.mock.calls).toEqual(pantalla.lt.mock.calls);
    expect(csv.eq).toHaveBeenCalledWith("store_id", STORE_ID);
    expect(mockLogAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: "EXPORT", newValues: { periodo: "todo", fecha: "2026-11-20", canal: "todos", vendedor: "todos" },
    }));
  });
});

// RMP-I: CSV "Métodos de Pago" — totales por método con los filtros de la pantalla (pedido 2026-12-02).
describe("GET /api/reports/export?tipo=metodos", () => {
  const ventasMixtas = () => tablas({
    ventas: [
      venta(1, { metodo_pago: "efectivo", total: 1000 }),
      venta(2, { metodo_pago: "debito", total: 2000 }),
      venta(3, { metodo_pago: "mixto", total: 3000 }),
    ],
    pagos: [
      { venta_id: "v3", metodo: "efectivo", monto: 1000 },
      { venta_id: "v3", metodo: "credito", monto: 2000 },
    ],
  });

  it("RMP-I-01: suma por método (la mixta repartida en sus métodos reales), los cuatro siempre y el total", async () => {
    ventasMixtas();
    const res = await exportar("?tipo=metodos&periodo=30");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/csv");
    expect((await res.text()).trim().split("\n")).toEqual([
      "Método de pago,Monto,Ventas",
      "Efectivo,2000,2",
      "Débito,2000,1",
      "Crédito,2000,1",
      "Transferencia,0,0",
      "Total,6000,3",
    ]);
    // Solo se leen los pagos de la mixta, de la tienda de la sesión.
    expect(chains.pagos).toHaveLength(1);
    expect(chains.pagos[0].in).toHaveBeenCalledWith("venta_id", ["v3"]);
    expect(chains.pagos[0].eq).toHaveBeenCalledWith("store_id", STORE_ID);
  });

  it("RMP-I-02: sin anuladas, con período/día, canal y vendedor, igual que la pantalla", async () => {
    tablas({ ventas: [] });
    await reporte(`?fecha=2026-11-20&canal=pos&vendedor=${VENDEDOR}`);
    await exportar(`?tipo=metodos&fecha=2026-11-20&canal=pos&vendedor=${VENDEDOR}&store_id=otra`);
    const [pantalla, csv] = [chains.ventas[0], chains.ventas.at(-1)!];
    expect(csv.neq).toHaveBeenCalledWith("estado", "anulada");
    expect(csv.gte.mock.calls).toEqual(pantalla.gte.mock.calls);
    expect(csv.lt.mock.calls).toEqual(pantalla.lt.mock.calls);
    expect(csv.eq.mock.calls).toEqual([["store_id", STORE_ID], ["canal", "pos"], ["worker_clerk_id", VENDEDOR]]);

    for (const p of ["hoy", "7"]) {
      tablas({ ventas: [] });
      await reporte(`?periodo=${p}`);
      await exportar(`?tipo=metodos&periodo=${p}`);
      expect(chains.ventas.at(-1)!.gte.mock.calls).toEqual(chains.ventas[0].gte.mock.calls);
    }
  });

  it("RMP-I-03: nota de crédito o saldo a favor aparecen (después de los cuatro) solo si se usaron; sin ventas, todo en 0", async () => {
    tablas({ ventas: [venta(1, { metodo_pago: "nota_credito", total: 500 }), venta(2, { metodo_pago: "transferencia", total: 700 })] });
    const filas = (await (await exportar("?tipo=metodos&periodo=30")).text()).trim().split("\n");
    expect(filas.slice(1)).toEqual(["Efectivo,0,0", "Débito,0,0", "Crédito,0,0", "Transferencia,700,1", "Nota de crédito,500,1", "Total,1200,2"]);

    tablas({ ventas: [] });
    const vacias = (await (await exportar("?tipo=metodos&periodo=hoy")).text()).trim().split("\n");
    expect(vacias.at(-1)).toBe("Total,0,0");
    expect(chains.pagos).toBeUndefined();
  });

  it("RMP-I-04 (seguridad): storeWorker → 403 y sin sesión → 401 sin consultar; error de BD → 500 sin CSV ni auditoría; la auditoría guarda los filtros", async () => {
    mockClaims = { publicMetadata: { storeWorker: true, storeId: STORE_ID } };
    expect((await exportar("?tipo=metodos&periodo=hoy")).status).toBe(403);
    mockClaims = ADMIN;
    mockGetStoreId.mockResolvedValueOnce(null);
    expect((await exportar("?tipo=metodos&periodo=hoy")).status).toBe(401);
    expect(mockFrom).not.toHaveBeenCalled();

    tablas({ ventas: [venta(1)] }, { ventas: 1 });
    const res = await exportar("?tipo=metodos&periodo=30");
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Error interno" });
    expect(mockLogAudit).not.toHaveBeenCalled();

    ventasMixtas();
    await exportar(`?tipo=metodos&periodo=hoy&vendedor=${VENDEDOR}`);
    expect(mockLogAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: "EXPORT", storeId: STORE_ID, changeDescription: "Exportación de metodos generada",
      newValues: { periodo: "hoy", canal: "todos", vendedor: VENDEDOR },
    }));
  });
});
