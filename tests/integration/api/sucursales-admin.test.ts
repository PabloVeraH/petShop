/**
 * Tests BIZ-12 a BIZ-19: administración de negocios y licencia por negocio
 * (docs/sucursales/plan_sucursales.md, Fase 3). Solo systemAdmin (verificado
 * en BD) y solo con MULTI_SUCURSAL; la licencia sin el flag es de solo lectura.
 */
import { NextRequest } from "next/server";
import { crearFakeSupabase, tiene, argsDe, type Op } from "../../helpers/fake-supabase";

let mockClaims: Record<string, unknown> = {};
let mockEsSystemAdminEnBd = true;
const mockUpdateMetadata = jest.fn().mockResolvedValue({});
const mockGetUserList = jest.fn();
let mockFake = crearFakeSupabase(() => ({ data: null }));
let mockResolver: (tabla: string, ops: Op[]) => { data?: unknown; error?: unknown } = () => ({ data: null });

jest.mock("@clerk/nextjs/server", () => ({
  auth: () => Promise.resolve({ userId: (mockClaims as { sub?: string }).sub ?? null, sessionClaims: mockClaims }),
  clerkClient: () =>
    Promise.resolve({
      users: {
        updateUserMetadata: (...a: unknown[]) => mockUpdateMetadata(...a),
        getUserList: (...a: unknown[]) => mockGetUserList(...a),
      },
    }),
}));
jest.mock("@/lib/supabase", () => ({ createServiceClient: () => mockFake.client }));
jest.mock("@/lib/audit", () => ({
  withErrorLogging: (fn: unknown) => fn,
  logAudit: jest.fn().mockResolvedValue(undefined),
  getRequestMetadata: () => ({ ipAddress: null, userAgent: null }),
}));

import { GET as LISTAR, POST as CREAR } from "@/app/api/admin/negocios/route";
import { PATCH as EDITAR } from "@/app/api/admin/negocios/[id]/route";
import { POST as CREAR_SUCURSAL } from "@/app/api/admin/negocios/[id]/sucursales/route";
import { POST as ASIGNAR } from "@/app/api/admin/negocios/[id]/admins/route";
import { DELETE as QUITAR } from "@/app/api/admin/negocios/[id]/admins/[clerkId]/route";
import { GET as LICENCIA_GET, PATCH as LICENCIA_PATCH } from "@/app/api/admin/license/route";

const NEG = "aaaaaaaa-0000-4000-8000-000000000001";
const OTRO_NEG = "bbbbbbbb-0000-4000-8000-000000000002";
const SUC = "a1a1a1a1-0000-4000-8000-000000000011";
const SYS = { sub: "user_sys", publicMetadata: { systemAdmin: true, storeId: SUC } };

// clerk_users con select("system_admin") = cross-verify de requireSystemAdminConsistent.
function montar(resolver: (tabla: string, ops: Op[]) => { data?: unknown; error?: unknown }) {
  mockResolver = resolver;
  mockFake = crearFakeSupabase((tabla, ops) => {
    if (tabla === "clerk_users" && tiene(ops, "select", "system_admin")) {
      return { data: { system_admin: mockEsSystemAdminEnBd } };
    }
    return mockResolver(tabla, ops);
  });
}
const json = (url: string, method: string, body?: unknown) =>
  new NextRequest(`http://localhost${url}`, { method, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
const p = (id: string, clerkId?: string) => ({ params: Promise.resolve(clerkId ? { id, clerkId } : { id }) });
const escritura = (tabla: string) =>
  mockFake.consultas.filter((c) => c.tabla === tabla && c.ops.some((o) => ["insert", "update", "upsert", "delete"].includes(o.m)));

const flagAntes = process.env.MULTI_SUCURSAL;
beforeEach(() => {
  jest.clearAllMocks();
  process.env.MULTI_SUCURSAL = "true";
  mockClaims = SYS;
  mockEsSystemAdminEnBd = true;
  montar(() => ({ data: null }));
});
afterAll(() => {
  if (flagAntes === undefined) delete process.env.MULTI_SUCURSAL;
  else process.env.MULTI_SUCURSAL = flagAntes;
});

describe("autorización común de /api/admin/negocios/** (BIZ-12)", () => {
  const llamadas = () => [
    () => LISTAR(),
    () => CREAR(json("/api/admin/negocios", "POST", { nombre: "Neg", sucursal: "Centro" })),
    () => EDITAR(json(`/api/admin/negocios/${NEG}`, "PATCH", { nombre: "Nuevo" }), p(NEG)),
    () => CREAR_SUCURSAL(json(`/api/admin/negocios/${NEG}/sucursales`, "POST", { nombre: "Norte" }), p(NEG)),
    () => ASIGNAR(json(`/api/admin/negocios/${NEG}/admins`, "POST", { email: "a@x.cl" }), p(NEG)),
    () => QUITAR(json(`/api/admin/negocios/${NEG}/admins/user_b`, "DELETE"), p(NEG, "user_b")),
  ];

  it("BIZ-12: con el flag apagado todos responden 404 sin tocar la BD", async () => {
    process.env.MULTI_SUCURSAL = "false";
    for (const llamar of llamadas()) expect((await llamar()).status).toBe(404);
    expect(mockFake.consultas).toHaveLength(0);
  });

  it("BIZ-12: sin sesión 401; storeAdmin/businessAdmin 403; systemAdmin del JWT degradado en BD 403", async () => {
    mockClaims = {};
    for (const llamar of llamadas()) expect((await llamar()).status).toBe(401);
    for (const meta of [{ storeAdmin: true, storeId: SUC }, { businessAdmin: true, businessId: NEG, storeAdmin: true, storeId: SUC }]) {
      mockClaims = { sub: "user_x", publicMetadata: meta };
      for (const llamar of llamadas()) expect((await llamar()).status).toBe(403);
    }
    mockClaims = SYS;
    mockEsSystemAdminEnBd = false;
    for (const llamar of llamadas()) expect((await llamar()).status).toBe(403);
    expect(escritura("businesses")).toHaveLength(0);
    expect(escritura("stores")).toHaveLength(0);
    expect(mockUpdateMetadata).not.toHaveBeenCalled();
  });
});

describe("negocios y sucursales", () => {
  it("BIZ-13: GET lista negocios con sus sucursales y businessAdmins", async () => {
    montar((tabla) => {
      if (tabla === "businesses") return { data: [{ id: NEG, name: "Neg A", license_start_date: null, license_end_date: "2027-01-01", license_warning_days: 7 }] };
      if (tabla === "stores") return { data: [{ id: SUC, name: "Centro", business_id: NEG }, { id: "x", name: "Otra", business_id: OTRO_NEG }] };
      if (tabla === "clerk_users") return { data: [{ clerk_id: "user_b", email: "b@x.cl", nombre: "B", business_id: NEG }] };
      return { data: null };
    });
    const body = await (await LISTAR()).json();
    expect(body).toEqual([
      expect.objectContaining({
        id: NEG,
        sucursales: [{ id: SUC, nombre: "Centro" }],
        admins: [{ clerkId: "user_b", email: "b@x.cl", nombre: "B" }],
      }),
    ]);
  });

  it("BIZ-14: POST crea el negocio con su primera sucursal (la sucursal lleva business_id del negocio nuevo)", async () => {
    montar((tabla, ops) => {
      if (tabla === "businesses" && ops.some((o) => o.m === "insert")) return { data: { id: NEG, name: "Neg A", license_start_date: null, license_end_date: "2027-01-01", license_warning_days: 10 } };
      if (tabla === "stores" && ops.some((o) => o.m === "insert")) return { data: { id: SUC, name: "Centro" } };
      return { data: null };
    });
    const res = await CREAR(json("/api/admin/negocios", "POST", { nombre: "Neg A", sucursal: "Centro", license_end_date: "2027-01-01", license_warning_days: 10 }));
    expect(res.status).toBe(201);
    expect((await res.json()).sucursales).toEqual([{ id: SUC, nombre: "Centro" }]);
    expect(argsDe(escritura("businesses")[0].ops, "insert")?.[0]).toEqual({ name: "Neg A", license_end_date: "2027-01-01", license_warning_days: 10 });
    expect(argsDe(escritura("stores")[0].ops, "insert")?.[0]).toEqual({ name: "Centro", business_id: NEG });
  });

  it("BIZ-14: si la sucursal no se puede crear, se borra el negocio (no quedan negocios vacíos)", async () => {
    montar((tabla, ops) => {
      if (tabla === "businesses" && ops.some((o) => o.m === "insert")) return { data: { id: NEG, name: "Neg A" } };
      if (tabla === "stores") return { data: null, error: { message: "boom" } };
      return { data: null };
    });
    const res = await CREAR(json("/api/admin/negocios", "POST", { nombre: "Neg A", sucursal: "Centro" }));
    expect(res.status).toBe(500);
    const borrado = mockFake.consultas.find((c) => c.tabla === "businesses" && c.ops.some((o) => o.m === "delete"))!;
    expect(tiene(borrado.ops, "eq", "id", NEG)).toBe(true);
  });

  it("BIZ-15: validación estricta — sin sucursal, nombre corto, claves extra o fechas invertidas → 400", async () => {
    for (const body of [
      { nombre: "Neg A" },
      { nombre: "N", sucursal: "Centro" },
      { nombre: "Neg A", sucursal: "Centro", business_id: OTRO_NEG },
      { nombre: "Neg A", sucursal: "Centro", license_start_date: "2027-02-01", license_end_date: "2027-01-01" },
    ]) {
      expect((await CREAR(json("/api/admin/negocios", "POST", body))).status).toBe(400);
    }
    expect((await EDITAR(json(`/api/admin/negocios/${NEG}`, "PATCH", {}), p(NEG))).status).toBe(400);
    expect(escritura("businesses")).toHaveLength(0);
  });

  it("BIZ-16: PATCH actualiza nombre y licencia del negocio; inexistente o id inválido → 404", async () => {
    montar((tabla, ops) => {
      if (tabla === "businesses" && ops.some((o) => o.m === "update")) return { data: { id: NEG, name: "Neg B", license_end_date: "2028-01-01" } };
      if (tabla === "businesses") return { data: { id: NEG, name: "Neg A" } };
      if (tabla === "stores") return { data: { id: SUC } };
      return { data: null };
    });
    const res = await EDITAR(json(`/api/admin/negocios/${NEG}`, "PATCH", { nombre: "Neg B", license_end_date: "2028-01-01" }), p(NEG));
    expect(res.status).toBe(200);
    const upd = escritura("businesses")[0];
    expect(argsDe(upd.ops, "update")?.[0]).toEqual({ name: "Neg B", license_end_date: "2028-01-01" });
    expect(tiene(upd.ops, "eq", "id", NEG)).toBe(true);

    montar(() => ({ data: null }));
    expect((await EDITAR(json(`/api/admin/negocios/${NEG}`, "PATCH", { nombre: "Neg B" }), p(NEG))).status).toBe(404);
    expect((await EDITAR(json("/api/admin/negocios/no-uuid", "PATCH", { nombre: "Neg B" }), p("no-uuid"))).status).toBe(404);
  });

  it("BIZ-17: crear sucursal en un negocio existente → 201 con business_id del path; negocio inexistente → 404", async () => {
    montar((tabla, ops) => {
      if (tabla === "businesses") return { data: { id: NEG, name: "Neg A" } };
      if (tabla === "stores" && ops.some((o) => o.m === "insert")) return { data: { id: SUC, name: "Norte", business_id: NEG } };
      return { data: null };
    });
    const res = await CREAR_SUCURSAL(json(`/api/admin/negocios/${NEG}/sucursales`, "POST", { nombre: "Norte" }), p(NEG));
    expect(res.status).toBe(201);
    expect(argsDe(escritura("stores")[0].ops, "insert")?.[0]).toEqual({ name: "Norte", business_id: NEG });

    montar(() => ({ data: null }));
    expect((await CREAR_SUCURSAL(json(`/api/admin/negocios/${OTRO_NEG}/sucursales`, "POST", { nombre: "Norte" }), p(OTRO_NEG))).status).toBe(404);
    expect((await CREAR_SUCURSAL(json(`/api/admin/negocios/${NEG}/sucursales`, "POST", { nombre: "Norte", business_id: OTRO_NEG }), p(NEG))).status).toBe(400);
  });
});

describe("businessAdmin: asignar y quitar (BIZ-18)", () => {
  function montarAsignar(actual: Record<string, unknown> | null, conSucursal = true) {
    montar((tabla, ops) => {
      if (tabla === "businesses") return { data: { id: NEG, name: "Neg A" } };
      if (tabla === "stores") return { data: conSucursal ? { id: SUC, name: "Centro" } : null };
      if (tabla === "clerk_users" && ops.some((o) => o.m === "upsert")) return { data: null };
      if (tabla === "clerk_users") return { data: actual };
      return { data: null };
    });
  }

  it("BIZ-18: asigna → Clerk con businessAdmin/businessId y storeAdmin de la primera sucursal; espejo en clerk_users", async () => {
    montarAsignar({ system_admin: false, store_id: null });
    mockGetUserList.mockResolvedValue({ data: [{ id: "user_b", firstName: "Ana", lastName: "B", publicMetadata: {} }] });
    const res = await ASIGNAR(json(`/api/admin/negocios/${NEG}/admins`, "POST", { email: "A@x.cl" }), p(NEG));
    expect(res.status).toBe(201);
    expect(mockUpdateMetadata).toHaveBeenCalledWith("user_b", {
      publicMetadata: { systemAdmin: false, businessAdmin: true, businessId: NEG, storeAdmin: true, storeWorker: false, storeId: SUC },
    });
    expect(argsDe(escritura("clerk_users")[0].ops, "upsert")?.[0]).toEqual(
      expect.objectContaining({ clerk_id: "user_b", email: "a@x.cl", business_admin: true, business_id: NEG, store_id: SUC, store_admin: true })
    );
  });

  it("BIZ-18: systemAdmin no puede ser businessAdmin (409); usuario inexistente 404; negocio sin sucursales 409", async () => {
    montarAsignar({ system_admin: true });
    mockGetUserList.mockResolvedValue({ data: [{ id: "user_s", publicMetadata: {} }] });
    expect((await ASIGNAR(json(`/api/admin/negocios/${NEG}/admins`, "POST", { email: "s@x.cl" }), p(NEG))).status).toBe(409);

    montarAsignar(null);
    mockGetUserList.mockResolvedValue({ data: [] });
    expect((await ASIGNAR(json(`/api/admin/negocios/${NEG}/admins`, "POST", { email: "z@x.cl" }), p(NEG))).status).toBe(404);

    montarAsignar(null, false);
    expect((await ASIGNAR(json(`/api/admin/negocios/${NEG}/admins`, "POST", { email: "z@x.cl" }), p(NEG))).status).toBe(409);
    expect(mockUpdateMetadata).not.toHaveBeenCalled();
  });

  it("BIZ-18: quitar → sin rol ni tienda en Clerk y BD; businessAdmin de OTRO negocio → 404 sin cambios", async () => {
    montar((tabla, ops) => {
      if (tabla === "clerk_users" && ops.some((o) => o.m === "update")) return { data: null };
      if (tabla === "clerk_users") return { data: { email: "b@x.cl", business_admin: true, business_id: NEG, store_id: SUC } };
      return { data: null };
    });
    const res = await QUITAR(json(`/api/admin/negocios/${NEG}/admins/user_b`, "DELETE"), p(NEG, "user_b"));
    expect(res.status).toBe(200);
    expect(mockUpdateMetadata).toHaveBeenCalledWith("user_b", {
      publicMetadata: { businessAdmin: false, businessId: null, storeAdmin: false, storeWorker: false, storeId: null },
    });
    expect(argsDe(escritura("clerk_users")[0].ops, "update")?.[0]).toEqual({
      business_admin: false, business_id: null, store_admin: false, store_worker: false, store_id: null,
    });

    jest.clearAllMocks();
    expect((await QUITAR(json(`/api/admin/negocios/${OTRO_NEG}/admins/user_b`, "DELETE"), p(OTRO_NEG, "user_b"))).status).toBe(404);
    expect(mockUpdateMetadata).not.toHaveBeenCalled();
  });
});

describe("licencia por negocio (BIZ-19)", () => {
  function montarLicencia() {
    montar((tabla, ops) => {
      if (tabla === "stores") return { data: { business_id: NEG } };
      if (tabla === "businesses" && ops.some((o) => o.m === "update")) return { data: null };
      if (tabla === "businesses") return { data: { id: NEG, name: "Neg A", license_start_date: "2026-01-01", license_end_date: "2027-01-01", license_warning_days: 7 } };
      return { data: null };
    });
  }

  it("BIZ-19: GET devuelve la licencia del negocio de la tienda activa; editable según el flag", async () => {
    montarLicencia();
    let body = await (await LICENCIA_GET()).json();
    expect(body.config).toEqual({ license_start_date: "2026-01-01", license_end_date: "2027-01-01", license_warning_days: 7 });
    expect(body.negocio).toEqual({ id: NEG, nombre: "Neg A" });
    expect(body.editable).toBe(true);
    process.env.MULTI_SUCURSAL = "false";
    body = await (await LICENCIA_GET()).json();
    expect(body.editable).toBe(false);
  });

  it("BIZ-19: PATCH con flag edita businesses (no stores); sin flag → 409 solo lectura, sin escribir", async () => {
    montarLicencia();
    const res = await LICENCIA_PATCH(json("/api/admin/license", "PATCH", { license_end_date: "2028-01-01", license_warning_days: 10 }));
    expect(res.status).toBe(200);
    const upd = escritura("businesses")[0];
    expect(argsDe(upd.ops, "update")?.[0]).toEqual({ license_start_date: null, license_end_date: "2028-01-01", license_warning_days: 10 });
    expect(tiene(upd.ops, "eq", "id", NEG)).toBe(true);
    expect(escritura("stores")).toHaveLength(0);

    process.env.MULTI_SUCURSAL = "false";
    montarLicencia();
    const bloqueado = await LICENCIA_PATCH(json("/api/admin/license", "PATCH", { license_end_date: "2028-01-01" }));
    expect(bloqueado.status).toBe(409);
    expect(escritura("businesses")).toHaveLength(0);
  });

  it("BIZ-19: no systemAdmin → 403 en GET y PATCH", async () => {
    mockClaims = { sub: "user_x", publicMetadata: { storeAdmin: true, storeId: SUC } };
    montarLicencia();
    expect((await LICENCIA_GET()).status).toBe(403);
    expect((await LICENCIA_PATCH(json("/api/admin/license", "PATCH", { license_end_date: "2028-01-01" }))).status).toBe(403);
  });
});
