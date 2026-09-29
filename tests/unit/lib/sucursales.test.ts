/**
 * Tests BIZ-01, BIZ-02: src/lib/sucursales.ts (docs/sucursales/plan_sucursales.md).
 * El rol y el negocio salen de clerk_users (BD), no del JWT.
 */
import { crearFakeSupabase, tiene } from "../../helpers/fake-supabase";
import { multiSucursalHabilitado, usuarioNegocio, SIN_NEGOCIO, SIN_NEGOCIO_DB } from "@/lib/sucursales";

describe("multiSucursalHabilitado (BIZ-01)", () => {
  const antes = process.env.MULTI_SUCURSAL;
  afterEach(() => {
    if (antes === undefined) delete process.env.MULTI_SUCURSAL;
    else process.env.MULTI_SUCURSAL = antes;
  });

  it.each([
    [undefined, false],
    ["", false],
    ["false", false],
    ["1", false],
    ["TRUE", false],
    ["true", true],
  ])("BIZ-01: MULTI_SUCURSAL=%p → %p (solo 'true' lo enciende)", (valor, esperado) => {
    if (valor === undefined) delete process.env.MULTI_SUCURSAL;
    else process.env.MULTI_SUCURSAL = valor;
    expect(multiSucursalHabilitado()).toBe(esperado);
  });

  it("BIZ-01: las claves para limpiar el negocio de un rol no-businessAdmin", () => {
    expect(SIN_NEGOCIO).toEqual({ businessAdmin: false, businessId: null });
    expect(SIN_NEGOCIO_DB).toEqual({ business_admin: false, business_id: null });
  });
});

describe("usuarioNegocio (BIZ-02)", () => {
  it("BIZ-02: lee clerk_users por clerk_id y mapea el rol", async () => {
    const fake = crearFakeSupabase(() => ({
      data: { system_admin: false, business_admin: true, business_id: "b1", store_id: "s1", is_disabled: false },
    }));
    const u = await usuarioNegocio(fake.client, "user_1");
    expect(u).toEqual({ systemAdmin: false, businessAdmin: true, businessId: "b1", storeId: "s1", deshabilitado: false });
    expect(fake.consultas[0].tabla).toBe("clerk_users");
    expect(tiene(fake.consultas[0].ops, "eq", "clerk_id", "user_1")).toBe(true);
  });

  it("BIZ-02: business_admin sin business_id NO cuenta como businessAdmin", async () => {
    const fake = crearFakeSupabase(() => ({
      data: { system_admin: false, business_admin: true, business_id: null, store_id: null, is_disabled: false },
    }));
    expect((await usuarioNegocio(fake.client, "u"))!.businessAdmin).toBe(false);
  });

  it("BIZ-02: sin fila o con error → null (se trata como sin permiso)", async () => {
    expect(await usuarioNegocio(crearFakeSupabase(() => ({ data: null })).client, "u")).toBeNull();
    expect(await usuarioNegocio(crearFakeSupabase(() => ({ error: { message: "x" } })).client, "u")).toBeNull();
  });
});
