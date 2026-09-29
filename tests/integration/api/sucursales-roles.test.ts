/**
 * Tests SEC-16 y BIZ-11: roles con multi-sucursal (docs/sucursales/plan_sucursales.md).
 *   - SEC-16: un businessAdmin opera como storeAdmin de su sucursal activa;
 *     un storeAdmin de esa sucursal NO puede cambiarle el rol (solo systemAdmin).
 *   - BIZ-11: todo cambio de rol que no sea de businessAdmin limpia las claves
 *     de negocio en Clerk y en clerk_users (un businessAdmin degradado no
 *     conserva businessAdmin: true aunque Clerk mezcle el publicMetadata).
 */
import { NextRequest } from "next/server";
import { crearFakeSupabase, argsDe, type Op } from "../../helpers/fake-supabase";

let mockClaims: Record<string, unknown> = {};
const mockUpdateMetadata = jest.fn().mockResolvedValue({});
let mockFake = crearFakeSupabase(() => ({ data: null }));

jest.mock("@clerk/nextjs/server", () => ({
  auth: () => Promise.resolve({ userId: (mockClaims as { sub?: string }).sub ?? null, sessionClaims: mockClaims }),
  clerkClient: () =>
    Promise.resolve({
      users: {
        updateUserMetadata: (...a: unknown[]) => mockUpdateMetadata(...a),
        getUserList: jest.fn().mockResolvedValue({ data: [] }),
        updateUser: jest.fn().mockResolvedValue({}),
      },
      emailAddresses: { createEmailAddress: jest.fn() },
    }),
}));
jest.mock("@/lib/supabase", () => ({ createServiceClient: () => mockFake.client }));
jest.mock("@/lib/audit", () => ({
  withErrorLogging: (fn: unknown) => fn,
  logAudit: jest.fn().mockResolvedValue(undefined),
  getRequestMetadata: () => ({ ipAddress: null, userAgent: null }),
}));

import { PATCH } from "@/app/api/admin/users/[id]/route";

const SUC = "a1a1a1a1-0000-4000-8000-000000000011";
const patch = (clerkId: string, body: unknown) =>
  PATCH(new NextRequest(`http://localhost/api/admin/users/${clerkId}`, { method: "PATCH", body: JSON.stringify(body) }), {
    params: Promise.resolve({ id: clerkId }),
  });

beforeEach(() => jest.clearAllMocks());

describe("PATCH /api/admin/users/[id] con multi-sucursal", () => {
  it("SEC-16: storeAdmin de la sucursal NO puede cambiar el rol de un businessAdmin → 403 sin tocar Clerk", async () => {
    mockClaims = { sub: "user_store_admin", publicMetadata: { storeAdmin: true, storeId: SUC } };
    mockFake = crearFakeSupabase((tabla) =>
      tabla === "clerk_users" ? { data: { store_id: SUC, business_admin: true } } : { data: null }
    );
    const res = await patch("user_business_admin", { role: "storeWorker" });
    expect(res.status).toBe(403);
    expect(mockUpdateMetadata).not.toHaveBeenCalled();
    expect(mockFake.consultas.some((c) => c.ops.some((o) => o.m === "update"))).toBe(false);
  });

  it("SEC-16: el mismo storeAdmin sí puede cambiar a un worker normal de su sucursal", async () => {
    mockClaims = { sub: "user_store_admin", publicMetadata: { storeAdmin: true, storeId: SUC } };
    mockFake = crearFakeSupabase((tabla, ops: Op[]) => {
      if (tabla !== "clerk_users") return { data: null };
      if (ops.some((o) => o.m === "update")) return { data: null, error: null };
      return { data: { store_id: SUC, business_admin: false, email: "w@x.cl" } };
    });
    const res = await patch("user_worker", { role: "storeAdmin" });
    expect(res.status).toBe(200);
  });

  it("BIZ-11: systemAdmin degrada a un businessAdmin → Clerk y clerk_users quedan sin negocio", async () => {
    mockClaims = { sub: "user_sys", publicMetadata: { systemAdmin: true } };
    mockFake = crearFakeSupabase((tabla, ops: Op[]) => {
      if (tabla !== "clerk_users") return { data: null };
      if (ops.some((o) => o.m === "update")) return { data: null, error: null };
      return { data: { system_admin: true, store_id: SUC, email: "b@x.cl", business_admin: true } };
    });
    const res = await patch("user_business_admin", { role: "storeWorker" });
    expect(res.status).toBe(200);
    expect(mockUpdateMetadata).toHaveBeenCalledWith("user_business_admin", {
      publicMetadata: expect.objectContaining({ storeWorker: true, storeId: SUC, businessAdmin: false, businessId: null }),
    });
    const upd = mockFake.consultas.find((c) => c.ops.some((o) => o.m === "update"))!;
    expect(argsDe(upd.ops, "update")?.[0]).toEqual(
      expect.objectContaining({ store_worker: true, business_admin: false, business_id: null })
    );
  });
});
