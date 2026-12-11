import { GET, POST } from "@/app/api/ordenes-compra/route";
import { GET as GET_BY_ID, PATCH } from "@/app/api/ordenes-compra/[id]/route";
import { NextRequest, after } from "next/server";

jest.mock("next/server", () => ({
  ...jest.requireActual("next/server"),
  // after() requiere request scope real (lanza fuera de él); aquí corre el
  // callback al instante para poder verificar el asiento post-response.
  after: jest.fn((cb: () => void) => cb()),
}));

jest.mock("@/lib/auth");
jest.mock("@/lib/supabase");
jest.mock("@/lib/contabilidad/generador-asientos");
jest.mock("@/lib/audit", () => ({
  withErrorLogging: (handler: unknown) => handler,
  logAudit: jest.fn().mockResolvedValue(undefined),
  getRequestMetadata: jest.fn(() => ({ ipAddress: "127.0.0.1", userAgent: "test" })),
}));
jest.mock("@/lib/email");

import * as authModule from "@/lib/auth";
import * as supabaseModule from "@/lib/supabase";
import * as auditModule from "@/lib/audit";
import * as asientosModule from "@/lib/contabilidad/generador-asientos";
import * as emailModule from "@/lib/email";

// ── Helpers de la prevalidación de recepción (Fase 1, migración 076) ──────
// La recepción ahora lee productos (tenant + stock + vencimiento) y
// lotes_producto (activos) ANTES de escribir. Estos chains son "thenables":
// cualquier combinación de select/eq/in/single se resuelve según si se usó
// .in() (consulta de prevalidación → lista) o no (lookup por id → objeto /
// conteo de lotes).
type ProdPrevalidacion = { id: string; nombre: string; stock: number; fecha_vencimiento: string | null };

function thenableChain(resolver: (usoIn: boolean) => unknown) {
  let usoIn = false;
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "single", "insert"]) c[m] = jest.fn(() => c);
  c.in = jest.fn(() => { usoIn = true; return c; });
  c.then = (resolve: (v: unknown) => unknown) => resolve(resolver(usoIn));
  return c;
}

function productosChainFactory(prods: ProdPrevalidacion[]) {
  const updateSpy = jest.fn();
  const factory = () => {
    const c = thenableChain((usoIn) => usoIn ? { data: prods, error: null } : { data: prods[0] ?? null, error: null });
    c.update = updateSpy.mockReturnValue(c);
    return c;
  };
  return { factory, updateSpy };
}

// count: número fijo, o una secuencia (un valor por cada conteo de lotes, en
// orden) para simular que el conteo sube a medida que se crean lotes.
function lotesChainFactory(productosConLotes: string[], count: number | number[] = 0) {
  const insertSpy = jest.fn();
  const conteos = Array.isArray(count) ? [...count] : null;
  const factory = () => {
    const c = thenableChain((usoIn) => usoIn
      ? { data: productosConLotes.map((id) => ({ producto_id: id })), error: null }
      : { count: conteos ? conteos.shift() : count, error: null });
    c.insert = insertSpy;
    return c;
  };
  return { factory, insertSpy };
}

describe("Órdenes de Compra API", () => {
  const mockStoreId = "a57ace69-a5f4-4089-83e9-04d92c27dd43";
  const mockOrden = {
    id: "a57ace69-a5f4-4089-83e9-04d92c27dd43",
    numero: "OC-20260424-ABC123",
    estado: "pendiente",
    total: 3800,
    fecha_estimada: "2026-05-01",
    created_at: "2026-04-24T10:00:00Z",
    proveedor_id: "d93cfe99-3abf-4255-8f5f-be40d3d452a0",
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (authModule.getStoreId as jest.Mock).mockResolvedValue({ storeId: mockStoreId, userId: "80e6c208-9e4c-40db-be09-f070a4c5b7a3" });
    (asientosModule.crearAsiento as jest.Mock).mockResolvedValue(undefined);
    (emailModule.sendOrdenCompraEmail as jest.Mock).mockResolvedValue(true);
    (emailModule.sendOrdenCompraCancelacionEmail as jest.Mock).mockResolvedValue(true);
  });

  describe("GET /api/ordenes-compra", () => {
    it("retorna lista de todas las órdenes sin filtro", async () => {
      const chain = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        order: jest.fn(function() { return this; }),
      };
      (chain as Record<string, unknown>).then = function(resolve: (v: unknown) => unknown) {
        return resolve({ data: [mockOrden], error: null });
      };

      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn().mockReturnValue(chain),
      });

      const req = new NextRequest("http://localhost/api/ordenes-compra");
      const res = await GET(req);
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(Array.isArray(data)).toBe(true);
    });

    it("filtra órdenes por estado", async () => {
      const chain = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        order: jest.fn(function() { return this; }),
      };
      (chain as Record<string, unknown>).then = function(resolve: (v: unknown) => unknown) {
        return resolve({ data: [mockOrden], error: null });
      };

      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn().mockReturnValue(chain),
      });

      const req = new NextRequest("http://localhost/api/ordenes-compra?estado=pendiente");
      const res = await GET(req);
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(Array.isArray(data)).toBe(true);
    });

    it("filtra órdenes por proveedor_id", async () => {
      const chain = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        order: jest.fn(function() { return this; }),
      };
      (chain as Record<string, unknown>).then = function(resolve: (v: unknown) => unknown) {
        return resolve({ data: [mockOrden], error: null });
      };

      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn().mockReturnValue(chain),
      });

      const req = new NextRequest("http://localhost/api/ordenes-compra?proveedor_id=prov-1");
      const res = await GET(req);
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(Array.isArray(data)).toBe(true);
    });
  });

  describe("POST /api/ordenes-compra", () => {
    it("retorna 400 si no hay items", async () => {
      const req = new NextRequest("http://localhost/api/ordenes-compra", {
        method: "POST",
        body: JSON.stringify({ proveedor_id: "d93cfe99-3abf-4255-8f5f-be40d3d452a0", items: [] }),
      });
      const res = await POST(req);

      expect(res.status).toBe(400);
    });

    // I-470 — MEJORA (ticket Trello 6a62eb3057bc5972b4ca8dcc): notas siguen
    // opcionales, pero si se ingresa algo debe alcanzar un mínimo de
    // trazabilidad real — un solo carácter no sirve para auditoría.
    it("I-470: notas con menos de 5 caracteres → 400", async () => {
      const req = new NextRequest("http://localhost/api/ordenes-compra", {
        method: "POST",
        body: JSON.stringify({
          proveedor_id: "d93cfe99-3abf-4255-8f5f-be40d3d452a0",
          items: [{ producto_id: "24ab45db-484f-4e24-9c22-fe9c0894e2b5", cantidad_solicitada: 1 }],
          notas: "ab",
        }),
      });
      const res = await POST(req);

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toMatch(/al menos 5 caracteres/i);
    });
  });

  describe("PATCH /api/ordenes-compra/[id] — recibir sin lotes", () => {
    it("funciona sin lotes (stock directo)", async () => {
      const ordenChain = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        update: jest.fn().mockReturnThis(),
      };
      (ordenChain as Record<string, unknown>).single = jest.fn().mockReturnThis();
      (ordenChain as Record<string, unknown>).then = function(resolve: (v: unknown) => unknown) {
        return resolve({ data: mockOrden, error: null });
      };

      const productos = productosChainFactory([{ id: "24ab45db-484f-4e24-9c22-fe9c0894e2b5", nombre: "Arena", stock: 3, fecha_vencimiento: null }]);
      const lotes = lotesChainFactory([]);
      const fromMock = jest.fn((table: string) => {
        if (table === "ordenes_compra") return ordenChain;
        if (table === "productos") return productos.factory();
        if (table === "lotes_producto") return lotes.factory();
        if (table === "ordenes_compra_items") {
          return {
            update: jest.fn().mockReturnThis(),
            eq: jest.fn().mockReturnThis(),
            then: function(resolve: (v: unknown) => unknown) { return resolve({ data: {}, error: null }); },
          };
        }
        if (table === "stock_movements") {
          return {
            insert: jest.fn().mockReturnThis(),
            then: function(resolve: (v: unknown) => unknown) { return resolve({ data: {}, error: null }); },
          };
        }
        if (table === "cuentas_pagar") {
          return {
            select: jest.fn().mockReturnThis(),
            eq: jest.fn().mockReturnThis(),
            single: jest.fn().mockReturnThis(),
            insert: jest.fn().mockReturnThis(),
            then: function(resolve: (v: unknown) => unknown) { return resolve({ data: null, error: null }); },
          };
        }
      });
      const rpcMock = jest.fn().mockResolvedValue({ data: null, error: null });

      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({ from: fromMock, rpc: rpcMock });

      const req = new NextRequest("http://localhost/api/ordenes-compra/a57ace69-a5f4-4089-83e9-04d92c27dd43", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "recibir",
          items: [{ id: "df50e110-0482-4450-8745-42c54006d902", cantidad_recibida: 10, precio_unitario: 50, producto_id: "24ab45db-484f-4e24-9c22-fe9c0894e2b5" }],
        }),
      });
      const res = await PATCH(req, { params: Promise.resolve({ id: "a57ace69-a5f4-4089-83e9-04d92c27dd43" }) });
      expect(res.status).toBe(200);
      expect(rpcMock).toHaveBeenCalledWith("increment_stock", {
        p_producto_id: "24ab45db-484f-4e24-9c22-fe9c0894e2b5",
        p_cantidad: 10,
      });
      // El asiento corre dentro de after() (post-response garantizado), no como
      // fire-and-forget suelto que serverless puede congelar.
      expect(after).toHaveBeenCalledTimes(1);
      expect(asientosModule.crearAsiento).toHaveBeenCalledWith(
        expect.objectContaining({ tipoMovimiento: "COMPRA", referenciaId: "a57ace69-a5f4-4089-83e9-04d92c27dd43" })
      );
    });

    // I-862: los costos del catálogo van con IVA; el precio de la OC es el neto
    // de la factura. Un producto creado al recibir la OC guarda el bruto.
    it("I-862: producto nuevo creado al recibir la OC guarda el costo con IVA", async () => {
      const ordenChain = thenableChain(() => ({ data: mockOrden, error: null }));
      ordenChain.update = jest.fn(() => ordenChain);
      const insertProducto = jest.fn();
      const fromMock = jest.fn((table: string) => {
        if (table === "ordenes_compra") return ordenChain;
        if (table === "productos") {
          const c = thenableChain((usoIn) => usoIn ? { data: [], error: null } : { data: { id: "5f0c1a52-1d7e-4c55-9a43-0e7f2b1c9d11" }, error: null });
          c.insert = insertProducto.mockReturnValue(c);
          return c;
        }
        if (table === "lotes_producto") return lotesChainFactory([]).factory();
        const otra = thenableChain(() => ({ data: null, error: null }));
        otra.update = jest.fn(() => otra);
        return otra;
      });
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: fromMock,
        rpc: jest.fn().mockResolvedValue({ data: null, error: null }),
      });

      const req = new NextRequest("http://localhost/api/ordenes-compra/a57ace69-a5f4-4089-83e9-04d92c27dd43", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "recibir",
          items: [{ id: "df50e110-0482-4450-8745-42c54006d902", cantidad_recibida: 2, precio_unitario: 27303, nombre_nuevo: "Saco nuevo 20kg" }],
        }),
      });
      const res = await PATCH(req, { params: Promise.resolve({ id: "a57ace69-a5f4-4089-83e9-04d92c27dd43" }) });

      expect(res.status).toBe(200);
      // 27.303 neto + 5.188 IVA = 32.491 con IVA (no el neto de la factura).
      expect(insertProducto).toHaveBeenCalledWith(expect.objectContaining({ nombre: "Saco nuevo 20kg", costo: 32491, store_id: mockStoreId }));
    });

    // I-455 — REGRESIÓN (investigado a raíz del ticket Trello
    // 6a61a6136d3d8009490d7113): el incremento de stock sin fecha de
    // vencimiento debe ser atómico (RPC increment_stock), no un SELECT stock
    // + UPDATE stock=leído+cantidad en dos statements separados — ese patrón
    // pierde incrementos bajo dos recepciones concurrentes del mismo
    // producto. Desde Fase 1 la recepción SÍ hace un SELECT de productos
    // (prevalidación de tenant/lotes, antes de escribir), así que la
    // invariante se verifica sobre lo que importa: productos.update NUNCA se
    // llama (el stock solo cambia vía la RPC).
    it("I-455: REGRESIÓN — incremento de stock sin vencimiento usa RPC atómico increment_stock, no SELECT+UPDATE", async () => {
      const ordenChain = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        update: jest.fn().mockReturnThis(),
      };
      (ordenChain as Record<string, unknown>).single = jest.fn().mockReturnThis();
      (ordenChain as Record<string, unknown>).then = function(resolve: (v: unknown) => unknown) {
        return resolve({ data: mockOrden, error: null });
      };

      const productos = productosChainFactory([{ id: "24ab45db-484f-4e24-9c22-fe9c0894e2b5", nombre: "Arena", stock: 3, fecha_vencimiento: null }]);
      const lotes = lotesChainFactory([]);
      const fromMock = jest.fn((table: string) => {
        if (table === "ordenes_compra") return ordenChain;
        if (table === "productos") return productos.factory();
        if (table === "lotes_producto") return lotes.factory();
        if (table === "ordenes_compra_items") {
          return {
            update: jest.fn().mockReturnThis(),
            eq: jest.fn().mockReturnThis(),
            then: function(resolve: (v: unknown) => unknown) { return resolve({ data: {}, error: null }); },
          };
        }
        if (table === "stock_movements") {
          return {
            insert: jest.fn().mockReturnThis(),
            then: function(resolve: (v: unknown) => unknown) { return resolve({ data: {}, error: null }); },
          };
        }
        if (table === "cuentas_pagar") {
          return {
            select: jest.fn().mockReturnThis(),
            eq: jest.fn().mockReturnThis(),
            single: jest.fn().mockReturnThis(),
            insert: jest.fn().mockReturnThis(),
            then: function(resolve: (v: unknown) => unknown) { return resolve({ data: null, error: null }); },
          };
        }
      });
      const rpcMock = jest.fn().mockResolvedValue({ data: null, error: null });

      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({ from: fromMock, rpc: rpcMock });

      const req = new NextRequest("http://localhost/api/ordenes-compra/a57ace69-a5f4-4089-83e9-04d92c27dd43", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "recibir",
          items: [{ id: "df50e110-0482-4450-8745-42c54006d902", cantidad_recibida: 5, precio_unitario: 20, producto_id: "24ab45db-484f-4e24-9c22-fe9c0894e2b5" }],
        }),
      });
      const res = await PATCH(req, { params: Promise.resolve({ id: "a57ace69-a5f4-4089-83e9-04d92c27dd43" }) });

      expect(res.status).toBe(200);
      expect(productos.updateSpy).not.toHaveBeenCalled();
      expect(rpcMock).toHaveBeenCalledWith("increment_stock", {
        p_producto_id: "24ab45db-484f-4e24-9c22-fe9c0894e2b5",
        p_cantidad: 5,
      });
    });

    // Desde la migración 074 increment_stock rechaza productos con lotes y el
    // error ya no se ignora (antes la OC quedaba recibida sin stock sumado).
    it("I-716: increment_stock falla → error mapeado (409 producto con lotes / 500 desconocido) y NO se registra el movimiento de stock", async () => {
      for (const [mensaje, status] of [
        ["Producto con lotes: use registrar_lote", 409],
        ["deadlock detected", 500],
      ] as const) {
        type Resolver = (v: { data: unknown; error: unknown }) => unknown;
        const ordenChain = {
          select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), update: jest.fn().mockReturnThis(),
          single: jest.fn().mockReturnThis(),
          then: (resolve: Resolver) => resolve({ data: mockOrden, error: null }),
        };
        const productos = productosChainFactory([{ id: "24ab45db-484f-4e24-9c22-fe9c0894e2b5", nombre: "Arena", stock: 3, fecha_vencimiento: null }]);
        const lotes = lotesChainFactory([]);
        const movimientosInsert = jest.fn().mockReturnThis();
        const fromMock = jest.fn((table: string) => {
          if (table === "ordenes_compra") return ordenChain;
          if (table === "productos") return productos.factory();
          if (table === "lotes_producto") return lotes.factory();
          if (table === "stock_movements") {
            return { insert: movimientosInsert, then: (resolve: Resolver) => resolve({ data: {}, error: null }) };
          }
          return {
            select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), update: jest.fn().mockReturnThis(),
            single: jest.fn().mockReturnThis(), insert: jest.fn().mockReturnThis(),
            then: (resolve: Resolver) => resolve({ data: null, error: null }),
          };
        });
        const rpcMock = jest.fn().mockResolvedValue({ data: null, error: { message: mensaje } });
        (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({ from: fromMock, rpc: rpcMock });

        const req = new NextRequest("http://localhost/api/ordenes-compra/a57ace69-a5f4-4089-83e9-04d92c27dd43", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "recibir",
            items: [{ id: "df50e110-0482-4450-8745-42c54006d902", cantidad_recibida: 5, precio_unitario: 20, producto_id: "24ab45db-484f-4e24-9c22-fe9c0894e2b5" }],
          }),
        });
        const res = await PATCH(req, { params: Promise.resolve({ id: "a57ace69-a5f4-4089-83e9-04d92c27dd43" }) });

        expect(res.status).toBe(status);
        const body = await res.json();
        // Un error desconocido de la BD no se filtra al cliente.
        expect(body.error).toBe(status === 500 ? "Error interno del servidor" : mensaje);
        expect(movimientosInsert).not.toHaveBeenCalled();
      }
    });
  });

  describe("PATCH /api/ordenes-compra/[id] — recibir con lotes", () => {
    const PROD_ID = "6b63b917-9abb-466f-8b1b-a81c5329e199";
    const OC_ID = "a57ace69-a5f4-4089-83e9-04d92c27dd43";

    function makeOrdenChain() {
      const ordenChain: Record<string, unknown> = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        update: jest.fn().mockReturnThis(),
      };
      ordenChain.single = jest.fn().mockReturnThis();
      ordenChain.then = (resolve: (v: unknown) => unknown) => resolve({ data: mockOrden, error: null });
      return ordenChain;
    }

    // fromMock completo para la recepción: prevalidación (productos/lotes),
    // items de OC, cuentas por pagar. Devuelve los spies relevantes.
    function montarRecepcion(opts: {
      prods: ProdPrevalidacion[];
      conLotes?: string[];
      countLotes?: number | number[];
      rpc?: jest.Mock;
    }) {
      const productos = productosChainFactory(opts.prods);
      const lotes = lotesChainFactory(opts.conLotes ?? [], opts.countLotes ?? 0);
      const itemUpdates = jest.fn();
      const stockMovInsert = jest.fn();
      const fromMock = jest.fn((table: string) => {
        if (table === "ordenes_compra") return makeOrdenChain();
        if (table === "productos") return productos.factory();
        if (table === "lotes_producto") return lotes.factory();
        if (table === "ordenes_compra_items") {
          return {
            update: itemUpdates.mockReturnThis(),
            eq: jest.fn().mockReturnThis(),
            then: (resolve: (v: unknown) => unknown) => resolve({ data: {}, error: null }),
          };
        }
        if (table === "stock_movements") {
          return { insert: stockMovInsert.mockReturnThis(), then: (resolve: (v: unknown) => unknown) => resolve({ data: {}, error: null }) };
        }
        if (table === "cuentas_pagar") {
          return {
            select: jest.fn().mockReturnThis(),
            eq: jest.fn().mockReturnThis(),
            single: jest.fn().mockReturnThis(),
            insert: jest.fn().mockReturnThis(),
            then: (resolve: (v: unknown) => unknown) => resolve({ data: null, error: null }),
          };
        }
      });
      const rpcMock = opts.rpc ?? jest.fn().mockResolvedValue({
        data: { lote: { id: "lote-nuevo", cantidad_inicial: 20 }, lote_inicial: null },
        error: null,
      });
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({ from: fromMock, rpc: rpcMock });
      return { fromMock, rpcMock, productos, lotes, itemUpdates, stockMovInsert };
    }

    function recibir(items: object[]) {
      const req = new NextRequest(`http://localhost/api/ordenes-compra/${OC_ID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "recibir", items }),
      });
      return PATCH(req, { params: Promise.resolve({ id: OC_ID }) });
    }

    // I-471 — MEJORA (ticket Trello 6a62eb37bfe280fc94919d5e): el audit log
    // de "lotes_producto" quedaba con changeDescription/ipAddress vacíos.
    // Desde Fase 1 (D11) el lote se crea con la RPC registrar_lote (atómica,
    // convierte stock suelto en LOTE-0) — nunca con un INSERT directo.
    it("I-471: crea lote cuando se proporciona lotes[] y el audit log queda con descripción e IP", async () => {
      const { rpcMock, lotes } = montarRecepcion({
        prods: [{ id: PROD_ID, nombre: "Alimento Gato Whiskas 1kg", stock: 0, fecha_vencimiento: null }],
      });

      const res = await recibir([{
        id: "df50e110-0482-4450-8745-42c54006d902",
        cantidad_recibida: 20,
        precio_unitario: 100,
        producto_id: PROD_ID,
        fecha_vencimiento: "2026-12-31",
        numero_lote: "LOTE-A",
      }]);

      expect(res.status).toBe(200);
      expect(rpcMock).toHaveBeenCalledWith("registrar_lote", expect.objectContaining({
        p_store_id: mockStoreId,
        p_producto_id: PROD_ID,
        p_cantidad_inicial: 20,
        p_numero_lote: "LOTE-A",
        p_fecha_vencimiento: "2026-12-31",
        p_orden_compra_id: OC_ID,
        p_movimiento_notas: "Recepción OC OC-20260424-ABC123",
      }));
      expect(lotes.insertSpy).not.toHaveBeenCalled();

      // MEJORA (ticket Trello 6a62eb37bfe280fc94919d5e): el audit log de
      // "lotes_producto" debe traer descripción legible e IP — antes
      // quedaban ambos campos vacíos.
      expect(auditModule.logAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          entityType: "lotes_producto",
          changeDescription: "Recepción de lote: Alimento Gato Whiskas 1kg × 20 unidades — OC-20260424-ABC123",
          ipAddress: "127.0.0.1",
          userAgent: "test",
        })
      );
    });

    it("omite lote cuando cantidad_recibida = 0", async () => {
      const { rpcMock } = montarRecepcion({ prods: [] });

      const res = await recibir([{
        id: "df50e110-0482-4450-8745-42c54006d902",
        cantidad_recibida: 0,
        precio_unitario: 0,
        producto_id: PROD_ID,
        fecha_vencimiento: "2026-12-31",
      }]);

      expect(res.status).toBe(200);
      expect(rpcMock).not.toHaveBeenCalled();
    });

    it("retorna 500 si falla la creación del lote", async () => {
      montarRecepcion({
        prods: [{ id: PROD_ID, nombre: "Producto X", stock: 0, fecha_vencimiento: null }],
        countLotes: 1,
        rpc: jest.fn().mockResolvedValue({ data: null, error: { message: "FK violation" } }),
      });

      const res = await recibir([{
        id: "df50e110-0482-4450-8745-42c54006d902",
        cantidad_recibida: 5,
        precio_unitario: 100,
        producto_id: PROD_ID,
        fecha_vencimiento: "2026-12-31",
      }]);

      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body.error).toContain("Error al crear lote");
    });

    // I-547 — IDOR: un producto_id que no pertenece a la tienda (la
    // prevalidación filtra por store_id y no lo encuentra) → 404 ANTES de
    // cualquier escritura. Antes se le hacía increment_stock sin verificar.
    it("I-547: producto de otra tienda → 404 sin escribir nada", async () => {
      const { rpcMock, itemUpdates } = montarRecepcion({ prods: [] });

      const res = await recibir([{
        id: "df50e110-0482-4450-8745-42c54006d902",
        cantidad_recibida: 5,
        precio_unitario: 100,
        producto_id: PROD_ID,
      }]);

      expect(res.status).toBe(404);
      expect(rpcMock).not.toHaveBeenCalled();
      expect(itemUpdates).not.toHaveBeenCalled();
    });

    // I-548 — producto CON lotes recibido sin vencimiento → 422 antes de
    // escribir (antes: increment_stock que el trigger borraba después).
    it("I-548: producto con lotes sin fecha de vencimiento → 422 sin escribir nada", async () => {
      const { rpcMock, itemUpdates } = montarRecepcion({
        prods: [{ id: PROD_ID, nombre: "Alimento", stock: 30, fecha_vencimiento: "2026-12-01" }],
        conLotes: [PROD_ID],
      });

      const res = await recibir([{
        id: "df50e110-0482-4450-8745-42c54006d902",
        cantidad_recibida: 5,
        precio_unitario: 100,
        producto_id: PROD_ID,
      }]);

      expect(res.status).toBe(422);
      expect((await res.json()).error).toMatch(/usa lotes/);
      expect(rpcMock).not.toHaveBeenCalled();
      expect(itemUpdates).not.toHaveBeenCalled();
    });

    // I-549 — D11/D21 vía OC: stock suelto sin vencimiento conocido y sin
    // fecha_vencimiento_stock_existente → 422 antes de escribir.
    it("I-549: primer lote con stock suelto sin vencimiento conocido → 422", async () => {
      const { rpcMock } = montarRecepcion({
        prods: [{ id: PROD_ID, nombre: "Alimento", stock: 100, fecha_vencimiento: null }],
      });

      const res = await recibir([{
        id: "df50e110-0482-4450-8745-42c54006d902",
        cantidad_recibida: 50,
        precio_unitario: 100,
        producto_id: PROD_ID,
        fecha_vencimiento: "2027-01-01",
      }]);

      expect(res.status).toBe(422);
      expect((await res.json()).error).toMatch(/100 unidades sin lote/);
      expect(rpcMock).not.toHaveBeenCalled();
    });

    // I-550 — D11 vía OC (caso del plan: 100 sueltas + lote de 50): con el
    // vencimiento del stock existente, registrar_lote lo recibe y el lote
    // nuevo se numera LOTE-1 (el LOTE-0 es el stock convertido).
    it("I-550: primer lote con stock suelto → registrar_lote con vencimiento del existente y numeración LOTE-1", async () => {
      const { rpcMock } = montarRecepcion({
        prods: [{ id: PROD_ID, nombre: "Alimento", stock: 100, fecha_vencimiento: null }],
        countLotes: 0,
        rpc: jest.fn().mockResolvedValue({
          data: {
            lote: { id: "lote-1", cantidad_inicial: 50 },
            lote_inicial: { id: "lote-0", numero_lote: "LOTE-0", cantidad_inicial: 100 },
          },
          error: null,
        }),
      });

      const res = await recibir([{
        id: "df50e110-0482-4450-8745-42c54006d902",
        cantidad_recibida: 50,
        precio_unitario: 100,
        producto_id: PROD_ID,
        fecha_vencimiento: "2027-01-01",
        fecha_vencimiento_stock_existente: "2026-11-30",
      }]);

      expect(res.status).toBe(200);
      expect(rpcMock).toHaveBeenCalledWith("registrar_lote", expect.objectContaining({
        p_cantidad_inicial: 50,
        p_numero_lote: "LOTE-1",
        p_fecha_venc_stock_existente: "2026-11-30",
      }));
      expect(auditModule.logAudit).toHaveBeenCalledWith(expect.objectContaining({
        entityId: "lote-0",
        changeDescription: expect.stringContaining("Stock existente convertido a lote inicial"),
      }));
    });

    // I-551 — mismo producto dos veces en la OC, una línea con vencimiento
    // (le crea lotes) y otra sin él → 422 antes de escribir (si no, la
    // segunda fallaría a mitad de la recepción, que no es transaccional).
    it("I-551: mismo producto con y sin vencimiento en la misma OC → 422 sin escribir nada", async () => {
      const { rpcMock, itemUpdates } = montarRecepcion({
        prods: [{ id: PROD_ID, nombre: "Alimento", stock: 0, fecha_vencimiento: null }],
      });

      const res = await recibir([
        { id: "df50e110-0482-4450-8745-42c54006d902", cantidad_recibida: 5, precio_unitario: 100, producto_id: PROD_ID, fecha_vencimiento: "2027-01-01" },
        { id: "e1a1a1a1-0482-4450-8745-42c54006d903", cantidad_recibida: 3, precio_unitario: 100, producto_id: PROD_ID },
      ]);

      expect(res.status).toBe(422);
      expect(rpcMock).not.toHaveBeenCalled();
      expect(itemUpdates).not.toHaveBeenCalled();
    });

    // I-747 — una línea que llega con dos fechas de vencimiento (100 sacos:
    // 50 vencen el 30-11 y 50 el 31-12) crea UN lote por fecha, ambos
    // vinculados a la OC; la línea queda con cantidad_recibida = 100.
    it("I-747: línea con lotes[] crea un lote por fecha de vencimiento, ambos vinculados a la OC", async () => {
      const { rpcMock, itemUpdates } = montarRecepcion({
        prods: [{ id: PROD_ID, nombre: "Alimento Perro 20kg", stock: 30, fecha_vencimiento: "2026-10-31" }],
        conLotes: [PROD_ID],
        countLotes: [3, 4],
      });

      const res = await recibir([{
        id: "df50e110-0482-4450-8745-42c54006d902",
        cantidad_recibida: 100,
        precio_unitario: 20000,
        producto_id: PROD_ID,
        lotes: [
          { cantidad: 50, fecha_vencimiento: "2026-11-30" },
          { cantidad: 50, fecha_vencimiento: "2026-12-31", numero_lote: "PROV-778" },
        ],
      }]);

      expect(res.status).toBe(200);
      expect(rpcMock).toHaveBeenCalledTimes(2);
      expect(rpcMock).toHaveBeenNthCalledWith(1, "registrar_lote", expect.objectContaining({
        p_producto_id: PROD_ID, p_cantidad_inicial: 50, p_fecha_vencimiento: "2026-11-30",
        p_numero_lote: "LOTE-3", p_orden_compra_id: OC_ID,
      }));
      expect(rpcMock).toHaveBeenNthCalledWith(2, "registrar_lote", expect.objectContaining({
        p_producto_id: PROD_ID, p_cantidad_inicial: 50, p_fecha_vencimiento: "2026-12-31",
        p_numero_lote: "PROV-778", p_orden_compra_id: OC_ID,
      }));
      expect(itemUpdates).toHaveBeenCalledWith(expect.objectContaining({ cantidad_recibida: 100, subtotal: 2000000 }));
      expect(auditModule.logAudit).toHaveBeenCalledWith(expect.objectContaining({
        changeDescription: "Recepción de lote: Alimento Perro 20kg × 50 unidades — OC-20260424-ABC123",
      }));
    });

    // I-748 — con stock suelto, el PRIMER lote convierte el suelto en LOTE-0
    // y se numera LOTE-1; el segundo ya no suma ese +1 (antes de este cambio
    // el flag quedaba desactualizado y se saltaba un número).
    it("I-748: varios lotes con stock suelto → LOTE-1 y LOTE-2 (sin saltar numeración)", async () => {
      const { rpcMock } = montarRecepcion({
        prods: [{ id: PROD_ID, nombre: "Alimento", stock: 10, fecha_vencimiento: null }],
        countLotes: [0, 2],
      });

      const res = await recibir([{
        id: "df50e110-0482-4450-8745-42c54006d902",
        cantidad_recibida: 30,
        precio_unitario: 100,
        producto_id: PROD_ID,
        fecha_vencimiento_stock_existente: "2026-11-15",
        lotes: [
          { cantidad: 10, fecha_vencimiento: "2026-11-30" },
          { cantidad: 20, fecha_vencimiento: "2026-12-31" },
        ],
      }]);

      expect(res.status).toBe(200);
      expect(rpcMock.mock.calls.map(([, p]) => p.p_numero_lote)).toEqual(["LOTE-1", "LOTE-2"]);
      expect(rpcMock).toHaveBeenNthCalledWith(1, "registrar_lote", expect.objectContaining({
        p_fecha_venc_stock_existente: "2026-11-15",
      }));
    });

    // I-749 — los lotes deben sumar exactamente la cantidad recibida (si no,
    // el stock no cuadraría con lo facturado en la OC) → 400 sin escribir.
    it("I-749: lotes que no suman cantidad_recibida → 400 sin escribir nada", async () => {
      const { rpcMock, itemUpdates } = montarRecepcion({
        prods: [{ id: PROD_ID, nombre: "Alimento", stock: 0, fecha_vencimiento: null }],
      });

      const res = await recibir([{
        id: "df50e110-0482-4450-8745-42c54006d902",
        cantidad_recibida: 100,
        precio_unitario: 100,
        producto_id: PROD_ID,
        lotes: [
          { cantidad: 50, fecha_vencimiento: "2026-11-30" },
          { cantidad: 40, fecha_vencimiento: "2026-12-31" },
        ],
      }]);

      expect(res.status).toBe(400);
      expect((await res.json()).error).toMatch(/suma de las cantidades/);
      expect(rpcMock).not.toHaveBeenCalled();
      expect(itemUpdates).not.toHaveBeenCalled();
    });

    // I-750 — lotes[] junto a fecha_vencimiento es ambiguo → 400; un lote
    // con cantidad 0 o fecha inválida también → 400.
    it("I-750: lotes con fecha_vencimiento de la línea, cantidad 0 o fecha inválida → 400", async () => {
      const { rpcMock } = montarRecepcion({
        prods: [{ id: PROD_ID, nombre: "Alimento", stock: 0, fecha_vencimiento: null }],
      });
      const base = { id: "df50e110-0482-4450-8745-42c54006d902", cantidad_recibida: 10, precio_unitario: 100, producto_id: PROD_ID };

      const ambos = await recibir([{ ...base, fecha_vencimiento: "2026-11-30", lotes: [{ cantidad: 10, fecha_vencimiento: "2026-11-30" }] }]);
      expect(ambos.status).toBe(400);
      expect((await ambos.json()).error).toMatch(/no ambos/);

      const cero = await recibir([{ ...base, lotes: [{ cantidad: 10, fecha_vencimiento: "2026-11-30" }, { cantidad: 0, fecha_vencimiento: "2026-12-31" }] }]);
      expect(cero.status).toBe(400);

      const fechaMala = await recibir([{ ...base, lotes: [{ cantidad: 10, fecha_vencimiento: "30-11-2026" }] }]);
      expect(fechaMala.status).toBe(400);

      expect(rpcMock).not.toHaveBeenCalled();
    });

    // I-751 — IDOR con lotes[]: producto de otra tienda → 404 sin escribir.
    it("I-751: lotes[] de un producto de otra tienda → 404 sin escribir nada", async () => {
      const { rpcMock, itemUpdates } = montarRecepcion({ prods: [] });

      const res = await recibir([{
        id: "df50e110-0482-4450-8745-42c54006d902",
        cantidad_recibida: 10,
        precio_unitario: 100,
        producto_id: PROD_ID,
        lotes: [{ cantidad: 5, fecha_vencimiento: "2026-11-30" }, { cantidad: 5, fecha_vencimiento: "2026-12-31" }],
      }]);

      expect(res.status).toBe(404);
      expect(rpcMock).not.toHaveBeenCalled();
      expect(itemUpdates).not.toHaveBeenCalled();
    });

    // I-752 — sin sesión → 401 antes de leer o escribir nada.
    it("I-752: recibir con lotes[] sin sesión → 401", async () => {
      (authModule.getStoreId as jest.Mock).mockResolvedValue(null);
      const { fromMock, rpcMock } = montarRecepcion({ prods: [] });

      const res = await recibir([{
        id: "df50e110-0482-4450-8745-42c54006d902",
        cantidad_recibida: 10,
        precio_unitario: 100,
        producto_id: PROD_ID,
        lotes: [{ cantidad: 10, fecha_vencimiento: "2026-11-30" }],
      }]);

      expect(res.status).toBe(401);
      expect(fromMock).not.toHaveBeenCalled();
      expect(rpcMock).not.toHaveBeenCalled();
    });
  });

  describe("PATCH /api/ordenes-compra/[id] — cambio de estado", () => {
    function makeOrdenUpdateChain(estadoResult: string) {
      return {
        update: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        single: jest.fn().mockReturnThis(),
        then: jest.fn().mockImplementation((resolve: (v: unknown) => unknown) =>
          resolve({ data: { ...mockOrden, estado: estadoResult }, error: null })
        ),
      };
    }

    function makeProveedorChain(email: string | null) {
      return {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        single: jest.fn().mockReturnThis(),
        then: jest.fn().mockImplementation((resolve: (v: unknown) => unknown) =>
          resolve({ data: { nombre: "Proveedor Test", email }, error: null })
        ),
      };
    }

    function makeStoreChain() {
      return {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        single: jest.fn().mockReturnThis(),
        then: jest.fn().mockImplementation((resolve: (v: unknown) => unknown) =>
          resolve({ data: { name: "Mi Tienda", address: "Calle 123", resend_from_email: null }, error: null })
        ),
      };
    }

    it("schema inválido → 400", async () => {
      const req = new NextRequest("http://localhost/api/ordenes-compra/oc-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ estado: "invalido" }),
      });
      const res = await PATCH(req, { params: Promise.resolve({ id: "a57ace69-a5f4-4089-83e9-04d92c27dd43" }) });
      expect(res.status).toBe(400);
    });

    it("estado: 'recibida' vía PATCH simple → 400 (debe usar action:'recibir')", async () => {
      const req = new NextRequest("http://localhost/api/ordenes-compra/oc-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ estado: "recibida" }),
      });
      const res = await PATCH(req, { params: Promise.resolve({ id: "a57ace69-a5f4-4089-83e9-04d92c27dd43" }) });
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toMatch(/recibir/i);
    });

    // I-426: REGRESIÓN — el flujo "recibir" legítimo aceptaba precio_unitario=0
    // silenciosamente (z.number().nonnegative() en vez de exigir >0 cuando
    // cantidad_recibida>0), dejando la OC "recibida" con subtotal/total en $0.
    // Bug real confirmado en producción: OC-20260518-EFC839 y OC-20260505-D0EAE0
    // (precio_unitario=0.00, no NULL — por eso la migración 055, que solo
    // busca precio_unitario IS NULL, no las corrigió).
    it("I-426: REGRESIÓN — recibir con cantidad_recibida>0 y precio_unitario=0 → 400", async () => {
      const req = new NextRequest("http://localhost/api/ordenes-compra/a57ace69-a5f4-4089-83e9-04d92c27dd43", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "recibir",
          items: [{ id: "df50e110-0482-4450-8745-42c54006d902", cantidad_recibida: 10, precio_unitario: 0, producto_id: "24ab45db-484f-4e24-9c22-fe9c0894e2b5" }],
        }),
      });
      const res = await PATCH(req, { params: Promise.resolve({ id: "a57ace69-a5f4-4089-83e9-04d92c27dd43" }) });
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toMatch(/precio_unitario/i);
    });

    // I-427: cantidad_recibida=0 (item no llegó en esta entrega parcial) no
    // requiere precio — no debe bloquear la recepción de los demás items.
    it("I-427: recibir con cantidad_recibida=0 y precio_unitario=0 → 200 (item no recibido, no requiere precio)", async () => {
      const ordenChain = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        update: jest.fn().mockReturnThis(),
      };
      (ordenChain as Record<string, unknown>).single = jest.fn().mockReturnThis();
      (ordenChain as Record<string, unknown>).then = function(resolve: (v: unknown) => unknown) {
        return resolve({ data: mockOrden, error: null });
      };

      const fromMock = jest.fn((table: string) => {
        if (table === "ordenes_compra") return ordenChain;
        if (table === "ordenes_compra_items") {
          return {
            update: jest.fn().mockReturnThis(),
            eq: jest.fn().mockReturnThis(),
            then: function(resolve: (v: unknown) => unknown) { return resolve({ data: {}, error: null }); },
          };
        }
        if (table === "cuentas_pagar") {
          return {
            select: jest.fn().mockReturnThis(),
            eq: jest.fn().mockReturnThis(),
            single: jest.fn().mockReturnThis(),
            insert: jest.fn().mockReturnThis(),
            then: function(resolve: (v: unknown) => unknown) { return resolve({ data: null, error: null }); },
          };
        }
      });
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({ from: fromMock });

      const req = new NextRequest("http://localhost/api/ordenes-compra/a57ace69-a5f4-4089-83e9-04d92c27dd43", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "recibir",
          items: [{ id: "df50e110-0482-4450-8745-42c54006d902", cantidad_recibida: 0, precio_unitario: 0, producto_id: "24ab45db-484f-4e24-9c22-fe9c0894e2b5" }],
        }),
      });
      const res = await PATCH(req, { params: Promise.resolve({ id: "a57ace69-a5f4-4089-83e9-04d92c27dd43" }) });
      expect(res.status).toBe(200);
    });

    // I-442 — REGRESIÓN (ticket Trello 6a5f9af49b22d1d60a11747d): precio_unitario
    // acepta decimales (Zod solo exige nonnegative, no .int()) y antes de este
    // fix totalNeto no se redondeaba por ítem — el impuesto ya se redondeaba
    // (043e378) pero total = totalNeto + impuesto heredaba el decimal residual
    // de totalNeto. Bug real confirmado en producción: OC-20260329-E299AC
    // mostraba total "$1.503.077,1" en vez de "$1.503.077".
    it("I-442: recibir con precio_unitario decimal → subtotal/impuesto/total quedan en pesos enteros", async () => {
      type Resolver = (result: { data: unknown; error: null }) => unknown;

      let ordenUpdatePayload: Record<string, unknown> | null = null;
      const itemUpdates: Record<string, unknown>[] = [];

      const ordenChain: Record<string, unknown> = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        update: jest.fn((data: Record<string, unknown>) => { ordenUpdatePayload = data; return ordenChain; }),
      };
      ordenChain.single = jest.fn().mockReturnThis();
      ordenChain.then = (resolve: Resolver) => resolve({ data: mockOrden, error: null });

      const productos = productosChainFactory([
        { id: "24ab45db-484f-4e24-9c22-fe9c0894e2b5", nombre: "A", stock: 0, fecha_vencimiento: null },
        { id: "24ab45db-484f-4e24-9c22-fe9c0894e2b6", nombre: "B", stock: 0, fecha_vencimiento: null },
      ]);
      const lotes = lotesChainFactory([]);
      const fromMock = jest.fn((table: string) => {
        if (table === "ordenes_compra") return ordenChain;
        if (table === "productos") return productos.factory();
        if (table === "lotes_producto") return lotes.factory();
        if (table === "ordenes_compra_items") {
          return {
            update: jest.fn((data: Record<string, unknown>) => {
              itemUpdates.push(data);
              return { eq: jest.fn().mockReturnThis(), then: (resolve: Resolver) => resolve({ data: {}, error: null }) };
            }),
          };
        }
        if (table === "stock_movements") {
          return {
            insert: jest.fn().mockReturnThis(),
            then: (resolve: Resolver) => resolve({ data: {}, error: null }),
          };
        }
        if (table === "cuentas_pagar") {
          return {
            select: jest.fn().mockReturnThis(),
            eq: jest.fn().mockReturnThis(),
            single: jest.fn().mockReturnThis(),
            insert: jest.fn().mockReturnThis(),
            then: (resolve: Resolver) => resolve({ data: null, error: null }),
          };
        }
      });
      const rpcMock = jest.fn().mockResolvedValue({ data: null, error: null });

      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({ from: fromMock, rpc: rpcMock });

      const req = new NextRequest("http://localhost/api/ordenes-compra/a57ace69-a5f4-4089-83e9-04d92c27dd43", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "recibir",
          items: [
            { id: "df50e110-0482-4450-8745-42c54006d902", cantidad_recibida: 3, precio_unitario: 100.33, producto_id: "24ab45db-484f-4e24-9c22-fe9c0894e2b5" },
            { id: "e1a1a1a1-0482-4450-8745-42c54006d903", cantidad_recibida: 2, precio_unitario: 50.5, producto_id: "24ab45db-484f-4e24-9c22-fe9c0894e2b6" },
          ],
        }),
      });
      const res = await PATCH(req, { params: Promise.resolve({ id: "a57ace69-a5f4-4089-83e9-04d92c27dd43" }) });

      expect(res.status).toBe(200);
      // subtotalItem redondeado por ítem: round(3*100.33)=301, round(2*50.5)=101
      expect(itemUpdates[0].subtotal).toBe(301);
      expect(itemUpdates[1].subtotal).toBe(101);

      const payload = ordenUpdatePayload as unknown as { subtotal: number; impuesto: number; total: number };
      expect(payload.subtotal).toBe(402);
      expect(Number.isInteger(payload.subtotal)).toBe(true);
      expect(Number.isInteger(payload.impuesto)).toBe(true);
      expect(Number.isInteger(payload.total)).toBe(true);
      expect(payload.total).toBe(payload.subtotal + payload.impuesto);
    });

    it("cancelar OC sin notificar_proveedor → 200, no envía email de cancelación", async () => {
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn().mockReturnValue(makeOrdenUpdateChain("cancelada")),
      });

      const req = new NextRequest("http://localhost/api/ordenes-compra/oc-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ estado: "cancelada" }),
      });
      const res = await PATCH(req, { params: Promise.resolve({ id: "a57ace69-a5f4-4089-83e9-04d92c27dd43" }) });

      expect(res.status).toBe(200);
      expect(emailModule.sendOrdenCompraCancelacionEmail).not.toHaveBeenCalled();
    });

    it("cancelar OC con notificar_proveedor y proveedor tiene email → 200, envía email de cancelación", async () => {
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn((table: string) => {
          if (table === "ordenes_compra") return makeOrdenUpdateChain("cancelada");
          if (table === "proveedores") return makeProveedorChain("prov@test.com");
          if (table === "stores") return makeStoreChain();
        }),
      });

      const req = new NextRequest("http://localhost/api/ordenes-compra/oc-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ estado: "cancelada", notificar_proveedor: true }),
      });
      const res = await PATCH(req, { params: Promise.resolve({ id: "a57ace69-a5f4-4089-83e9-04d92c27dd43" }) });

      expect(res.status).toBe(200);
      expect(emailModule.sendOrdenCompraCancelacionEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: "prov@test.com",
          proveedorNombre: "Proveedor Test",
          storeName: "Mi Tienda",
          orden: expect.objectContaining({ numero: mockOrden.numero }),
        })
      );
    });

    it("cancelar OC con notificar_proveedor pero sin email → 200, omite el envío silenciosamente", async () => {
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn((table: string) => {
          if (table === "ordenes_compra") return makeOrdenUpdateChain("cancelada");
          if (table === "proveedores") return makeProveedorChain(null);
          if (table === "stores") return makeStoreChain();
        }),
      });

      const req = new NextRequest("http://localhost/api/ordenes-compra/oc-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ estado: "cancelada", notificar_proveedor: true }),
      });
      const res = await PATCH(req, { params: Promise.resolve({ id: "a57ace69-a5f4-4089-83e9-04d92c27dd43" }) });

      expect(res.status).toBe(200);
      expect(emailModule.sendOrdenCompraCancelacionEmail).not.toHaveBeenCalled();
    });
  });

  describe("GET /api/ordenes-compra/[id]", () => {
    it("retorna detalle de la orden con items", async () => {
      const ordenChain = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
      };
      (ordenChain as Record<string, unknown>).single = jest.fn(function() { return this; });
      (ordenChain as Record<string, unknown>).then = function(resolve: (v: unknown) => unknown) {
        return resolve({ data: mockOrden, error: null });
      };

      const itemsChain = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
      };
      (itemsChain as Record<string, unknown>).then = function(resolve: (v: unknown) => unknown) {
        return resolve({
          data: [
            {
              id: "df50e110-0482-4450-8745-42c54006d902",
              cantidad_solicitada: 10,
              cantidad_recibida: null,
              precio_unitario: 100,
              subtotal: 1000,
              productos: { id: "24ab45db-484f-4e24-9c22-fe9c0894e2b5", nombre: "Producto A", sku: "SKU-A" },
            },
          ],
          error: null,
        });
      };

      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn((table: string) => {
          if (table === "ordenes_compra") return ordenChain;
          if (table === "ordenes_compra_items") return itemsChain;
        }),
      });

      const req = new NextRequest("http://localhost/api/ordenes-compra/oc-1");
      const res = await GET_BY_ID(req, { params: Promise.resolve({ id: "a57ace69-a5f4-4089-83e9-04d92c27dd43" }) });
      const data = await res.json();

      expect(res.status).toBe(200);
      expect(Array.isArray(data.items)).toBe(true);
    });
  });

  describe("PATCH /api/ordenes-compra/[id] — edit_items", () => {
    function makeOrdenBaseChain(estado: string) {
      return {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        single: jest.fn().mockReturnThis(),
        then: jest.fn().mockImplementation((resolve: (v: unknown) => unknown) =>
          resolve({ data: { id: mockOrden.id, estado, numero: mockOrden.numero }, error: null })
        ),
      };
    }

    function makeItemsChain() {
      return {
        delete: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        insert: jest.fn().mockReturnThis(),
        then: jest.fn().mockImplementation((resolve: (v: unknown) => unknown) =>
          resolve({ data: {}, error: null })
        ),
      };
    }

    it("retorna 400 si items está vacío", async () => {
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn().mockReturnValue(makeItemsChain()),
      });

      const req = new NextRequest("http://localhost/api/ordenes-compra/oc-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "edit_items", items: [] }),
      });
      const res = await PATCH(req, { params: Promise.resolve({ id: "a57ace69-a5f4-4089-83e9-04d92c27dd43" }) });
      expect(res.status).toBe(400);
    });

    it("edita items correctamente en OC pendiente", async () => {
      let capturedDelete = false;
      let capturedInsert: unknown[] = [];

      const fromMock = jest.fn((table: string) => {
        if (table === "ordenes_compra") return makeOrdenBaseChain("pendiente");
        if (table === "ordenes_compra_items") {
          return {
            delete: jest.fn(() => {
              capturedDelete = true;
              return { eq: jest.fn().mockReturnThis(), then: jest.fn().mockImplementation((resolve: (v: unknown) => unknown) => resolve({ data: {}, error: null })) };
            }),
            insert: jest.fn((data: unknown[]) => {
              capturedInsert = data;
              return { then: jest.fn().mockImplementation((resolve: (v: unknown) => unknown) => resolve({ data: {}, error: null })) };
            }),
            eq: jest.fn().mockReturnThis(),
          };
        }
      });

      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({ from: fromMock });

      const req = new NextRequest("http://localhost/api/ordenes-compra/oc-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "edit_items",
          items: [
            { producto_id: "24ab45db-484f-4e24-9c22-fe9c0894e2b5", cantidad_solicitada: 15 },
            { nombre_nuevo: "Producto Nuevo", cantidad_solicitada: 3 },
          ],
        }),
      });
      const res = await PATCH(req, { params: Promise.resolve({ id: "a57ace69-a5f4-4089-83e9-04d92c27dd43" }) });

      expect(res.status).toBe(200);
      expect(capturedDelete).toBe(true);
      expect(capturedInsert).toHaveLength(2);
      expect(capturedInsert[0]).toMatchObject({ producto_id: "24ab45db-484f-4e24-9c22-fe9c0894e2b5", cantidad_solicitada: 15 });
      expect(capturedInsert[0]).toHaveProperty("precio_unitario", null);
      expect(capturedInsert[1]).toMatchObject({ nombre_nuevo: "Producto Nuevo", cantidad_solicitada: 3 });
    });

    it("retorna 400 si la OC no está pendiente", async () => {
      (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
        from: jest.fn((table: string) => {
          if (table === "ordenes_compra") return makeOrdenBaseChain("enviada");
          if (table === "ordenes_compra_items") return makeItemsChain();
        }),
      });

      const req = new NextRequest("http://localhost/api/ordenes-compra/oc-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "edit_items",
          items: [{ producto_id: "24ab45db-484f-4e24-9c22-fe9c0894e2b5", cantidad_solicitada: 5 }],
        }),
      });
      const res = await PATCH(req, { params: Promise.resolve({ id: "a57ace69-a5f4-4089-83e9-04d92c27dd43" }) });

      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.error).toContain("pendientes");
    });
  });
});

