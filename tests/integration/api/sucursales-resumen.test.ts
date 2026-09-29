/**
 * Test BIZ-21: GET /api/sucursales/resumen — comparación de sucursales del
 * negocio (docs/sucursales/plan_sucursales.md S1, Fase 4). Negocio según la
 * BD para el businessAdmin; ventas no anuladas; paginado (tope de 1000 filas).
 */
import { NextRequest } from "next/server";
import { crearFakeSupabase, tiene, argsDe, type Op } from "../../helpers/fake-supabase";

let mockUserId: string | null = "user_biz";
let mockClaims: Record<string, unknown> | null = null;
let mockFake = crearFakeSupabase(() => ({ data: null }));

jest.mock("@clerk/nextjs/server", () => ({
  auth: () => Promise.resolve({ userId: mockUserId, sessionClaims: mockClaims }),
}));
jest.mock("@/lib/supabase", () => ({ createServiceClient: () => mockFake.client }));
jest.mock("@/lib/audit", () => ({ withErrorLogging: (fn: unknown) => fn }));

import { GET } from "@/app/api/sucursales/resumen/route";

const NEG_A = "aaaaaaaa-0000-4000-8000-000000000001";
const NEG_B = "bbbbbbbb-0000-4000-8000-000000000002";
const S1 = "a1a1a1a1-0000-4000-8000-000000000011";
const S2 = "a2a2a2a2-0000-4000-8000-000000000012";
const SB = "b1b1b1b1-0000-4000-8000-000000000021";

type Usuario = { system_admin: boolean; business_admin: boolean; business_id: string | null; store_id: string | null; is_disabled: boolean };
const BIZ: Usuario = { system_admin: false, business_admin: true, business_id: NEG_A, store_id: S1, is_disabled: false };
const SYS: Usuario = { system_admin: true, business_admin: false, business_id: null, store_id: null, is_disabled: false };

function montar(usuario: Usuario | null, ventasPorPagina: (pagina: number) => { store_id: string; total: number }[]) {
  mockFake = crearFakeSupabase((tabla: string, ops: Op[]) => {
    if (tabla === "clerk_users") return { data: usuario };
    if (tabla === "businesses") {
      const id = argsDe(ops, "eq")?.[1];
      return { data: id === NEG_A ? { id: NEG_A, name: "Neg A" } : id === NEG_B ? { id: NEG_B, name: "Neg B" } : null };
    }
    if (tabla === "stores" && ops.some((o) => o.m === "maybeSingle")) return { data: { business_id: NEG_B } };
    if (tabla === "stores") {
      const neg = ops.find((o) => o.m === "eq" && o.a[0] === "business_id")?.a[1];
      return { data: neg === NEG_A ? [{ id: S1, name: "Centro" }, { id: S2, name: "Norte" }] : [{ id: SB, name: "Otra" }] };
    }
    if (tabla === "ventas") {
      const [desde] = argsDe(ops, "range") as [number, number];
      return { data: ventasPorPagina(desde / 1000) };
    }
    return { data: null };
  });
}
const get = (qs = "") => GET(new NextRequest(`http://localhost/api/sucursales/resumen${qs}`));

const flagAntes = process.env.MULTI_SUCURSAL;
beforeEach(() => {
  process.env.MULTI_SUCURSAL = "true";
  mockUserId = "user_biz";
  mockClaims = null;
});
afterAll(() => {
  if (flagAntes === undefined) delete process.env.MULTI_SUCURSAL;
  else process.env.MULTI_SUCURSAL = flagAntes;
});

describe("GET /api/sucursales/resumen (BIZ-21)", () => {
  it("BIZ-21: businessAdmin → sucursales de SU negocio con ventas, total, ticket y totales; filtra anuladas", async () => {
    montar(BIZ, () => [
      { store_id: S1, total: 10000 },
      { store_id: S1, total: 20000 },
      { store_id: S2, total: 5000 },
    ]);
    const res = await get("?dias=7");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      negocio: { id: NEG_A, nombre: "Neg A" },
      dias: 7,
      sucursales: [
        { id: S1, nombre: "Centro", ventas: 2, total: 30000, ticketPromedio: 15000 },
        { id: S2, nombre: "Norte", ventas: 1, total: 5000, ticketPromedio: 5000 },
      ],
      totales: { ventas: 3, total: 35000, ticketPromedio: 11667 },
    });
    const ventas = mockFake.consultas.find((c) => c.tabla === "ventas")!;
    expect(tiene(ventas.ops, "in", "store_id", [S1, S2])).toBe(true);
    expect(tiene(ventas.ops, "neq", "estado", "anulada")).toBe(true);
  });

  it("BIZ-21: el businessAdmin no puede pedir otro negocio (?negocio se ignora; se usa el de la BD)", async () => {
    montar(BIZ, () => []);
    const body = await (await get(`?negocio=${NEG_B}`)).json();
    expect(body.negocio.id).toBe(NEG_A);
    expect(mockFake.consultas.some((c) => c.tabla === "stores" && tiene(c.ops, "eq", "business_id", NEG_B))).toBe(false);
  });

  it("BIZ-21: pagina de a 1000 filas y suma todas las páginas", async () => {
    montar(BIZ, (pagina) =>
      pagina === 0 ? Array.from({ length: 1000 }, () => ({ store_id: S1, total: 1 })) : [{ store_id: S2, total: 7 }]
    );
    const body = await (await get()).json();
    expect(body.totales.ventas).toBe(1001);
    expect(body.sucursales[0].total).toBe(1000);
    expect(mockFake.consultas.filter((c) => c.tabla === "ventas")).toHaveLength(2);
  });

  it("BIZ-21: systemAdmin → ?negocio o, sin él, el negocio de su sucursal activa", async () => {
    montar(SYS, () => []);
    expect((await (await get(`?negocio=${NEG_A}`)).json()).negocio.id).toBe(NEG_A);
    mockClaims = { publicMetadata: { storeId: SB } };
    montar(SYS, () => []);
    expect((await (await get()).json()).negocio.id).toBe(NEG_B);
  });

  it("BIZ-21: flag apagado 404; sin sesión 401; tienda/deshabilitado 403; dias inválido 400", async () => {
    process.env.MULTI_SUCURSAL = "false";
    montar(BIZ, () => []);
    expect((await get()).status).toBe(404);
    process.env.MULTI_SUCURSAL = "true";

    mockUserId = null;
    expect((await get()).status).toBe(401);
    mockUserId = "user_biz";

    for (const u of [{ ...BIZ, business_admin: false }, { ...BIZ, is_disabled: true }, null]) {
      montar(u as Usuario | null, () => []);
      expect((await get()).status).toBe(403);
    }
    montar(BIZ, () => []);
    for (const qs of ["?dias=0", "?dias=400", "?dias=abc", "?negocio=no-uuid"]) {
      expect((await get(qs)).status).toBe(400);
    }
  });
});
