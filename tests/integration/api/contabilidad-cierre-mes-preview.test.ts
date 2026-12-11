import { NextRequest } from "next/server";

const mockAuth = jest.fn();

jest.mock("@/lib/auth");
jest.mock("@/lib/supabase");
jest.mock("@clerk/nextjs/server", () => ({ auth: mockAuth }));

import * as authModule from "@/lib/auth";
import * as supabaseModule from "@/lib/supabase";
import { GET } from "@/app/api/contabilidad/cierre-mes/preview/route";
import { netoDesdeBruto } from "@/lib/tax";

const STORE_ID = "store-uuid-preview";

/**
 * Creates a Supabase chain mock supporting .select(), .eq(), .gte(), .lte(), .in()
 */
function createChain(resolveValue: object) {
  const chain: Record<string, jest.Mock> & { then?: (resolve: (v: unknown) => unknown) => unknown } = {
    select: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    neq: jest.fn().mockReturnThis(),
    gte: jest.fn().mockReturnThis(),
    lte: jest.fn().mockReturnThis(),
    in: jest.fn().mockReturnThis(),
    ilike: jest.fn().mockReturnThis(),
    lt: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnThis(),
    range: jest.fn().mockReturnThis(),
  };
  chain.then = (resolve: (v: unknown) => unknown) => resolve(resolveValue);
  return chain;
}

function makeRequest(url: string): NextRequest {
  return new NextRequest(url, { method: "GET" });
}

describe("GET /api/contabilidad/cierre-mes/preview", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (authModule.getStoreId as jest.Mock).mockResolvedValue({
      storeId: STORE_ID,
      userId: "user-preview-001",
    });
    mockAuth.mockResolvedValue({
      sessionClaims: { publicMetadata: { storeAdmin: true, storeId: STORE_ID } },
    });
  });

  describe("autenticación", () => {
    it("I-340: retorna 401 cuando no hay sesión", async () => {
      (authModule.getStoreId as jest.Mock).mockResolvedValue(null);
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn().mockReturnValue(createChain({ data: [], error: null })),
      });

      const res = await GET(makeRequest("http://localhost/api/contabilidad/cierre-mes/preview?mes=4&año=2026"));

      expect(res.status).toBe(401);
    });

    // I-351: REGRESIÓN — preview expone COGS y balance del período; sin
    // requireStoreAdmin, cualquier storeWorker autenticado podía leerlo.
    it("I-351: REGRESIÓN — retorna 403 cuando el usuario autenticado no es storeAdmin ni systemAdmin", async () => {
      mockAuth.mockResolvedValue({
        sessionClaims: { publicMetadata: { storeWorker: true, storeId: STORE_ID } },
      });
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn().mockReturnValue(createChain({ data: [], error: null })),
      });

      const res = await GET(makeRequest("http://localhost/api/contabilidad/cierre-mes/preview?mes=4&año=2026"));

      expect(res.status).toBe(403);
    });
  });

  describe("validación de parámetros", () => {
    it("I-341: retorna 400 cuando falta mes", async () => {
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn().mockReturnValue(createChain({ data: [], error: null })),
      });

      const res = await GET(makeRequest("http://localhost/api/contabilidad/cierre-mes/preview?año=2026"));

      expect(res.status).toBe(400);
    });

    it("I-341: retorna 400 cuando falta año", async () => {
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn().mockReturnValue(createChain({ data: [], error: null })),
      });

      const res = await GET(makeRequest("http://localhost/api/contabilidad/cierre-mes/preview?mes=4"));

      expect(res.status).toBe(400);
    });

    it("I-341: retorna 400 cuando mes está fuera de rango", async () => {
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn().mockReturnValue(createChain({ data: [], error: null })),
      });

      const res = await GET(makeRequest("http://localhost/api/contabilidad/cierre-mes/preview?mes=13&año=2026"));

      expect(res.status).toBe(400);
    });
  });

  describe("preview sin COGS", () => {
    it("I-342: retorna preview con datos del período sin crear asientos", async () => {
      let callCount = 0;
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn(() => {
          callCount++;
          if (callCount === 1) return createChain({ data: [], error: null }); // check cierre
          return createChain({
            data: [
              { id: "e1", total_debito: 11900, total_credito: 11900 },
              { id: "e2", total_debito: 5950, total_credito: 5950 },
            ],
            error: null,
          }); // entries
        }),
      });

      const res = await GET(makeRequest(
        "http://localhost/api/contabilidad/cierre-mes/preview?mes=4&año=2026&calcular_costo_venta=false"
      ));

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.periodo).toBe("2026-04");
      expect(body.numero_asientos).toBe(2);
      expect(body.cogs_estimado).toBe(0);
      expect(body.ya_tiene_cierre).toBe(false);
      expect(body.asientos_cierre_count).toBe(0);
      expect(body.balanceado).toBe(true);
    });

    it("I-344: reporta ya_tiene_cierre=true cuando el período ya está cerrado", async () => {
      let callCount = 0;
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn(() => {
          callCount++;
          if (callCount === 1) return createChain({ data: [{ id: "existing-cierre" }], error: null });
          return createChain({ data: [], error: null });
        }),
      });

      const res = await GET(makeRequest(
        "http://localhost/api/contabilidad/cierre-mes/preview?mes=4&año=2026"
      ));

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.ya_tiene_cierre).toBe(true);
    });

    it("I-352: detecta período desbalanceado", async () => {
      let callCount = 0;
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn(() => {
          callCount++;
          if (callCount === 1) return createChain({ data: [], error: null });
          return createChain({
            data: [{ id: "e1", total_debito: 10000, total_credito: 9000 }],
            error: null,
          });
        }),
      });

      const res = await GET(makeRequest(
        "http://localhost/api/contabilidad/cierre-mes/preview?mes=4&año=2026&calcular_costo_venta=false"
      ));

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.balanceado).toBe(false);
    });
  });

  describe("preview con COGS", () => {
    it("I-343: calcula cogs_estimado desde las ventas activas del período (productos.costo) menos devoluciones", async () => {
      let callCount = 0;
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn(() => {
          callCount++;
          if (callCount === 1) return createChain({ data: [], error: null }); // check cierre
          if (callCount === 2) return createChain({
            data: [{ id: "e1", total_debito: 11900, total_credito: 11900 }],
            error: null,
          }); // entries
          if (callCount === 3) return createChain({
            data: [{ id: "v1" }, { id: "v2" }],
            error: null,
          }); // ventas activas
          if (callCount === 4) return createChain({ data: [], error: null }); // asientos COGS existentes (ninguna venta tiene el suyo — gap = v1,v2)
          if (callCount === 5) return createChain({
            data: [
              { id: "i1", cantidad: 2, productos: { costo: 2500 } },
              { id: "i2", cantidad: 1, productos: { costo: 3000 } },
            ],
            error: null,
          }); // venta_items con costo (de las ventas sin COGS)
          return createChain({
            data: [
              { cantidad_devuelta: 1, restituir_stock: true, productos: { costo: 2500 }, venta_items: { es_granel: false } },
            ],
            error: null,
          }); // devoluciones restituidas
        }),
      });

      const res = await GET(makeRequest(
        "http://localhost/api/contabilidad/cierre-mes/preview?mes=4&año=2026&calcular_costo_venta=true"
      ));

      expect(res.status).toBe(200);
      const body = await res.json();
      // (2×2500 + 1×3000) − 1×2500 = 5500
      expect(body.cogs_estimado).toBe(netoDesdeBruto(5500));
      expect(body.asientos_cierre_count).toBe(1);
    });

    it("I-353: reporta cogs_estimado=0 cuando no hay ventas activas en el período", async () => {
      let callCount = 0;
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn(() => {
          callCount++;
          if (callCount === 1) return createChain({ data: [], error: null }); // check cierre
          if (callCount === 2) return createChain({ data: [], error: null }); // entries
          return createChain({ data: [], error: null }); // ventas (vacío)
        }),
      });

      const res = await GET(makeRequest(
        "http://localhost/api/contabilidad/cierre-mes/preview?mes=4&año=2026&calcular_costo_venta=true"
      ));

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.cogs_estimado).toBe(0);
      expect(body.asientos_cierre_count).toBe(0);
    });

    it("I-357: excluye ventas anuladas y ventas cuyas devoluciones cubren todo el COGS", async () => {
      let callCount = 0;
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn(() => {
          callCount++;
          if (callCount === 1) return createChain({ data: [], error: null }); // check cierre
          if (callCount === 2) return createChain({ data: [], error: null }); // entries
          if (callCount === 3) return createChain({
            data: [{ id: "v1" }],
            error: null,
          }); // ventas activas (anulada excluida por el query .neq)
          if (callCount === 4) return createChain({ data: [], error: null }); // asientos COGS existentes (v1 sin COGS — gap)
          if (callCount === 5) return createChain({
            data: [{ id: "i1", cantidad: 3, productos: { costo: 2000 } }],
            error: null,
          }); // venta_items
          return createChain({
            data: [
              { cantidad_devuelta: 3, restituir_stock: true, productos: { costo: 2000 }, venta_items: { es_granel: false } },
            ],
            error: null,
          }); // devolución total restituida
        }),
      });

      const res = await GET(makeRequest(
        "http://localhost/api/contabilidad/cierre-mes/preview?mes=4&año=2026&calcular_costo_venta=true"
      ));

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.cogs_estimado).toBe(0);
      expect(body.asientos_cierre_count).toBe(0);
    });

    // I-490: REGRESIÓN — el sistema es de inventario PERPETUO (cada venta
    // genera su propio asiento COGS en POST /api/ventas). Cierre de Mes debe
    // excluir del cogs_estimado toda venta que YA tenga su asiento COGS,
    // igual que /api/contabilidad/backfill — de lo contrario duplica el
    // costo ya contabilizado (ver ticket Trello 6a77ec78ad60d990e448439e:
    // asiento 230 dupicó $65.000 de COGS ya registrado por ventas
    // individuales). Este test protege específicamente el caso "gap
    // parcial": dos ventas activas, una YA tiene su asiento COGS (debe
    // excluirse) y la otra no (debe incluirse).
    it("I-490: REGRESIÓN — excluye del cogs_estimado las ventas que ya tienen su propio asiento COGS (gap parcial)", async () => {
      let callCount = 0;
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn(() => {
          callCount++;
          if (callCount === 1) return createChain({ data: [], error: null }); // check cierre
          if (callCount === 2) return createChain({
            data: [{ id: "e1", total_debito: 11900, total_credito: 11900 }],
            error: null,
          }); // entries
          if (callCount === 3) return createChain({
            data: [{ id: "v1" }, { id: "v2" }],
            error: null,
          }); // ventas activas: v1 (ya tiene COGS) y v2 (sin COGS)
          if (callCount === 4) return createChain({
            data: [{ referencia_id: "v1" }],
            error: null,
          }); // asientos COGS existentes → solo v1; gap = v2
          if (callCount === 5) return createChain({
            data: [{ id: "i2", cantidad: 1, productos: { costo: 4000 } }],
            error: null,
          }); // venta_items → SOLO de v2 (v1 no debe consultarse)
          return createChain({ data: [], error: null }); // devoluciones
        }),
      });

      const res = await GET(makeRequest(
        "http://localhost/api/contabilidad/cierre-mes/preview?mes=4&año=2026&calcular_costo_venta=true"
      ));

      expect(res.status).toBe(200);
      const body = await res.json();
      // Si v1 se incluyera indebidamente el resultado sería mayor a 4000
      // (duplicando su COGS ya contabilizado); el valor correcto es SOLO
      // el costo de v2.
      expect(body.cogs_estimado).toBe(netoDesdeBruto(4000));
      expect(body.asientos_cierre_count).toBe(1);
    });

    it("I-490: REGRESIÓN — cogs_estimado=0 cuando TODAS las ventas activas ya tienen su asiento COGS (gap nulo)", async () => {
      let callCount = 0;
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn(() => {
          callCount++;
          if (callCount === 1) return createChain({ data: [], error: null }); // check cierre
          if (callCount === 2) return createChain({
            data: [{ id: "e1", total_debito: 11900, total_credito: 11900 }],
            error: null,
          }); // entries
          if (callCount === 3) return createChain({
            data: [{ id: "v1" }],
            error: null,
          }); // ventas activas: v1 (ya tiene COGS)
          if (callCount === 4) return createChain({
            data: [{ referencia_id: "v1" }],
            error: null,
          }); // asientos COGS existentes → v1 cubierta, gap vacío
          // No debe llegar a consultar venta_items: si lo hiciera con este
          // mock devolvería [] igualmente, pero el aserto de abajo confirma
          // que ninguna venta con COGS ya contabilizado aporta al total.
          return createChain({ data: [], error: null });
        }),
      });

      const res = await GET(makeRequest(
        "http://localhost/api/contabilidad/cierre-mes/preview?mes=4&año=2026&calcular_costo_venta=true"
      ));

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.cogs_estimado).toBe(0);
      expect(body.asientos_cierre_count).toBe(0);
    });
  });

  describe("preview no produce efectos secundarios", () => {
    it("I-345: NO llama a crearAsiento ni inserta en cierre_mes_backups", async () => {
      let callCount = 0;
      const fromMock = jest.fn(() => {
        callCount++;
        if (callCount === 1) return createChain({ data: [], error: null });
        if (callCount === 2) return createChain({
          data: [{ id: "e1", total_debito: 100, total_credito: 100 }],
          error: null,
        });
        if (callCount === 3) return createChain({ data: [], error: null });
        return createChain({ data: [], error: null });
      });

      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: fromMock,
      });

      const res = await GET(makeRequest(
        "http://localhost/api/contabilidad/cierre-mes/preview?mes=4&año=2026&calcular_costo_venta=true"
      ));

      expect(res.status).toBe(200);

      // Verify only SELECT queries were called (no INSERT/UPDATE/DELETE)
      const insertCalls = fromMock.mock.calls.filter((c: string[]) => c[0] === "cierre_mes_backups");
      expect(insertCalls).toHaveLength(0);
    });
  });

  describe("fechas correctas por mes", () => {
    it("I-354: calcula febrero bisiesto (2024)", async () => {
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn(() => createChain({ data: [], error: null })),
      });

      const res = await GET(makeRequest(
        "http://localhost/api/contabilidad/cierre-mes/preview?mes=2&año=2024"
      ));

      const body = await res.json();
      expect(body.desde).toBe("2024-02-01");
      expect(body.hasta).toBe("2024-02-29");
    });

    it("I-355: calcula febrero no bisiesto (2026)", async () => {
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn(() => createChain({ data: [], error: null })),
      });

      const res = await GET(makeRequest(
        "http://localhost/api/contabilidad/cierre-mes/preview?mes=2&año=2026"
      ));

      const body = await res.json();
      expect(body.desde).toBe("2026-02-01");
      expect(body.hasta).toBe("2026-02-28");
    });
  });
});
