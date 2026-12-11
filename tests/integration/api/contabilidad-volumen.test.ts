/**
 * Tests I-850 a I-858: informes contables de una tienda con muchos asientos.
 * Tests I-859 a I-861: costo de las ventas y devoluciones a granel.
 *
 * Regresión real: un mes con más de ~300 ventas mostraba el Estado de Resultado
 * con gastos pero ingresos en $0. El Supabase de estos tests aplica los dos
 * límites de la API real que lo causaban:
 *   - corta cada respuesta a 1.000 filas, sin avisar;
 *   - rechaza (400) un .in() con demasiados ids: viajan en la URL. Medido
 *     contra la API: 500 uuid pasan, 700 no.
 */
import { NextRequest } from "next/server";
import { crearFakeSupabase, argsDe, type Op } from "../../helpers/fake-supabase";

jest.mock("next/server", () => ({
  ...jest.requireActual("next/server"),
  // after() lanza fuera de un request real; withErrorLogging lo usa en los 500.
  after: jest.fn((cb: () => void) => cb()),
}));
jest.mock("@clerk/nextjs/server", () => ({
  auth: async () => ({ sessionClaims: { publicMetadata: { storeAdmin: true, storeId: "tienda-1" } } }),
}));
jest.mock("@/lib/auth");
jest.mock("@/lib/supabase");
jest.mock("@/lib/contabilidad/generador-asientos", () => ({
  ...jest.requireActual("@/lib/contabilidad/generador-asientos"),
  crearAsiento: jest.fn().mockResolvedValue("asiento-nuevo"),
}));

import * as authModule from "@/lib/auth";
import * as supabaseModule from "@/lib/supabase";
import { crearAsiento } from "@/lib/contabilidad/generador-asientos";
import { GET as estadoResultado } from "@/app/api/contabilidad/estado-resultado/route";
import { GET as libroDiario } from "@/app/api/contabilidad/libro-diario/route";
import { GET as balance } from "@/app/api/contabilidad/balance-prueba/route";
import { GET as balancePdf } from "@/app/api/contabilidad/balance-prueba/pdf/route";
import { GET as balanceExcel } from "@/app/api/contabilidad/balance-prueba/excel/route";
import { GET as previewCierre } from "@/app/api/contabilidad/cierre-mes/preview/route";
import { POST as cerrarMes } from "@/app/api/contabilidad/cierre-mes/route";
import { POST as backfill } from "@/app/api/contabilidad/backfill/route";
import { netoDesdeBruto } from "@/lib/tax";

const TIENDA = "tienda-1";
const MAX_FILAS = 1000;
const MAX_IDS = 500;

type Fila = Record<string, unknown>;
type Tablas = Record<string, Fila[]>;

const valor = (fila: Fila, ruta: unknown) =>
  String(ruta).split(".").reduce<unknown>((v, k) => (v as Fila | null)?.[k], fila);
const empiezaCon = (v: unknown, patron: unknown) =>
  String(v).toLowerCase().startsWith(String(patron).replace("%", "").toLowerCase());

const FILTROS: Record<string, (fila: Fila, a: unknown[]) => boolean> = {
  eq: (f, [c, v]) => valor(f, c) === v,
  neq: (f, [c, v]) => valor(f, c) !== v,
  gte: (f, [c, v]) => String(valor(f, c)) >= String(v),
  lte: (f, [c, v]) => String(valor(f, c)) <= String(v),
  lt: (f, [c, v]) => String(valor(f, c)) < String(v),
  in: (f, [c, v]) => (v as unknown[]).includes(valor(f, c)),
  is: (f, [c, v]) => (valor(f, c) ?? null) === v,
  ilike: (f, [c, v]) => empiezaCon(valor(f, c), v),
  not: (f, [c, , v]) => !empiezaCon(valor(f, c), v),
};

/** `falla` permite que una consulta concreta responda con error. */
function usarBd(tablas: Tablas, falla: (tabla: string, ops: Op[]) => boolean = () => false) {
  const { client } = crearFakeSupabase((tabla, ops) => {
    if (falla(tabla, ops)) return { data: null, error: { message: "fallo simulado" } };
    const ids = argsDe(ops, "in")?.[1] as unknown[] | undefined;
    if (ids && ids.length > MAX_IDS) return { data: null, error: { message: "Bad Request" } };

    const filas = (tablas[tabla] ?? []).filter((f) => ops.every((o) => FILTROS[o.m]?.(f, o.a) ?? true));
    if (ops.some((o) => o.m === "single" || o.m === "maybeSingle")) return { data: filas[0] ?? null, error: null };
    const [desde, hasta] = (argsDe(ops, "range") as [number, number] | undefined) ?? [0, Infinity];
    return { data: filas.slice(desde, Math.min(hasta + 1, desde + MAX_FILAS)), error: null };
  });
  (supabaseModule.createServiceClient as jest.Mock).mockReturnValue(client);
}

/** `n` ventas de $11.900 (neto 10.000 + IVA 1.900; costo 4.000) con sus dos asientos. */
function tiendaConVentas(n: number, storeId = TIENDA): Tablas {
  const t: Tablas = { stores: [{ id: storeId, name: "Tienda", rut: "1-9" }], ventas: [], venta_items: [], journal_entries: [], journal_detail: [] };
  for (let i = 0; i < n; i++) {
    const venta = `${storeId}-v${i}`;
    const dia = String((i % 28) + 1).padStart(2, "0");
    const fecha = `2026-11-${dia}`;
    t.ventas.push({ id: venta, store_id: storeId, estado: "completada", created_at: `${fecha}T15:00:00`, total: 11900, metodo_pago: "efectivo", numero_comprobante: venta });
    t.venta_items.push({ id: `${venta}-i`, venta_id: venta, cantidad: 1, productos: { costo: 4000 } });
    const asiento = (sufijo: string, descripcion: string, lineas: Array<[string, number, number]>) => {
      const id = `${venta}-${sufijo}`;
      const total = lineas.reduce((s, l) => s + l[1], 0);
      t.journal_entries.push({
        id, store_id: storeId, fecha, numero_asiento: t.journal_entries.length + 1, tipo_movimiento: "VENTA", referencia_id: venta,
        referencia_numero: venta, descripcion, total_debito: total, total_credito: total, esta_balanceado: true,
      });
      // Se guardan al revés para comprobar que el libro las ordena.
      lineas.map(([cuenta_codigo, debito, credito], k) => ({
        id: `${id}-${k}`, journal_entry_id: id, numero_linea: k + 1, cuenta_codigo, cuenta_nombre: cuenta_codigo, cuenta_tipo: null,
        debito, credito, descripcion_linea: null, journal_entries: { store_id: storeId, fecha },
      })).reverse().forEach((l) => t.journal_detail.push(l));
    };
    asiento("ing", "Venta efectivo", [["110101", 11900, 0], ["410101", 0, 10000], ["210501", 0, 1900]]);
    asiento("cogs", "COGS venta — costo mercancía", [["510101", 4000, 0], ["110401", 0, 4000]]);
  }
  return t;
}

function unir(a: Tablas, b: Tablas): Tablas {
  return Object.fromEntries(Object.keys(a).map((k) => [k, [...a[k], ...(b[k] ?? [])]]));
}

const get = (ruta: string) => new NextRequest(`http://localhost/api/contabilidad/${ruta}`);
const post = (ruta: string, body: object = {}) =>
  new NextRequest(`http://localhost/api/contabilidad/${ruta}`, { method: "POST", body: JSON.stringify(body) });

const N = 600; // 1.200 asientos y 3.000 líneas

describe("informes contables con muchos asientos", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "error").mockImplementation(() => {});
    (authModule.getStoreId as jest.Mock).mockResolvedValue({ storeId: TIENDA, userId: "u1" });
    (crearAsiento as jest.Mock).mockResolvedValue("asiento-nuevo");
  });
  afterEach(() => jest.restoreAllMocks());

  it("I-850: REGRESIÓN — el Estado de Resultado suma todos los ingresos y costos del mes, solo de la tienda", async () => {
    usarBd(unir(tiendaConVentas(N), tiendaConVentas(5, "tienda-ajena")));

    const res = await estadoResultado(get("estado-resultado?mes=11&año=2026"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.ingresos.venta_productos).toBe(N * 10000);
    expect(body.gastos.costo_venta).toBe(netoDesdeBruto(N * 4000));
    expect(body.utilidad_neta).toBe(N * 10000 - netoDesdeBruto(N * 4000));
  });

  it("I-851: REGRESIÓN — el costo incluye el último día del mes en hora de Chile y excluye el día siguiente", async () => {
    const t = tiendaConVentas(3);
    t.ventas[0].created_at = "2026-11-30T18:00:00"; // 30-nov 15:00 en Chile
    t.ventas[1].created_at = "2026-12-01T01:00:00"; // 30-nov 22:00 en Chile
    t.ventas[2].created_at = "2026-12-01T04:00:00"; // 01-dic 01:00 en Chile
    usarBd(t);

    const body = await (await estadoResultado(get("estado-resultado?mes=11&año=2026"))).json();

    expect(body.gastos.costo_venta).toBe(netoDesdeBruto(2 * 4000));
  });

  it("I-852: si no se pueden leer los asientos responde 500, no ingresos en $0", async () => {
    usarBd(tiendaConVentas(2), (tabla) => tabla === "journal_detail");

    const res = await estadoResultado(get("estado-resultado?mes=11&año=2026"));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Error interno del servidor" });
  });

  it("I-853: el Libro Diario trae los más de 1.000 asientos, cada uno con sus líneas en orden", async () => {
    usarBd(unir(tiendaConVentas(N), tiendaConVentas(5, "tienda-ajena")));

    const body = await (await libroDiario(get("libro-diario?mes=11&año=2026"))).json();

    expect(body.resumen.total_asientos).toBe(N * 2);
    expect(body.resumen.total_debitos).toBe(N * 15900);
    const ultimo = body.asientos.find((a: Fila) => a.id === `${TIENDA}-v${N - 1}-ing`);
    expect(ultimo.detalles.map((d: Fila) => d.numero_linea)).toEqual([1, 2, 3]);
    expect(body.asientos.every((a: { detalles: unknown[] }) => a.detalles.length > 0)).toBe(true);
  });

  it("I-854: el Balance suma todas las líneas en pantalla, PDF y Excel", async () => {
    usarBd(unir(tiendaConVentas(N), tiendaConVentas(5, "tienda-ajena")));

    const body = await (await balance(get("balance-prueba?fecha=2026-11-30"))).json();
    expect(body.total_debitos).toBe(N * 15900);
    expect(body.balanceado).toBe(true);
    expect(body.cuentas.find((c: Fila) => c.codigo === "410101").creditos).toBe(N * 10000);

    const pdf = await balancePdf(get("balance-prueba/pdf?fecha=2026-11-30"));
    expect(await pdf.text()).toContain("9.540.000"); // N × 15.900

    const XLSX = await import("xlsx");
    const excel = await balanceExcel(get("balance-prueba/excel?fecha=2026-11-30"));
    expect(excel.status).toBe(200);
    const libro = XLSX.read(Buffer.from(await excel.arrayBuffer()));
    const celdas = XLSX.utils.sheet_to_json<unknown[]>(libro.Sheets[libro.SheetNames[0]], { header: 1 }).flat();
    expect(celdas).toContain(N * 10000);
  });

  it("I-855: la vista previa del cierre cuenta todos los asientos y solo estima el costo que falta", async () => {
    const t = tiendaConVentas(N);
    t.journal_entries = t.journal_entries.filter((e) => e.id !== `${TIENDA}-v${N - 1}-cogs`);
    usarBd(t);

    const body = await (await previewCierre(get("cierre-mes/preview?mes=11&año=2026"))).json();

    expect(body.numero_asientos).toBe(N * 2 - 1);
    expect(body.cogs_estimado).toBe(netoDesdeBruto(4000));
  });

  it("I-856: el cierre se aborta si no puede leer los costos ya contabilizados (los duplicaría)", async () => {
    usarBd(tiendaConVentas(3), (tabla, ops) => tabla === "journal_entries" && ops.some((o) => o.m === "in"));

    const res = await cerrarMes(post("cierre-mes", { mes: 11, año: 2026, calcular_costo_venta: true }));

    expect(res.status).toBe(500);
    expect(crearAsiento).not.toHaveBeenCalled();
  });

  it("I-857: REGRESIÓN — el backfill no duplica asientos con más de 1.000 ventas; crea solo el que falta", async () => {
    const t = tiendaConVentas(1100);
    t.journal_entries = t.journal_entries.filter((e) => e.id !== `${TIENDA}-v1099-ing`);
    usarBd(t);

    const body = await (await backfill(post("backfill"))).json();

    expect(body.detalle_creados).toEqual([`VENTA (ingreso):${TIENDA}-v1099`]);
    expect(crearAsiento).toHaveBeenCalledTimes(1);
  });

  it("I-858: el backfill no crea nada si no puede leer los asientos existentes", async () => {
    usarBd(tiendaConVentas(3), (tabla) => tabla === "journal_entries");

    const res = await backfill(post("backfill"));

    expect(res.status).toBe(500);
    expect(crearAsiento).not.toHaveBeenCalled();
  });
});

// Saco de 15 kg que costó $30.000. Se venden 1,5 kg (costo $3.000) y 2 sacos
// cerrados ($60.000). Regresión real: el informe contaba $45.000 por los 1,5 kg.
describe("costo a granel", () => {
  const SACO = { costo: 30000, peso_gramos: 15000 };

  function tiendaGranel(): Tablas {
    const t = tiendaConVentas(1);
    const [{ id: venta_id }] = t.ventas;
    t.venta_items = [
      { id: "granel", venta_id, cantidad: 1.5, es_granel: true, gramos: 1500, productos: SACO },
      { id: "sacos", venta_id, cantidad: 2, es_granel: false, gramos: null, productos: SACO },
    ];
    t.journal_entries = t.journal_entries.filter((e) => !String(e.id).endsWith("-cogs"));
    // Se devuelven 0,5 kg ($1.000) con reposición de stock.
    t.notas_credito = [{
      id: "nc1", store_id: TIENDA, created_at: "2026-11-02T15:00:00", monto_total: 1000,
      tipo_reembolso: "efectivo", numero_nc: "NC-1", ventas: { estado: "completada" },
    }];
    t.nota_credito_items = [{
      id: "nci1", nota_credito_id: "nc1", venta_item_id: "granel", cantidad_devuelta: 0.5, restituir_stock: true,
      productos: SACO, venta_items: { es_granel: true },
    }];
    return t;
  }

  beforeEach(() => {
    jest.clearAllMocks();
    (authModule.getStoreId as jest.Mock).mockResolvedValue({ storeId: TIENDA, userId: "u1" });
    (crearAsiento as jest.Mock).mockResolvedValue("asiento-nuevo");
  });

  it("I-859: REGRESIÓN — el Estado de Resultado cuesta los kilos como proporción del saco, también al devolver", async () => {
    usarBd(tiendaGranel());

    const body = await (await estadoResultado(get("estado-resultado?mes=11&año=2026"))).json();

    expect(body.gastos.costo_venta).toBe(netoDesdeBruto(3000 + 60000) - netoDesdeBruto(1000));
  });

  it("I-860: REGRESIÓN — el cierre de mes estima el costo faltante con la proporción del saco", async () => {
    usarBd(tiendaGranel());

    const body = await (await previewCierre(get("cierre-mes/preview?mes=11&año=2026"))).json();

    expect(body.cogs_estimado).toBe(netoDesdeBruto(62000));
  });

  it("I-861: REGRESIÓN — el backfill crea el costo de la venta y el de la devolución con la proporción del saco", async () => {
    usarBd(tiendaGranel());

    await backfill(post("backfill"));

    const costo = (prefijo: string) => (crearAsiento as jest.Mock).mock.calls
      .map(([a]) => a).find((a) => a.descripcion.startsWith(prefijo)).lineas[0].debito;
    expect(costo("COGS venta")).toBe(netoDesdeBruto(63000));
    expect(costo("Reverso COGS")).toBe(netoDesdeBruto(1000));
  });
});
