/**
 * Tests: POST/GET /api/notas-credito y devoluciones
 * Cobertura: creación de notas, restitución stock, rollback fidelización, saldo_a_favor
 */
import { NextRequest, after } from "next/server";
import { crearAsiento } from "@/lib/contabilidad/generador-asientos";
import { CUENTAS } from "@/lib/contabilidad/types";
import { netoDesdeBruto } from "@/lib/tax";

jest.mock("next/server", () => {
  const actual = jest.requireActual("next/server");
  return {
    ...actual,
    // after() requiere request scope (lanza fuera de él). En tests llamamos a
    // POST() directamente sin request scope: ejecutamos el callback en el
    // momento, replicando el timing del código anterior.
    after: jest.fn((cb: () => void) => cb()),
  };
});

const STORE_ID = "123e4567-e89b-12d3-a456-426614174000";
const CLIENTE_ID = "223e4567-e89b-12d3-a456-426614174001";
const VENTA_ID = "323e4567-e89b-12d3-a456-426614174002";

// Drena la cola de microtareas para dejar que el bloque fire-and-forget
// (asiento contable) avance más allá de POST()'s propio return — POST no
// espera ese bloque, así que inspeccionar crearAsiento inmediatamente
// después de `await POST(...)` es una condición de carrera con sus propios
// awaits internos (fetch de nombre de cliente, luego crearAsiento x2).
const flushPromises = () => new Promise((resolve) => setImmediate(resolve));

const mockGetStoreId = jest.fn();
const mockFrom = jest.fn();
const mockRpc = jest.fn().mockResolvedValue({ data: null, error: null });

jest.mock("@/lib/auth", () => ({ getStoreId: mockGetStoreId }));
// Sesión de Clerk: storeAdmin de la tienda (el helper real de admin-check).
let mockClaims: Record<string, unknown> = { sub: "user-1", publicMetadata: { storeId: "123e4567-e89b-12d3-a456-426614174000", storeAdmin: true } };
jest.mock("@clerk/nextjs/server", () => ({ auth: () => Promise.resolve({ sessionClaims: mockClaims }) }));
// usuarioDeshabilitado lo consulta autorizarCanales (PATCH /api/ventas/[id] y
// POST /api/notas-credito exigen admin desde QA 2026-09-27): usuario habilitado.
const mockDeshabilitado = jest.fn().mockResolvedValue(false);
jest.mock("@/lib/usuario-habilitado", () => ({ usuarioDeshabilitado: (...a: unknown[]) => mockDeshabilitado(...a) }));

jest.mock("@/lib/supabase", () => ({
  createServiceClient: jest.fn(() => ({ from: mockFrom, rpc: mockRpc })),
}));
jest.mock("@/lib/contabilidad/generador-asientos", () => {
  const actual = jest.requireActual("@/lib/contabilidad/generador-asientos");
  return {
    ...actual,
    crearAsiento: jest.fn().mockResolvedValue("asiento-uuid"),
  };
});

function makeEmptyFrom() {
  const chain: Record<string, jest.Mock> = {
    select: jest.fn().mockReturnThis(),
    insert: jest.fn().mockReturnThis(),
    update: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    single: jest.fn().mockResolvedValue({ data: null, error: null }),
    order: jest.fn().mockResolvedValue({ data: [], error: null }),
    upsert: jest.fn().mockResolvedValue({ data: null, error: null }),
    limit: jest.fn().mockResolvedValue({ data: null, error: null }),
    gt: jest.fn().mockReturnThis(),
  };
  return jest.fn((_table: string) => chain);
}

function rpcSuccess(overrides?: Record<string, unknown>) {
  mockRpc.mockResolvedValue({
    data: {
      id: "nc1",
      numero_nc: "NC-20260416-ABC123D1",
      monto_total: 2000,
      costo_total: 0,
      venta_cliente_id: CLIENTE_ID,
      ...overrides,
    },
    error: null,
  });
}

function makeFromDevolucion(
  venta: unknown = null,
  ventaItems: unknown[] = [],
  saldo: unknown = null,
  fidel: unknown = null
) {
  const queries = { ventas: 0, venta_items: 0, notas_credito: 0, nc_items: 0, productos: 0, saldos: 0, fidel: 0, stock_movements: 0, updates: 0 };

  return jest.fn((table: string) => {
    const chain: Record<string, jest.Mock> = {
      select: jest.fn().mockReturnThis(),
      insert: jest.fn().mockReturnThis(),
      update: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({ data: null, error: null }),
      order: jest.fn().mockResolvedValue({ data: [], error: null }),
      upsert: jest.fn().mockResolvedValue({ data: null, error: null }),
      limit: jest.fn().mockResolvedValue({ data: null, error: null }),
      gt: jest.fn().mockReturnThis(),
    };

    if (table === "ventas") {
      queries.ventas++;
      chain.single.mockResolvedValue({ data: venta, error: venta ? null : new Error("Not found") });
      return chain;
    }
    if (table === "venta_items") {
      queries.venta_items++;
      chain.single.mockResolvedValue({ data: ventaItems[queries.venta_items - 1] ?? null, error: null });
      return chain;
    }
    if (table === "notas_credito") {
      queries.notas_credito++;
      if (queries.notas_credito === 1) {
        // POST insert
        chain.insert.mockReturnThis();
        chain.single.mockResolvedValue({
          data: { id: "nc1", numero_nc: "NC-20260416-ABC123D1" },
          error: null,
        });
      } else {
        // GET query
        chain.order.mockResolvedValue({ data: [], error: null });
      }
      return chain;
    }
    if (table === "nota_credito_items") {
      queries.nc_items++;
      chain.insert.mockResolvedValue({ error: null });
      return chain;
    }
    // Nota: ya no hay caso "productos" — la restitución de stock sin lotes
    // usa el RPC increment_stock (mockRpc, resuelve {data:null,error:null}
    // por defecto), no consulta la tabla productos directamente. Ver I-456.
    if (table === "stock_movements") {
      queries.stock_movements++;
      chain.insert.mockResolvedValue({ error: null });
      return chain;
    }
    if (table === "saldos_a_favor") {
      queries.saldos++;
      chain.single.mockResolvedValue({ data: saldo, error: saldo ? null : { message: "Not found", code: "PGRST116" } });
      chain.upsert.mockResolvedValue({ data: null, error: null });
      return chain;
    }
    if (table === "fidelizacion") {
      queries.fidel++;
      if (queries.fidel % 2 === 1) {
        // SELECT fidelización
        chain.single.mockResolvedValue({ data: fidel, error: fidel ? null : { message: "Not found", code: "PGRST116" } });
      } else {
        // UPDATE fidelización
        chain.eq.mockResolvedValue({ data: null, error: null });
      }
      return chain;
    }
    return chain;
  });
}

describe("POST /api/notas-credito", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetStoreId.mockResolvedValue({ userId: "u1", storeId: STORE_ID, systemAdmin: false });
    rpcSuccess();
    mockFrom.mockImplementation(makeEmptyFrom());
  });

  const NC_ID = "423e4567-e89b-12d3-a456-426614174003";
  const ITEM_ID2 = "623e4567-e89b-12d3-a456-426614174005";

  it("devolución parcial exitosa → crea NC y retorna numeroNc", async () => {
    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 2, restituirStock: true }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.notaCreditoId).toBe("nc1");
    expect(body.numeroNc).toMatch(/^NC-\d{8}-[A-Z0-9]{8}$/);
    expect(mockRpc).toHaveBeenCalledWith("crear_nota_credito_tx", expect.objectContaining({
      p_venta_id: VENTA_ID,
      p_tipo_reembolso: "reembolso_directo",
    }));
  });

  // I-836 — dueño de la NC (093): si la venta no tenía cliente, el cajero lo
  // registra y viaja como p_cliente_id; la RPC lo valida (PV009 → 400).
  it("I-836: clienteId del body viaja como p_cliente_id; sin él va null; PV009 de la RPC → 400", async () => {
    const { POST } = await import("@/app/api/notas-credito/route");
    const crear = (extra: object) => POST(new NextRequest("http://localhost/api/notas-credito", {
      method: "POST",
      body: JSON.stringify({ ventaId: VENTA_ID, items: [{ ventaItemId: NC_ID, cantidadDevuelta: 1 }], tipoReembolso: "saldo_a_favor", ...extra }),
    }));

    expect((await crear({ clienteId: CLIENTE_ID })).status).toBe(200);
    expect(mockRpc).toHaveBeenLastCalledWith("crear_nota_credito_tx", expect.objectContaining({ p_cliente_id: CLIENTE_ID }));

    expect((await crear({})).status).toBe(200);
    expect(mockRpc).toHaveBeenLastCalledWith("crear_nota_credito_tx", expect.objectContaining({ p_cliente_id: null }));

    mockRpc.mockResolvedValueOnce({ data: null, error: { code: "PV009", message: "La nota de crédito requiere un cliente: registre el cliente de la devolución" } });
    const res = await crear({});
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/requiere un cliente/);

    expect((await crear({ clienteId: "no-uuid" })).status).toBe(400);
  });

  // SEC-12 — REGRESIÓN (QA 2026-09-27): cualquier usuario de la tienda podía
  // crear NC por API. Regla del negocio: devoluciones solo storeAdmin/systemAdmin.
  describe("SEC-12: crear NC exige storeAdmin/systemAdmin", () => {
    const BODY = {
      ventaId: VENTA_ID,
      items: [{ ventaItemId: NC_ID, cantidadDevuelta: 1, restituirStock: true }],
      tipoReembolso: "saldo_a_favor",
    };
    const post = async () => {
      const { POST } = await import("@/app/api/notas-credito/route");
      return POST(new NextRequest("http://localhost/api/notas-credito", { method: "POST", body: JSON.stringify(BODY) }));
    };
    afterEach(() => {
      mockClaims = { sub: "user-1", publicMetadata: { storeId: "123e4567-e89b-12d3-a456-426614174000", storeAdmin: true } };
      mockDeshabilitado.mockResolvedValue(false);
    });

    it("SEC-12: storeWorker → 403 sin llamar a crear_nota_credito_tx", async () => {
      mockClaims = { sub: "user-1", publicMetadata: { storeId: "123e4567-e89b-12d3-a456-426614174000", storeWorker: true } };
      const res = await post();
      expect(res.status).toBe(403);
      expect(mockRpc).not.toHaveBeenCalled();
    });

    it("SEC-12: storeAdmin de otra tienda o usuario deshabilitado → 403", async () => {
      mockClaims = { sub: "user-1", publicMetadata: { storeId: "999e4567-e89b-12d3-a456-426614174999", storeAdmin: true } };
      expect((await post()).status).toBe(403);
      mockClaims = { sub: "user-1", publicMetadata: { storeId: "123e4567-e89b-12d3-a456-426614174000", storeAdmin: true } };
      mockDeshabilitado.mockResolvedValue(true);
      expect((await post()).status).toBe(403);
      expect(mockRpc).not.toHaveBeenCalled();
    });

    it("SEC-12: sin sesión → 401", async () => {
      mockGetStoreId.mockResolvedValueOnce(null);
      expect((await post()).status).toBe(401);
      expect(mockRpc).not.toHaveBeenCalled();
    });

    it("SEC-12: storeAdmin de la tienda → 200", async () => {
      const res = await post();
      expect(res.status).toBe(200);
      expect(mockRpc).toHaveBeenCalledWith("crear_nota_credito_tx", expect.objectContaining({ p_venta_id: VENTA_ID }));
    });
  });

  it("sin ventaId → 400", async () => {
    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({ items: [], tipoReembolso: "reembolso_directo" }),
      })
    );
    expect(res.status).toBe(400);
  });

  it("items vacío → 400", async () => {
    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({ ventaId: VENTA_ID, items: [], tipoReembolso: "reembolso_directo" }),
      })
    );
    expect(res.status).toBe(400);
  });

  // I-464 — MEJORA (ticket Trello 6a62eb3057bc5972b4ca8dcc): motivo sigue
  // opcional, pero si se ingresa algo debe alcanzar un mínimo de trazabilidad
  // real para auditoría/Libro Diario — un solo carácter no sirve.
  it("I-464: motivo con menos de 5 caracteres → 400", async () => {
    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 1 }],
          tipoReembolso: "reembolso_directo",
          motivo: "abc",
        }),
      })
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/al menos 5 caracteres/i);
  });

  // I-465
  it("I-465: motivo con exactamente 5 caracteres → aceptado", async () => {
    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 1 }],
          tipoReembolso: "reembolso_directo",
          motivo: "abcde",
        }),
      })
    );
    expect(res.status).toBe(200);
  });

  it("tipoReembolso inválido → 400", async () => {
    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 1 }],
          tipoReembolso: "invalido",
        }),
      })
    );
    expect(res.status).toBe(400);
  });

  it("venta no encontrada → 500", async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: "Venta no encontrada en esta tienda" } });

    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 1 }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toMatch(/no encontrada/i);
  });

  it("venta anulada → 500", async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: "No se puede devolver una venta anulada" } });

    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 1 }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toMatch(/anulada/i);
  });

  it("cantidad devuelta > cantidad original → 500", async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: "excede el disponible" } });

    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 5 }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );
    expect(res.status).toBe(500);
  });

  it("devolución con restituirStock=true → pasa restituir_stock al RPC", async () => {
    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 3, restituirStock: true }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );

    expect(res.status).toBe(200);
    expect(mockRpc).toHaveBeenCalledWith("crear_nota_credito_tx", expect.objectContaining({
      p_items: expect.arrayContaining([
        expect.objectContaining({ venta_item_id: NC_ID, cantidad_devuelta: 3, restituir_stock: true }),
      ]),
    }));
  });

  it("I-456 (actualizado): la atómica ahora es crear_nota_credito_tx, no llamadas separadas", async () => {
    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 4, restituirStock: true }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );

    expect(res.status).toBe(200);
    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledWith("crear_nota_credito_tx", expect.any(Object));
  });

  it("devolución sin restituirStock → envía restituir_stock: false al RPC", async () => {
    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 2, restituirStock: false }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );

    expect(res.status).toBe(200);
    expect(mockRpc).toHaveBeenCalledWith("crear_nota_credito_tx", expect.objectContaining({
      p_items: expect.arrayContaining([
        expect.objectContaining({ restituir_stock: false }),
      ]),
    }));
  });

  it("devolución saldo_a_favor → llama al RPC con tipo correcto", async () => {
    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 2, restituirStock: false }],
          tipoReembolso: "saldo_a_favor",
        }),
      })
    );

    expect(res.status).toBe(200);
    expect(mockRpc).toHaveBeenCalledWith("crear_nota_credito_tx", expect.objectContaining({
      p_tipo_reembolso: "saldo_a_favor",
    }));
  });

  it("devolución saldo_a_favor → 500 si el RPC falla", async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: "db error" } });

    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 1, restituirStock: false }],
          tipoReembolso: "saldo_a_favor",
        }),
      })
    );

    expect(res.status).toBe(500);
  });

  it("devolución parcial → pasa monto_total del RPC a la respuesta", async () => {
    rpcSuccess({ monto_total: 2000 });

    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 2, restituirStock: false }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.montoNc).toBe(2000);
  });

  it("I-109: descuento 10% → monto NC del RPC se refleja en respuesta", async () => {
    rpcSuccess({ monto_total: 1800 });

    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 2, restituirStock: true }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.montoNc).toBe(1800);
  });

  it("I-110: descuento 0% → monto NC del RPC se refleja en respuesta", async () => {
    rpcSuccess({ monto_total: 3000 });

    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 3, restituirStock: true }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.montoNc).toBe(3000);
  });

  it("múltiples items → llama RPC con array de items", async () => {
    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [
            { ventaItemId: NC_ID, cantidadDevuelta: 2 },
            { ventaItemId: ITEM_ID2, cantidadDevuelta: 1 },
          ],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );

    expect(res.status).toBe(200);
    expect(mockRpc).toHaveBeenCalledWith("crear_nota_credito_tx", expect.objectContaining({
      p_items: expect.arrayContaining([
        expect.objectContaining({ venta_item_id: NC_ID, cantidad_devuelta: 2 }),
        expect.objectContaining({ venta_item_id: ITEM_ID2, cantidad_devuelta: 1 }),
      ]),
    }));
  });

  // I-NCC-INT-01 a I-NCC-INT-03: REGRESIÓN — la devolución con NC debía
  // revertir solo el ingreso (lineasNotaCredito) y nunca el COGS, a
  // diferencia de la anulación de venta que sí revierte ambos. Ver AGENTS.md
  // (ticket Trello 6a5c650d...) y crearAsiento mockeado arriba para poder
  // inspeccionar los asientos disparados por el bloque fire-and-forget.
  it("I-NCC-INT-01: costo_total > 0 del RPC → crea reverso de COGS", async () => {
    rpcSuccess({ costo_total: 1500, venta_cliente_id: CLIENTE_ID });

    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 3, restituirStock: true }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );
    expect(res.status).toBe(200);
    await flushPromises();

    expect(crearAsiento).toHaveBeenCalledTimes(2);

    const cogsCall = (crearAsiento as jest.Mock).mock.calls[1][0];
    const lineaCogs = cogsCall.lineas.find(
      (l: { cuentaCodigo: string }) => l.cuentaCodigo === CUENTAS.COGS.codigo
    );
    const lineaInv = cogsCall.lineas.find(
      (l: { cuentaCodigo: string }) => l.cuentaCodigo === CUENTAS.INVENTARIO.codigo
    );
    expect(lineaCogs).toBeDefined();
    expect(lineaCogs.debito).toBe(0);
    expect(lineaCogs.credito).toBe(netoDesdeBruto(1500));
    expect(lineaInv.debito).toBe(netoDesdeBruto(1500));
    expect(lineaInv.credito).toBe(0);
  });

  // I-492: REGRESIÓN — mismo patrón que I-491 (ticket Trello
  // 6a77e779358cdccca29dc3e3): el asiento NC y su reverso de COGS son dos
  // crearAsiento() secuenciales dentro del mismo callback. Antes de este fix
  // vivían en un IIFE fire-and-forget sin after()/waitUntil, que en
  // serverless podía quedar congelado a mitad de ejecución y dejar la NC con
  // el asiento de devolución pero sin el reverso de COGS. Ahora el bloque se
  // agenda con after(), que garantiza que la plataforma espere a que ambos
  // asientos se creen tras responder.
  it("I-492: REGRESIÓN — NC con costo agenda el asiento contable vía after() y crea ambos asientos", async () => {
    rpcSuccess({ costo_total: 1500, venta_cliente_id: CLIENTE_ID });

    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 3, restituirStock: true }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );
    expect(res.status).toBe(200);
    await flushPromises();

    expect(after).toHaveBeenCalledTimes(1);
    expect(crearAsiento).toHaveBeenCalledTimes(2);
  });

  it("I-NCC-INT-02: costo_total = 0 del RPC (restituirStock=false) → NO crea reverso de COGS", async () => {
    rpcSuccess({ costo_total: 0, venta_cliente_id: CLIENTE_ID });

    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 3, restituirStock: false }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );
    expect(res.status).toBe(200);
    await flushPromises();

    expect(crearAsiento).toHaveBeenCalledTimes(1);
  });

  it("I-NCC-INT-03: costo_total = 0 del RPC (sin costo) → NO crea reverso de COGS", async () => {
    rpcSuccess({ costo_total: 0, venta_cliente_id: CLIENTE_ID });

    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 3, restituirStock: true }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );
    expect(res.status).toBe(200);
    await flushPromises();
    expect(crearAsiento).toHaveBeenCalledTimes(1);
  });

  it("sin auth → 401", async () => {
    mockGetStoreId.mockResolvedValue(null);

    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 1 }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );
    expect(res.status).toBe(401);
  });

  it("overreturn bloqueado por devoluciones previas → 500 del RPC", async () => {
    const ITEM_ID = "a23e4567-e89b-12d3-a456-426614174aaa";
    mockRpc.mockResolvedValue({ data: null, error: { message: "excede el disponible" } });

    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: ITEM_ID, cantidadDevuelta: 2 }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );

    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toMatch(/excede|disponible/i);
  });

  it("devolución dentro del disponible considerando previas → 200", async () => {
    const ITEM_ID = "a23e4567-e89b-12d3-a456-426614174aaa";

    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: ITEM_ID, cantidadDevuelta: 1, restituirStock: false }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
  });

  // SEC-01/02: IDOR — ahora validado dentro de crear_nota_credito_tx
  // (la función recibe store_id y venta_id, y la BD verifica ownership
  // mediante WHERE store_id = p_store_id en ventas y venta_items.venta_id).
  // La ruta NO hace consultas directas a venta_items desde JS.
  it("SEC-01: ventaItemId que no pertenece al ventaId → 500 del RPC", async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: "no pertenece a la venta" } });

    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: "f00e4567-e89b-12d3-a456-426614174f00", cantidadDevuelta: 1 }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );

    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toMatch(/pertenece/i);
  });

  it("SEC-02: ventaItemId de otra venta → 500 del RPC", async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: "no pertenece a la venta" } });

    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: "888e4567-e89b-12d3-a456-426614174888", cantidadDevuelta: 1 }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );

    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toMatch(/pertenece/i);
  });

  // SEC-03 actualizado: la validación de ownership se delega a la función
  // crear_nota_credito_tx (p_store_id + venta_id filtran en la BD).
  it("SEC-03: el RPC crear_nota_credito_tx recibe store_id para filtrar ownership", async () => {
    const { POST } = await import("@/app/api/notas-credito/route");
    await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 1, restituirStock: false }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );

    expect(mockRpc).toHaveBeenCalledWith("crear_nota_credito_tx", expect.objectContaining({
      p_store_id: STORE_ID,
      p_venta_id: VENTA_ID,
    }));
  });

  // I-485: REGRESIÓN (ticket Trello 6a76cc3f6fc812dda0a2ce43) — el error del
  // RPC por fallo de restitución de stock (SQLSTATE 42703 "record "v_item" has
  // no field "item"") debe llegar al cliente con el mensaje del RPC, no
  // perderse. El fix de la causa raíz es la migración 070 (jsonb_to_recordset
  // en el loop de restitución); este test protege el contrato de propagación
  // del error 500 + mensaje al frontend para que el modal lo muestre.
  it("I-485: fallo del RPC por restitución de stock → 500 con el mensaje del RPC", async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { message: 'record "v_item" has no field "item"' },
    });

    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 1, restituirStock: true }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );

    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toContain('record "v_item" has no field "item"');
  });

  // I-509: REGRESIÓN (ticket Trello 6a77e9d5cc6b547f60e1799b) — el ajuste de
  // fidelización por devolución (total_historico Y frecuencia_compras) vive
  // DENTRO del RPC atómico crear_nota_credito_tx, nunca en la ruta. Moverlo a
  // JS (SELECT+UPDATE secuenciales) rompería la atomicidad: dos requests
  // concurrentes podrían leer el mismo valor previo y duplicar/perder efectos
  // (mismo anti-patrón documentado en AGENTS.md §23.6 para saldos_a_favor).
  // La ruta debe seguir siendo un wrapper delgado: una sola llamada RPC y CERO
  // consultas a la tabla fidelizacion. La lógica real de frecuencia (decrecer
  // al completar el retorno total) se verifica contra el sistema real (migración
  // 071), no es observable vía el mock del RPC.
  it("I-509: la actualización de fidelización se delega al RPC — la ruta no toca la tabla fidelizacion", async () => {
    const tablasConsultadas: string[] = [];
    mockFrom.mockImplementation((table: string) => {
      tablasConsultadas.push(table);
      return makeEmptyFrom()(table);
    });

    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: NC_ID, cantidadDevuelta: 2, restituirStock: true }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );

    expect(res.status).toBe(200);
    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledWith("crear_nota_credito_tx", expect.objectContaining({
      p_store_id: STORE_ID,
      p_venta_id: VENTA_ID,
    }));
    expect(tablasConsultadas).not.toContain("fidelizacion");
    expect(tablasConsultadas).not.toContain("notas_credito");
  });
});

describe("GET /api/notas-credito", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetStoreId.mockResolvedValue({ userId: "u1", storeId: STORE_ID, systemAdmin: false });
    mockFrom.mockImplementation(makeFromDevolucion());
  });

  it("sin ventaId → 400", async () => {
    const { GET } = await import("@/app/api/notas-credito/route");
    const res = await GET(new NextRequest("http://localhost/api/notas-credito"));
    expect(res.status).toBe(400);
  });

  it("ventaId válido → retorna notas ordenadas", async () => {
    const { GET } = await import("@/app/api/notas-credito/route");
    const res = await GET(new NextRequest(`http://localhost/api/notas-credito?ventaId=${VENTA_ID}`));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.data)).toBe(true);
  });

  it("sin auth → 401", async () => {
    mockGetStoreId.mockResolvedValue(null);

    const { GET } = await import("@/app/api/notas-credito/route");
    const res = await GET(new NextRequest(`http://localhost/api/notas-credito?ventaId=${VENTA_ID}`));
    expect(res.status).toBe(401);
  });

  // I-755 — REGRESIÓN: `new Date(fecha_vencimiento) < new Date()` toma la
  // fecha como medianoche UTC: la NC dejaba de servir a las ~21:00 de Chile
  // del día ANTERIOR a su vencimiento. El vencimiento es el último día válido
  // (mismo criterio que crear_venta_tx: fecha_vencimiento >= hoy).
  it("I-755: NC lookup — válida todo su último día (hora de Chile) y vencida desde el día siguiente", async () => {
    const nc = { id: "nc-1", store_id: STORE_ID, numero_nc: "NC-1", monto_total: 5000, fecha_vencimiento: "2026-10-22", estado: "activa", tipo_reembolso: "saldo_a_favor", cliente_id: CLIENTE_ID };
    const ncChain = {
      select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({ data: nc, error: null }),
      maybeSingle: jest.fn().mockResolvedValue({ data: { saldo_disponible: 5000 }, error: null }), // saldo del dueño
    };
    mockFrom.mockReturnValue(ncChain);
    const { GET } = await import("@/app/api/notas-credito/route");
    const consultar = () => GET(new NextRequest(`http://localhost/api/notas-credito?numero_nc=NC-1&clienteId=${CLIENTE_ID}`));
    const doNotFake = ["nextTick", "setImmediate", "queueMicrotask"] as const;
    try {
      jest.useFakeTimers({ doNotFake: [...doNotFake], now: new Date("2026-10-22T01:30:00Z") }); // 21-10 22:30 Chile
      expect((await consultar()).status).toBe(200);
      jest.setSystemTime(new Date("2026-10-23T01:30:00Z")); // 22-10 22:30 Chile (último día)
      expect((await consultar()).status).toBe(200);
      jest.setSystemTime(new Date("2026-10-23T03:30:00Z")); // 23-10 00:30 Chile
      expect((await consultar()).status).toBe(410);
    } finally {
      jest.useRealTimers();
    }
  });
});

// Búsqueda de NC por código para pagar en el POS (pago mixto, D7/D8 de
// docs/plan_pago_mixto.md).
describe("GET /api/notas-credito?numero_nc — NC como medio de pago", () => {
  const OTRO_CLIENTE = "923e4567-e89b-12d3-a456-426614174099";
  const ncBase = { id: "nc-1", store_id: STORE_ID, numero_nc: "NC-1", monto_total: 5000, fecha_vencimiento: null, estado: "activa", tipo_reembolso: "saldo_a_favor", cliente_id: CLIENTE_ID };
  let saldoEqs: unknown[][] = [];

  function mockTablas(nc: object, saldo: number | null) {
    saldoEqs = [];
    mockFrom.mockImplementation((tabla: string) => {
      const c = { select: jest.fn().mockReturnThis(), eq: jest.fn(), single: jest.fn(), maybeSingle: jest.fn() };
      c.eq.mockImplementation((...a: unknown[]) => { if (tabla === "saldos_a_favor") saldoEqs.push(a); return c; });
      if (tabla === "notas_credito") c.single.mockResolvedValue({ data: nc, error: null });
      if (tabla === "saldos_a_favor") c.maybeSingle.mockResolvedValue({ data: saldo === null ? null : { saldo_disponible: saldo }, error: null });
      return c;
    });
  }
  const consultar = async (clienteId: string | null = CLIENTE_ID) => {
    const { GET } = await import("@/app/api/notas-credito/route");
    const q = clienteId ? `&clienteId=${clienteId}` : "";
    return GET(new NextRequest(`http://localhost/api/notas-credito?numero_nc=NC-1${q}`));
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetStoreId.mockResolvedValue({ userId: "u1", storeId: STORE_ID, systemAdmin: false });
  });

  it("I-802: NC con reembolso directo → 409 (el dinero ya se devolvió; usarla cobraría dos veces)", async () => {
    mockTablas({ ...ncBase, tipo_reembolso: "reembolso_directo" }, 5000);
    const res = await consultar();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/reembolsó directamente/);
  });

  it("I-803: monto_disponible = mín(monto de la NC, saldo a favor de su DUEÑO); sin saldo → 409", async () => {
    mockTablas(ncBase, 3200);
    let res = await consultar();
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual(expect.objectContaining({ id: "nc-1", monto_total: 5000, monto_disponible: 3200 }));
    expect(saldoEqs).toContainEqual(["cliente_id", CLIENTE_ID]);
    expect(saldoEqs).toContainEqual(["store_id", STORE_ID]);

    mockTablas(ncBase, 0);
    res = await consultar();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/ya fue utilizado/);
  });

  it("I-835: solo el dueño usa la NC — sin cliente en la venta → 400; de otro cliente → 409; NC sin dueño → 409", async () => {
    mockTablas(ncBase, 5000);
    let res = await consultar(null);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/solo la puede usar su dueño/);

    res = await consultar(OTRO_CLIENTE);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/pertenece a otro cliente/);

    mockTablas({ ...ncBase, cliente_id: null }, 5000);
    res = await consultar();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/no tiene cliente asignado/);
  });

  it("I-804: la respuesta no expone store_id, venta_id ni cliente_id de la NC (solo lo que el POS necesita)", async () => {
    mockTablas(ncBase, 5000);
    const body = await (await consultar()).json();
    expect(Object.keys(body.data).sort()).toEqual(["estado", "fecha_vencimiento", "id", "monto_disponible", "monto_total", "numero_nc"]);
  });
});

describe("GET /api/saldos-a-favor", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetStoreId.mockResolvedValue({ userId: "u1", storeId: STORE_ID, systemAdmin: false });
  });

  it("sin clienteId → 400", async () => {
    const { GET } = await import("@/app/api/saldos-a-favor/route");
    const res = await GET(new NextRequest("http://localhost/api/saldos-a-favor"));
    expect(res.status).toBe(400);
  });

  it("cliente sin saldo → retorna 0", async () => {
    mockFrom.mockImplementation(makeFromDevolucion(null, [], null));

    const { GET } = await import("@/app/api/saldos-a-favor/route");
    const res = await GET(new NextRequest(`http://localhost/api/saldos-a-favor?clienteId=${CLIENTE_ID}`));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.saldo_disponible).toBe(0);
  });

  it("cliente con saldo → retorna saldo_disponible", async () => {
    mockFrom.mockImplementation(makeFromDevolucion(null, [], { saldo_disponible: 5000 }));

    const { GET } = await import("@/app/api/saldos-a-favor/route");
    const res = await GET(new NextRequest(`http://localhost/api/saldos-a-favor?clienteId=${CLIENTE_ID}`));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.saldo_disponible).toBe(5000);
  });

  it("sin auth → 401", async () => {
    mockGetStoreId.mockResolvedValue(null);

    const { GET } = await import("@/app/api/saldos-a-favor/route");
    const res = await GET(new NextRequest(`http://localhost/api/saldos-a-favor?clienteId=${CLIENTE_ID}`));
    expect(res.status).toBe(401);
  });
});

// ── Fase 1b — devolución de granel (migración 078, G7) ─────────────────────
// Las líneas granel se devuelven en kg (3 decimales = gramos exactos). La
// regla "por unidad = entera" vive en crear_nota_credito_tx (conoce el tipo
// de línea); aquí se prueba el contrato de la ruta. La restitución real de
// gramos al saco se verifica con docs/canales-stock/stock_canales_fase1b_verificacion.sql.
describe("POST /api/notas-credito — granel (I-596..I-598)", () => {
  const ITEM_GRANEL = "723e4567-e89b-12d3-a456-426614174007";

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetStoreId.mockResolvedValue({ userId: "u1", storeId: STORE_ID, systemAdmin: false });
    rpcSuccess();
    mockFrom.mockImplementation(makeEmptyFrom());
  });

  // VGV-I-13 — la misma línea dos veces devolvía el doble (la RPC también lo
  // rechaza: VGV-SQL-09).
  it("VGV-I-13 (seguridad): la misma línea repetida (aun con otra capitalización) → 400 sin RPC", async () => {
    const id = "abcdef12-e89b-42d3-a456-426614174000";
    const { POST } = await import("@/app/api/notas-credito/route");
    const res = await POST(new NextRequest("http://localhost/api/notas-credito", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ventaId: "123e4567-e89b-42d3-a456-426614174999",
        items: [{ ventaItemId: id, cantidadDevuelta: 1 }, { ventaItemId: id.toUpperCase(), cantidadDevuelta: 1 }],
        tipoReembolso: "saldo_a_favor",
      }),
    }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/repetido en la devolución/);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  async function postNc(cantidadDevuelta: unknown) {
    const { POST } = await import("@/app/api/notas-credito/route");
    return POST(
      new NextRequest("http://localhost/api/notas-credito", {
        method: "POST",
        body: JSON.stringify({
          ventaId: VENTA_ID,
          items: [{ ventaItemId: ITEM_GRANEL, cantidadDevuelta, restituirStock: true }],
          tipoReembolso: "reembolso_directo",
        }),
      })
    );
  }

  // I-596 — 0.4 kg (400 g) de una línea granel llega al RPC tal cual.
  it("I-596: cantidad en kg con decimales (0.4) se acepta y viaja al RPC", async () => {
    const res = await postNc(0.4);
    expect(res.status).toBe(200);
    expect(mockRpc).toHaveBeenCalledWith("crear_nota_credito_tx", expect.objectContaining({
      p_items: [{ venta_item_id: ITEM_GRANEL, cantidad_devuelta: 0.4, restituir_stock: true }],
    }));
  });

  // I-597 — más de 3 decimales (fracción de gramo) → 400 sin tocar la BD.
  it.each([0.0005, 1.2345, 0, -1])("I-597: cantidadDevuelta %p → 400 sin llamar al RPC", async (cantidad) => {
    const res = await postNc(cantidad);
    expect(res.status).toBe(400);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  // I-598 — la BD rechaza una fracción en una línea por unidad: es error del
  // cliente (400), no del servidor (500).
  it("I-598: 'Cantidad inválida' de la BD → 400 con el mensaje", async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: "Cantidad inválida para devolver: 0.5 (debe ser entera)" } });
    const res = await postNc(0.5);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/debe ser entera/);
  });
});
