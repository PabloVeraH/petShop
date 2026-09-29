/**
 * Tests BIZ-03 a BIZ-09: multi-sucursal, Fase 2 (docs/sucursales/plan_sucursales.md).
 *   - POST /api/sucursales/activa: elegir sucursal (escribe storeId en Clerk).
 *   - GET  /api/sucursales/contexto: qué ve el selector.
 * La autorización sale de clerk_users (BD), nunca del JWT ni del body.
 */
import { NextRequest } from "next/server";
import { crearFakeSupabase, tiene, argsDe, type Op } from "../../helpers/fake-supabase";

let mockUserId: string | null = "user_biz";
let mockClaims: Record<string, unknown> | null = null;
const mockUpdateMetadata = jest.fn().mockResolvedValue({});
let mockFake = crearFakeSupabase(() => ({ data: null }));

jest.mock("@clerk/nextjs/server", () => ({
  auth: () => Promise.resolve({ userId: mockUserId, sessionClaims: mockClaims }),
  clerkClient: () => Promise.resolve({ users: { updateUserMetadata: (...a: unknown[]) => mockUpdateMetadata(...a) } }),
}));
jest.mock("@/lib/supabase", () => ({ createServiceClient: () => mockFake.client }));
jest.mock("@/lib/audit", () => ({
  withErrorLogging: (fn: unknown) => fn,
  logAudit: jest.fn().mockResolvedValue(undefined),
  getRequestMetadata: () => ({ ipAddress: null, userAgent: null }),
}));

import { POST as ACTIVAR } from "@/app/api/sucursales/activa/route";
import { GET as CONTEXTO } from "@/app/api/sucursales/contexto/route";

const NEG_A = "aaaaaaaa-0000-4000-8000-000000000001";
const NEG_B = "bbbbbbbb-0000-4000-8000-000000000002";
const SUC_A1 = "a1a1a1a1-0000-4000-8000-000000000011";
const SUC_A2 = "a2a2a2a2-0000-4000-8000-000000000012";
const SUC_B1 = "b1b1b1b1-0000-4000-8000-000000000021";
const TIENDAS: Record<string, { id: string; name: string; business_id: string }> = {
  [SUC_A1]: { id: SUC_A1, name: "Centro", business_id: NEG_A },
  [SUC_A2]: { id: SUC_A2, name: "Norte", business_id: NEG_A },
  [SUC_B1]: { id: SUC_B1, name: "Otra", business_id: NEG_B },
};

type Usuario = { system_admin: boolean; business_admin: boolean; business_id: string | null; store_id: string | null; is_disabled: boolean };
const BIZ_ADMIN: Usuario = { system_admin: false, business_admin: true, business_id: NEG_A, store_id: SUC_A1, is_disabled: false };
const SYS_ADMIN: Usuario = { system_admin: true, business_admin: false, business_id: null, store_id: null, is_disabled: false };
const WORKER: Usuario = { system_admin: false, business_admin: false, business_id: null, store_id: SUC_A1, is_disabled: false };

function montar(usuario: Usuario | null) {
  mockFake = crearFakeSupabase((tabla: string, ops: Op[]) => {
    if (tabla === "clerk_users" && ops.some((o) => o.m === "update")) return { data: null };
    if (tabla === "clerk_users") return { data: usuario };
    if (tabla === "stores" && ops.some((o) => o.m === "maybeSingle")) {
      const id = argsDe(ops, "eq")?.[1] as string;
      return { data: TIENDAS[id] ?? null };
    }
    if (tabla === "stores") {
      const filtro = ops.find((o) => o.m === "eq" && o.a[0] === "business_id");
      const lista = Object.values(TIENDAS)
        .filter((t) => !filtro || t.business_id === filtro.a[1])
        .map((t) => ({ ...t, businesses: { name: t.business_id === NEG_A ? "Negocio A" : "Negocio B" } }));
      return { data: lista };
    }
    if (tabla === "businesses") {
      const id = argsDe(ops, "eq")?.[1];
      return { data: id === NEG_A ? { id: NEG_A, name: "Negocio A" } : id === NEG_B ? { id: NEG_B, name: "Negocio B" } : null };
    }
    return { data: null };
  });
}

const activar = (body: unknown) =>
  ACTIVAR(new NextRequest("http://localhost/api/sucursales/activa", { method: "POST", body: JSON.stringify(body) }));

const flagAntes = process.env.MULTI_SUCURSAL;
beforeEach(() => {
  jest.clearAllMocks();
  process.env.MULTI_SUCURSAL = "true";
  mockUserId = "user_biz";
  mockClaims = null;
});
afterAll(() => {
  if (flagAntes === undefined) delete process.env.MULTI_SUCURSAL;
  else process.env.MULTI_SUCURSAL = flagAntes;
});

describe("POST /api/sucursales/activa", () => {
  it("BIZ-03: con el flag apagado el endpoint no existe (404) y no toca Clerk ni la BD", async () => {
    process.env.MULTI_SUCURSAL = "false";
    montar(BIZ_ADMIN);
    const res = await activar({ storeId: SUC_A2 });
    expect(res.status).toBe(404);
    expect(mockUpdateMetadata).not.toHaveBeenCalled();
    expect(mockFake.consultas).toHaveLength(0);
  });

  it("BIZ-04: businessAdmin elige una sucursal de SU negocio → 200, Clerk y clerk_users actualizados", async () => {
    montar(BIZ_ADMIN);
    const res = await activar({ storeId: SUC_A2 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ storeId: SUC_A2, nombre: "Norte" });
    expect(mockUpdateMetadata).toHaveBeenCalledWith("user_biz", {
      publicMetadata: { storeId: SUC_A2, storeAdmin: true, storeWorker: false, businessAdmin: true, businessId: NEG_A },
    });
    const upd = mockFake.consultas.find((c) => c.tabla === "clerk_users" && c.ops.some((o) => o.m === "update"))!;
    expect(argsDe(upd.ops, "update")?.[0]).toEqual({ store_id: SUC_A2, store_admin: true, store_worker: false });
    expect(tiene(upd.ops, "eq", "clerk_id", "user_biz")).toBe(true);
  });

  it("BIZ-05: businessAdmin con sucursal de OTRO negocio o inexistente → 404 genérico, sin cambios", async () => {
    montar(BIZ_ADMIN);
    for (const storeId of [SUC_B1, "99999999-0000-4000-8000-000000000099"]) {
      const res = await activar({ storeId });
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "Sucursal no encontrada" });
    }
    expect(mockUpdateMetadata).not.toHaveBeenCalled();
  });

  it("BIZ-06: systemAdmin elige cualquier sucursal; solo cambia su storeId (sigue siendo systemAdmin)", async () => {
    montar(SYS_ADMIN);
    const res = await activar({ storeId: SUC_B1 });
    expect(res.status).toBe(200);
    expect(mockUpdateMetadata).toHaveBeenCalledWith("user_biz", { publicMetadata: { storeId: SUC_B1 } });
  });

  it("BIZ-07: sin sesión 401; worker/storeAdmin, deshabilitado o sin fila en BD → 403 (el JWT no cuenta)", async () => {
    mockUserId = null;
    montar(BIZ_ADMIN);
    expect((await activar({ storeId: SUC_A2 })).status).toBe(401);

    mockUserId = "user_biz";
    // El JWT dice businessAdmin, pero la BD no: se trata como degradado.
    mockClaims = { publicMetadata: { businessAdmin: true, businessId: NEG_A } };
    for (const u of [WORKER, { ...BIZ_ADMIN, is_disabled: true }, { ...BIZ_ADMIN, business_admin: false }, null]) {
      montar(u);
      expect((await activar({ storeId: SUC_A2 })).status).toBe(403);
    }
    expect(mockUpdateMetadata).not.toHaveBeenCalled();
  });

  it("BIZ-07: body inválido o con claves extra (businessId/storeAdmin) → 400", async () => {
    montar(BIZ_ADMIN);
    for (const body of [{}, { storeId: "no-uuid" }, { storeId: SUC_A2, businessId: NEG_B }, { storeId: SUC_A2, storeAdmin: true }]) {
      expect((await activar(body)).status).toBe(400);
    }
    expect(mockUpdateMetadata).not.toHaveBeenCalled();
  });
});

describe("GET /api/sucursales/contexto", () => {
  it("BIZ-08: con el flag apagado → { habilitado: false } sin consultar nada", async () => {
    process.env.MULTI_SUCURSAL = "false";
    montar(BIZ_ADMIN);
    const res = await CONTEXTO();
    expect(await res.json()).toEqual({ habilitado: false });
    expect(mockFake.consultas).toHaveLength(0);
  });

  it("BIZ-08: businessAdmin → solo las sucursales de su negocio; activa = la del JWT", async () => {
    montar(BIZ_ADMIN);
    mockClaims = { publicMetadata: { storeId: SUC_A2 } };
    const body = await (await CONTEXTO()).json();
    expect(body.rol).toBe("businessAdmin");
    expect(body.negocio).toEqual({ id: NEG_A, nombre: "Negocio A" });
    expect(body.sucursales.map((s: { id: string }) => s.id).sort()).toEqual([SUC_A1, SUC_A2].sort());
    expect(body.sucursalActiva).toEqual({ id: SUC_A2, nombre: "Norte", businessId: NEG_A });
    const lista = mockFake.consultas.find((c) => c.tabla === "stores" && c.ops.some((o) => o.m === "order"))!;
    expect(tiene(lista.ops, "eq", "business_id", NEG_A)).toBe(true);
  });

  it("BIZ-09: businessAdmin con un storeId de otro negocio en el JWT (stale) → sin sucursal activa", async () => {
    montar(BIZ_ADMIN);
    mockClaims = { publicMetadata: { storeId: SUC_B1 } };
    const body = await (await CONTEXTO()).json();
    expect(body.sucursalActiva).toBeNull();
    expect(body.sucursales.every((s: { businessId: string }) => s.businessId === NEG_A)).toBe(true);
  });

  it("BIZ-09: systemAdmin → todas las sucursales con su negocio; tienda → sin lista", async () => {
    montar(SYS_ADMIN);
    mockClaims = { publicMetadata: { storeId: SUC_B1 } };
    let body = await (await CONTEXTO()).json();
    expect(body.rol).toBe("systemAdmin");
    expect(body.sucursales).toHaveLength(3);
    expect(body.negocio).toEqual({ id: NEG_B, nombre: "Negocio B" });

    montar(WORKER);
    mockClaims = { publicMetadata: { storeId: SUC_A1 } };
    body = await (await CONTEXTO()).json();
    expect(body.rol).toBe("tienda");
    expect(body.sucursales).toEqual([]);
    expect(body.sucursalActiva.id).toBe(SUC_A1);
  });

  it("BIZ-09: sin sesión 401; deshabilitado 403", async () => {
    mockUserId = null;
    montar(BIZ_ADMIN);
    expect((await CONTEXTO()).status).toBe(401);
    mockUserId = "user_biz";
    montar({ ...BIZ_ADMIN, is_disabled: true });
    expect((await CONTEXTO()).status).toBe(403);
  });
});
