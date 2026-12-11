/**
 * Tests CVD-I-01 a CVD-I-10: filtro por vendedor de los informes contables
 * (Libro Diario, Balance de Comprobación, Estado de Resultado y sus PDF/Excel).
 *
 * Un asiento es de un vendedor si viene de una de sus ventas (VENTA,
 * ANULACION_VENTA → venta) o de una devolución de esas ventas (NOTA_CREDITO →
 * nota). Compras, aportes y cierres no son de nadie: con filtro quedan fuera.
 */
import { NextRequest } from "next/server";
import { crearFakeSupabase, argsDe, type Op } from "../../helpers/fake-supabase";

jest.mock("next/server", () => ({
  ...jest.requireActual("next/server"),
  after: jest.fn((cb: () => void) => cb()),
}));
let mockClaims: Record<string, unknown> = { storeAdmin: true, storeId: "tienda-1" };
jest.mock("@clerk/nextjs/server", () => ({
  auth: async () => ({ sessionClaims: { publicMetadata: mockClaims } }),
}));
jest.mock("@/lib/auth");
jest.mock("@/lib/supabase");

import * as authModule from "@/lib/auth";
import * as supabaseModule from "@/lib/supabase";
import { GET as libroDiario } from "@/app/api/contabilidad/libro-diario/route";
import { GET as libroPdf } from "@/app/api/contabilidad/libro-diario/pdf/route";
import { GET as libroExcel } from "@/app/api/contabilidad/libro-diario/excel/route";
import { GET as balance } from "@/app/api/contabilidad/balance-prueba/route";
import { GET as balancePdf } from "@/app/api/contabilidad/balance-prueba/pdf/route";
import { GET as balanceExcel } from "@/app/api/contabilidad/balance-prueba/excel/route";
import { GET as estadoResultado } from "@/app/api/contabilidad/estado-resultado/route";
import { GET as resultadoPdf } from "@/app/api/contabilidad/estado-resultado/pdf/route";
import { GET as resultadoExcel } from "@/app/api/contabilidad/estado-resultado/excel/route";
import { netoDesdeBruto } from "@/lib/tax";

const TIENDA = "tienda-1";
type Fila = Record<string, unknown>;
type Tablas = Record<string, Fila[]>;

const valor = (fila: Fila, ruta: unknown) =>
  String(ruta).split(".").reduce<unknown>((v, k) => (v as Fila | null)?.[k], fila);
const FILTROS: Record<string, (fila: Fila, a: unknown[]) => boolean> = {
  eq: (f, [c, v]) => valor(f, c) === v,
  neq: (f, [c, v]) => valor(f, c) !== v,
  gte: (f, [c, v]) => String(valor(f, c)) >= String(v),
  lte: (f, [c, v]) => String(valor(f, c)) <= String(v),
  lt: (f, [c, v]) => String(valor(f, c)) < String(v),
  in: (f, [c, v]) => (v as unknown[]).includes(valor(f, c)),
  is: (f, [c, v]) => (valor(f, c) ?? null) === v,
};

let consultas: Array<{ tabla: string; ops: Op[] }> = [];
function usarBd(tablas: Tablas, falla: (tabla: string, ops: Op[]) => boolean = () => false) {
  const fake = crearFakeSupabase((tabla, ops) => {
    if (falla(tabla, ops)) return { data: null, error: { message: "fallo simulado" } };
    const filas = (tablas[tabla] ?? []).filter((f) => ops.every((o) => FILTROS[o.m]?.(f, o.a) ?? true));
    if (ops.some((o) => o.m === "single" || o.m === "maybeSingle")) return { data: filas[0] ?? null, error: null };
    const [desde, hasta] = (argsDe(ops, "range") as [number, number] | undefined) ?? [0, Infinity];
    return { data: filas.slice(desde, hasta + 1), error: null };
  });
  consultas = fake.consultas;
  (supabaseModule.createServiceClient as jest.Mock).mockReturnValue(fake.client);
}

/**
 * Noviembre 2026, tienda-1:
 *   Ana  — v-ana $11.900 (neto 10.000, costo 4.000) con devolución de la mitad
 *          (nc-ana: neto 5.000, costo 2.000 vuelve a stock); v-ana-anulada
 *          $11.900 (costo 4.000) anulada.
 *   Beto — v-beto $23.800 (neto 20.000, costo 8.000).
 *   Sin vendedor — v-rappi $11.900 (neto 10.000, costo 4.000).
 *   Compra $50.000, aporte $100.000 y cierre del mes: de nadie.
 * tienda-ajena: una venta con el mismo clerk_id de Ana (no debe sumarse).
 */
function tienda(nombreAna = "Ana"): Tablas {
  const t: Tablas = {
    stores: [{ id: TIENDA, name: "Tienda", rut: "1-9" }],
    clerk_users: [
      { clerk_id: "user_ana", store_id: TIENDA, nombre: nombreAna, email: "ana@x.cl" },
      { clerk_id: "user_beto", store_id: TIENDA, nombre: "Beto", email: "beto@x.cl" },
      { clerk_id: "user_ajeno", store_id: "tienda-ajena", nombre: "Ajeno", email: "ajeno@x.cl" },
    ],
    ventas: [],
    venta_items: [],
    notas_credito: [],
    nota_credito_items: [],
    journal_entries: [],
    journal_detail: [],
  };
  const asiento = (
    storeId: string, id: string, tipo: string, ref: string | null, fecha: string,
    lineas: Array<[string, number, number]>, descripcion = tipo
  ) => {
    const total = lineas.reduce((s, l) => s + l[1], 0);
    const cab = { store_id: storeId, fecha, tipo_movimiento: tipo, referencia_id: ref };
    t.journal_entries.push({
      id, ...cab, numero_asiento: t.journal_entries.length + 1, canal: "pos", referencia_numero: id,
      descripcion, total_debito: total, total_credito: total, esta_balanceado: true,
    });
    lineas.forEach(([cuenta_codigo, debito, credito], k) => t.journal_detail.push({
      id: `${id}-${k}`, journal_entry_id: id, numero_linea: k + 1, cuenta_codigo, cuenta_nombre: cuenta_codigo,
      cuenta_tipo: null, debito, credito, descripcion_linea: null, created_at: `${fecha}T12:00:00`, journal_entries: cab,
    }));
  };
  const venta = (storeId: string, id: string, worker: string | null, neto: number, costo: number, estado = "completada") => {
    const total = Math.round(neto * 1.19);
    t.ventas.push({ id, store_id: storeId, worker_clerk_id: worker, estado, created_at: "2026-11-10T15:00:00", total });
    t.venta_items.push({ id: `${id}-i`, venta_id: id, cantidad: 1, es_granel: false, productos: { costo } });
    asiento(storeId, `${id}-ing`, "VENTA", id, "2026-11-10", [["110101", total, 0], ["410101", 0, neto], ["210501", 0, total - neto]]);
    asiento(storeId, `${id}-cogs`, "VENTA", id, "2026-11-10", [["510101", costo, 0], ["111001", 0, costo]], "COGS venta");
    if (estado === "anulada") {
      asiento(storeId, `${id}-anul`, "ANULACION_VENTA", id, "2026-11-11", [["410101", neto, 0], ["210501", total - neto, 0], ["110101", 0, total]]);
      asiento(storeId, `${id}-anul-cogs`, "ANULACION_VENTA", id, "2026-11-11", [["111001", costo, 0], ["510101", 0, costo]]);
    }
  };

  venta(TIENDA, "v-ana", "user_ana", 10000, 4000);
  venta(TIENDA, "v-ana-anulada", "user_ana", 10000, 4000, "anulada");
  venta(TIENDA, "v-beto", "user_beto", 20000, 8000);
  venta(TIENDA, "v-rappi", null, 10000, 4000);
  venta("tienda-ajena", "v-ajena", "user_ana", 90000, 30000);

  t.notas_credito.push({
    id: "nc-ana", store_id: TIENDA, venta_id: "v-ana", created_at: "2026-11-12T15:00:00",
    ventas: { estado: "completada", worker_clerk_id: "user_ana" },
  });
  t.nota_credito_items.push({
    id: "nci", nota_credito_id: "nc-ana", cantidad_devuelta: 0.5, restituir_stock: true,
    productos: { costo: 4000 }, venta_items: { es_granel: false },
  });
  asiento(TIENDA, "nc-ana-ing", "NOTA_CREDITO", "nc-ana", "2026-11-12", [["410102", 5000, 0], ["210501", 950, 0], ["110101", 0, 5950]]);
  asiento(TIENDA, "nc-ana-cogs", "NOTA_CREDITO", "nc-ana", "2026-11-12", [["111001", 2000, 0], ["510101", 0, 2000]]);

  asiento(TIENDA, "compra", "COMPRA", "oc-1", "2026-11-05", [["111001", 50000, 0], ["210101", 0, 50000]]);
  asiento(TIENDA, "aporte", "APORTE_CAPITAL", null, "2026-11-01", [["110101", 100000, 0], ["310101", 0, 100000]]);
  asiento(TIENDA, "cierre", "CIERRE_MES", null, "2026-11-30", [["510101", 0, 0], ["111001", 0, 0]]);
  return t;
}

const get = (ruta: string) => new NextRequest(`http://localhost/api/contabilidad/${ruta}`);
const json = async (res: Response) => ({ status: res.status, body: await res.json() });
const ids = (body: { asientos: Fila[] }) => body.asientos.map((a) => a.id).sort();
const cuenta = (body: { cuentas: Fila[] }, codigo: string) => body.cuentas.find((c) => c.codigo === codigo);

async function celdasExcel(res: Response) {
  const XLSX = await import("xlsx");
  const libro = XLSX.read(Buffer.from(await res.arrayBuffer()));
  return XLSX.utils.sheet_to_json<unknown[]>(libro.Sheets[libro.SheetNames[0]], { header: 1 }).flat();
}

describe("informes contables filtrados por vendedor", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "error").mockImplementation(() => {});
    mockClaims = { storeAdmin: true, storeId: TIENDA };
    (authModule.getStoreId as jest.Mock).mockResolvedValue({ storeId: TIENDA, userId: "u1" });
    usarBd(tienda());
  });
  afterEach(() => jest.restoreAllMocks());

  it("CVD-I-01: el Libro Diario trae solo las ventas, anulaciones y devoluciones del vendedor; el cierre sigue marcado", async () => {
    const { status, body } = await json(await libroDiario(get("libro-diario?mes=11&año=2026&vendedor=user_ana")));

    expect(status).toBe(200);
    expect(ids(body)).toEqual([
      "nc-ana-cogs", "nc-ana-ing",
      "v-ana-anulada-anul", "v-ana-anulada-anul-cogs", "v-ana-anulada-cogs", "v-ana-anulada-ing",
      "v-ana-cogs", "v-ana-ing",
    ]);
    expect(body.resumen.total_asientos).toBe(8);
    expect(body.resumen.balanceado).toBe(true);
    // El asiento de cierre no es de Ana, pero el período sí está cerrado.
    expect(body.periodo_cerrado).toBe(true);
  });

  it("CVD-I-02: sin filtro el Libro Diario no cambia (todos los asientos de la tienda)", async () => {
    const { body } = await json(await libroDiario(get("libro-diario?mes=11&año=2026")));

    expect(body.resumen.total_asientos).toBe(15);
    expect(body.asientos.some((a: Fila) => a.id === "v-ajena-ing")).toBe(false);
    expect(body.periodo_cerrado).toBe(true);
  });

  it("CVD-I-03: el Estado de Resultado recalcula ingresos, devoluciones y costo solo del vendedor", async () => {
    const ana = (await json(await estadoResultado(get("estado-resultado?mes=11&año=2026&vendedor=user_ana")))).body;
    // Venta anulada: ingreso y reverso se netean; su costo no cuenta.
    expect(ana.ingresos.venta_productos).toBe(10000);
    expect(ana.ingresos.devoluciones).toBe(-5000);
    expect(ana.gastos.costo_venta).toBe(netoDesdeBruto(4000) - netoDesdeBruto(2000));
    expect(ana.utilidad_neta).toBe(10000 - 5000 - (netoDesdeBruto(4000) - netoDesdeBruto(2000)));

    const beto = (await json(await estadoResultado(get("estado-resultado?mes=11&año=2026&vendedor=user_beto")))).body;
    expect(beto.ingresos.venta_productos).toBe(20000);
    expect(beto.ingresos.devoluciones).toBe(0);
    expect(beto.gastos.costo_venta).toBe(netoDesdeBruto(8000));
  });

  it("CVD-I-04: 'Sin vendedor' trae solo las ventas sin vendedor asignado", async () => {
    const libro = (await json(await libroDiario(get("libro-diario?mes=11&año=2026&vendedor=sin-vendedor")))).body;
    expect(ids(libro)).toEqual(["v-rappi-cogs", "v-rappi-ing"]);

    const er = (await json(await estadoResultado(get("estado-resultado?mes=11&año=2026&vendedor=sin-vendedor")))).body;
    expect(er.ingresos.venta_productos).toBe(10000);
    expect(er.gastos.costo_venta).toBe(netoDesdeBruto(4000));
  });

  it("CVD-I-05: Ana + Beto + Sin vendedor suman lo mismo que Todos en ingresos, devoluciones y costo", async () => {
    const leer = async (q: string) => (await json(await estadoResultado(get(`estado-resultado?mes=11&año=2026${q}`)))).body;
    const partes = await Promise.all(["&vendedor=user_ana", "&vendedor=user_beto", "&vendedor=sin-vendedor"].map(leer));
    const todos = await leer("");

    const suma = (f: (b: Fila & { ingresos: Fila; gastos: Fila }) => unknown) => partes.reduce((s, p) => s + Number(f(p)), 0);
    expect(suma((b) => b.ingresos.venta_productos)).toBe(todos.ingresos.venta_productos);
    expect(suma((b) => b.ingresos.devoluciones)).toBe(todos.ingresos.devoluciones);
    expect(suma((b) => b.gastos.costo_venta)).toBe(todos.gastos.costo_venta);
  });

  it("CVD-I-06: el Balance acumula solo los movimientos del vendedor (sin compras ni aportes) y cuadra", async () => {
    const { body } = await json(await balance(get("balance-prueba?fecha=2026-11-30&vendedor=user_beto")));

    expect(body.balanceado).toBe(true);
    expect(cuenta(body, "410101")?.creditos).toBe(20000);
    expect(cuenta(body, "110101")?.debitos).toBe(23800); // sin el aporte de $100.000
    expect(cuenta(body, "210101")).toBeUndefined(); // compra
    expect(cuenta(body, "310101")).toBeUndefined(); // aporte
  });

  it("CVD-I-07: PDF y Excel salen filtrados y con el nombre del vendedor (escapado en el HTML)", async () => {
    usarBd(tienda("Ana <b>Pérez</b>"));
    const q = "&vendedor=user_ana";

    const pdfLibro = await (await libroPdf(get(`libro-diario/pdf?mes=11&año=2026${q}`))).text();
    expect(pdfLibro).toContain("Vendedor: Ana &lt;b&gt;Pérez&lt;/b&gt;");
    expect(pdfLibro).not.toContain("<b>Pérez</b>");
    expect(pdfLibro).toContain("v-ana-ing");
    expect(pdfLibro).not.toContain("v-beto-ing");

    const pdfBalance = await (await balancePdf(get(`balance-prueba/pdf?fecha=2026-11-30${q}`))).text();
    expect(pdfBalance).toContain("Vendedor: Ana &lt;b&gt;");
    expect(pdfBalance).not.toContain("100.000"); // aporte fuera

    const pdfResultado = await (await resultadoPdf(get(`estado-resultado/pdf?mes=11&año=2026${q}`))).text();
    expect(pdfResultado).toContain("Vendedor: Ana &lt;b&gt;");

    const xlsLibro = await celdasExcel(await libroExcel(get(`libro-diario/excel?mes=11&año=2026${q}`)));
    expect(xlsLibro.some((c) => String(c).includes("Vendedor: Ana <b>Pérez</b>"))).toBe(true);
    expect(xlsLibro).toContain("v-ana-ing");
    expect(xlsLibro).not.toContain("v-beto-ing");

    const xlsBalance = await celdasExcel(await balanceExcel(get(`balance-prueba/excel?mes=11&año=2026&fecha=2026-11-30${q}`)));
    expect(xlsBalance.some((c) => String(c).includes("Vendedor: Ana"))).toBe(true);
    expect(xlsBalance).toContain(10000); // ventas de Ana
    expect(xlsBalance).not.toContain(100000);

    const resExcel = await resultadoExcel(get(`estado-resultado/excel?mes=11&año=2026${q}`));
    // El nombre no va en el archivo: no se puede inyectar en la cabecera.
    expect(resExcel.headers.get("Content-Disposition")).not.toContain("Ana");
    const xlsResultado = await celdasExcel(resExcel);
    expect(xlsResultado.some((c) => String(c).includes("Vendedor: Ana"))).toBe(true);
    expect(xlsResultado).toContain(10000);
  });

  it("CVD-I-08: vendedor de otra tienda → 404 en los nueve informes, sin leer sus ventas", async () => {
    const q = "&vendedor=user_ajeno";
    const respuestas = await Promise.all([
      libroDiario(get(`libro-diario?mes=11&año=2026${q}`)),
      libroPdf(get(`libro-diario/pdf?mes=11&año=2026${q}`)),
      libroExcel(get(`libro-diario/excel?mes=11&año=2026${q}`)),
      balance(get(`balance-prueba?fecha=2026-11-30${q}`)),
      balancePdf(get(`balance-prueba/pdf?fecha=2026-11-30${q}`)),
      balanceExcel(get(`balance-prueba/excel?fecha=2026-11-30${q}`)),
      estadoResultado(get(`estado-resultado?mes=11&año=2026${q}`)),
      resultadoPdf(get(`estado-resultado/pdf?mes=11&año=2026${q}`)),
      resultadoExcel(get(`estado-resultado/excel?mes=11&año=2026${q}`)),
    ]);

    expect(respuestas.map((r) => r.status)).toEqual(Array(9).fill(404));
    expect(await respuestas[0].json()).toEqual({ error: "Vendedor no encontrado" });
    expect(consultas.some((c) => ["ventas", "journal_entries", "journal_detail"].includes(c.tabla))).toBe(false);
    // La búsqueda del vendedor va acotada a la tienda de la sesión.
    const busqueda = consultas.find((c) => c.tabla === "clerk_users")!;
    expect(busqueda.ops).toContainEqual({ m: "eq", a: ["store_id", TIENDA] });
  });

  it("CVD-I-09: parámetro con forma inválida → 400 sin consultar; 401 sin sesión; 403 para quien no es admin", async () => {
    const malo = await libroDiario(get("libro-diario?mes=11&año=2026&vendedor=x'%20or%201=1"));
    expect(malo.status).toBe(400);
    expect(consultas).toHaveLength(0);

    (authModule.getStoreId as jest.Mock).mockResolvedValue(null);
    expect((await estadoResultado(get("estado-resultado?mes=11&año=2026&vendedor=user_ana"))).status).toBe(401);

    (authModule.getStoreId as jest.Mock).mockResolvedValue({ storeId: TIENDA, userId: "w1" });
    mockClaims = { storeWorker: true, storeId: TIENDA };
    expect((await balance(get("balance-prueba?fecha=2026-11-30&vendedor=user_ana"))).status).toBe(403);
    expect(consultas).toHaveLength(0);
  });

  it("CVD-I-10: si no se pueden leer las ventas del vendedor responde 500, no el informe sin filtrar", async () => {
    usarBd(tienda(), (tabla) => tabla === "notas_credito");

    const res = await libroDiario(get("libro-diario?mes=11&año=2026&vendedor=user_ana"));

    expect(res.status).toBe(500);
  });
});
