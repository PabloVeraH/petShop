import { GET, PATCH } from "@/app/api/ventas/[id]/route";
import { NextRequest, after } from "next/server";

jest.mock("@/lib/auth");
// Sesión de Clerk: storeAdmin de la tienda (el helper real de admin-check).
let mockClaims: Record<string, unknown> = { sub: "user-1", publicMetadata: { storeId: "store-1", storeAdmin: true } };
jest.mock("@clerk/nextjs/server", () => ({ auth: () => Promise.resolve({ sessionClaims: mockClaims }) }));
// usuarioDeshabilitado lo consulta autorizarCanales (PATCH /api/ventas/[id] y
// POST /api/notas-credito exigen admin desde QA 2026-09-27): usuario habilitado.
const mockDeshabilitado = jest.fn().mockResolvedValue(false);
jest.mock("@/lib/usuario-habilitado", () => ({ usuarioDeshabilitado: (...a: unknown[]) => mockDeshabilitado(...a) }));

jest.mock("@/lib/supabase");
jest.mock("@/lib/contabilidad/generador-asientos", () => ({
  crearAsiento: jest.fn().mockResolvedValue("asiento-id"),
  lineasAnulacionVentaCanal: jest.fn().mockReturnValue([]),
  lineasAnulacionVentaPagos: jest.fn().mockReturnValue([]),
  lineasAnulacionCOGS: jest.fn().mockReturnValue([]),
}));
jest.mock("next/server", () => {
  const actual = jest.requireActual("next/server");
  return {
    ...actual,
    // after() requiere request scope (lanza fuera de él). En tests llamamos a
    // PATCH() directamente sin request scope: ejecutamos el callback en el
    // momento, replicando el timing del código anterior.
    after: jest.fn((cb: () => void) => cb()),
  };
});
// withErrorLogging real; logAudit y registrarConsulta se observan (su INSERT
// se prueba en tests/unit/lib/audit-registro.test.ts).
const mockLogAudit = jest.fn().mockResolvedValue(undefined);
const mockRegistrarConsulta = jest.fn();
jest.mock("@/lib/audit", () => ({
  ...jest.requireActual("@/lib/audit"),
  logAudit: (...a: unknown[]) => mockLogAudit(...a),
  registrarConsulta: (...a: unknown[]) => mockRegistrarConsulta(...a),
}));

import * as contabilidad from "@/lib/contabilidad/generador-asientos";

import * as authModule from "@/lib/auth";
import * as supabaseModule from "@/lib/supabase";
import { netoDesdeBruto } from "@/lib/tax";

describe("GET /api/ventas/[id]", () => {
  const mockStoreId = "store-1";
  const mockVentaId = "venta-1";

  beforeEach(() => {
    jest.clearAllMocks();
    (authModule.getStoreId as jest.Mock).mockResolvedValue({ storeId: mockStoreId });
  });

  it("obtiene venta con items, cliente y worker", async () => {
    const ventaChain = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({
        data: {
          id: mockVentaId,
          numero_comprobante: "20260417-ABC123",
          subtotal: 20000,
          descuento: 1000,
          impuesto: 2520,
          total: 21520,
          metodo_pago: "efectivo",
          estado: "pagada",
          created_at: "2026-04-17T10:00:00Z",
          worker_clerk_id: "clerk-pedro",
          clientes: { id: "cli-1", nombre: "Juan", rut: "12345678-K", telefono: "98765432" },
        },
        error: null,
      }),
    };

    const workerChain = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({
        data: { nombre: "Pedro", email: "pedro@example.com" },
        error: null,
      }),
    };

    const itemsChain = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockResolvedValue({
        data: [
          {
            id: "item-1",
            cantidad: 2,
            precio_unitario: 10000,
            subtotal: 20000,
            productos: { nombre: "Producto A", sku: "SKU-A" },
          },
        ],
        error: null,
      }),
    };

    let callCount = 0;
    (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
      from: jest.fn((table: string) => {
        callCount++;
        if (table === "ventas") return ventaChain;
        if (table === "clerk_users") return workerChain;
        return itemsChain;
      }),
    });

    const req = new NextRequest("http://localhost/api/ventas/venta-1");
    const res = await GET(req, { params: Promise.resolve({ id: mockVentaId }) });
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.numero_comprobante).toBe("20260417-ABC123");
    expect(data.clientes.nombre).toBe("Juan");
    expect(data.worker.nombre).toBe("Pedro");
    expect(data.items).toHaveLength(1);
    expect(data.items[0].productos.nombre).toBe("Producto A");
  });

  it("I-764: abrir el recibo queda registrado como consulta (VIEW) de esa venta", async () => {
    (authModule.getStoreId as jest.Mock).mockResolvedValue({ storeId: mockStoreId, userId: "user-1" });
    const chain = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({
        data: { id: mockVentaId, numero_comprobante: "20260417-ABC123", total: 1000, created_at: "2026-04-17T10:00:00Z", worker_clerk_id: null },
        error: null,
      }),
    };
    (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
      from: jest.fn((t: string) => (t === "ventas" ? chain : { select: jest.fn().mockReturnThis(), eq: jest.fn().mockResolvedValue({ data: [], error: null }) })),
    });

    const req = new NextRequest("http://localhost/api/ventas/venta-1");
    const res = await GET(req, { params: Promise.resolve({ id: mockVentaId }) });

    expect(res.status).toBe(200);
    expect(mockRegistrarConsulta).toHaveBeenCalledTimes(1);
    expect(mockRegistrarConsulta).toHaveBeenCalledWith(req, expect.objectContaining({
      storeId: mockStoreId,
      userId: "user-1",
      entityType: "venta",
      entityId: mockVentaId,
    }));
  });

  // I-808 — el detalle (/sales/[id]) decide con `canal` si avisa "Emitir
  // boleta SII": las ventas de canal externo las cobra la plataforma.
  it("I-808: devuelve el canal de la venta (columna pedida explícitamente) y sigue filtrando por la tienda", async () => {
    (authModule.getStoreId as jest.Mock).mockResolvedValue({ storeId: mockStoreId, userId: "user-1" });
    const chain = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({
        data: { id: mockVentaId, numero_comprobante: "N-1", total: 1000, canal: "rappi", created_at: "2026-04-17T10:00:00Z", worker_clerk_id: null },
        error: null,
      }),
    };
    (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
      from: jest.fn((t: string) => (t === "ventas" ? chain : { select: jest.fn().mockReturnThis(), eq: jest.fn().mockResolvedValue({ data: [], error: null }) })),
    });

    const res = await GET(new NextRequest("http://localhost/api/ventas/venta-1"), { params: Promise.resolve({ id: mockVentaId }) });

    expect(res.status).toBe(200);
    expect((await res.json()).canal).toBe("rappi");
    expect(chain.select.mock.calls[0][0]).toMatch(/\bcanal\b/);
    expect(chain.eq).toHaveBeenCalledWith("store_id", mockStoreId);
  });

  // I-840 — notas internas (migración 094): el detalle las pide y las devuelve.
  it("I-840: devuelve las notas internas de la venta (columna pedida explícitamente)", async () => {
    (authModule.getStoreId as jest.Mock).mockResolvedValue({ storeId: mockStoreId, userId: "user-1" });
    const chain = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({
        data: { id: mockVentaId, numero_comprobante: "N-1", total: 1000, notas: "Cliente retira mañana", created_at: "2026-04-17T10:00:00Z", worker_clerk_id: null },
        error: null,
      }),
    };
    (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
      from: jest.fn((t: string) => (t === "ventas" ? chain : { select: jest.fn().mockReturnThis(), eq: jest.fn().mockResolvedValue({ data: [], error: null }) })),
    });
    const res = await GET(new NextRequest("http://localhost/api/ventas/venta-1"), { params: Promise.resolve({ id: mockVentaId }) });
    expect(res.status).toBe(200);
    expect((await res.json()).notas).toBe("Cliente retira mañana");
    expect(chain.select.mock.calls[0][0]).toMatch(/\bnotas\b/);
    expect(chain.eq).toHaveBeenCalledWith("store_id", mockStoreId);
  });

  it("retorna 404 si venta no existe", async () => {
    const ventaChain = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({
        data: null,
        error: { message: "not found" },
      }),
    };

    (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
      from: jest.fn().mockReturnValue(ventaChain),
    });

    const req = new NextRequest("http://localhost/api/ventas/venta-no-existe");
    const res = await GET(req, { params: Promise.resolve({ id: "venta-no-existe" }) });
    const data = await res.json();

    expect(res.status).toBe(404);
    expect(data.error).toContain("no encontrada");
    // Venta inexistente u otra tienda: no se registra consulta.
    expect(mockRegistrarConsulta).not.toHaveBeenCalled();
  });

  it("retorna 401 sin autenticación", async () => {
    (authModule.getStoreId as jest.Mock).mockResolvedValue(null);

    const req = new NextRequest("http://localhost/api/ventas/venta-1");
    const res = await GET(req, { params: Promise.resolve({ id: mockVentaId }) });

    expect(res.status).toBe(401);
  });

  it("respeta store_id (no puede ver venta de otra tienda)", async () => {
    const ventaChain = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({
        data: null,
        error: { message: "not found" },
      }),
    };

    (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
      from: jest.fn().mockReturnValue(ventaChain),
    });

    const req = new NextRequest("http://localhost/api/ventas/venta-otra-tienda");
    const res = await GET(req, { params: Promise.resolve({ id: "venta-otra-tienda" }) });

    expect(res.status).toBe(404);
  });

  it("retorna items vacío si no hay venta_items", async () => {
    const ventaChain = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({
        data: {
          id: mockVentaId,
          numero_comprobante: "20260417-ABC123",
          subtotal: 0,
          descuento: 0,
          impuesto: 0,
          total: 0,
          metodo_pago: "efectivo",
          estado: "pendiente",
          created_at: "2026-04-17T10:00:00Z",
          clientes: null,
          worker_clerk_id: null,
        },
        error: null,
      }),
    };

    const itemsChain = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockResolvedValue({
        data: null,
        error: { message: "no items" },
      }),
    };

    let callCount = 0;
    (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
      from: jest.fn((table: string) => {
        callCount++;
        if (callCount === 1) return ventaChain;
        return itemsChain;
      }),
    });

    const req = new NextRequest("http://localhost/api/ventas/venta-1");
    const res = await GET(req, { params: Promise.resolve({ id: mockVentaId }) });
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.items).toEqual([]);
    expect(data.worker).toBeNull();
  });
});

// ── PATCH /api/ventas/[id] — Anular venta ─────────────────────────────────────
//
// Desde la migración 053, toda la lógica de anulación (reclamo atómico de
// estado, restauración de stock, decremento de fidelización, cancelación de
// NCs activas y reversión de saldo_a_favor) vive en la función SQL
// anular_venta_tx, llamada en una única transacción vía RPC — ver
// migrations/053_anular_venta_tx.sql. La ruta ya NO contiene esa lógica de
// negocio: solo llama al RPC, mapea el error a un status HTTP, consulta los
// pagos de la venta (única fuente del monto pagado con NC/saldo — necesario
// para el espejo contable de lineasAnulacionVentaConNc, ticket
// 6a5f9ad3fbf979e68251d40e) y usa venta/costo_total del resultado para los
// asientos contables (fire-and-forget). Estos tests verifican el CONTRATO
// de la ruta con el RPC (parámetros, mapeo de errores, uso de la respuesta)
// — la corrección de la lógica de negocio NC-aware (stock parcial,
// fidelización neta, reversión de saldo, reclamo atómico ante concurrencia)
// se verificó directamente contra la función real en Supabase
// (infraestructura real, no mock — ver migrations/053_anular_venta_tx.sql y
// AGENTS.md §22.5/§22.6 para el detalle de los escenarios verificados). Los
// IDs I-328 a I-336, que antes probaban esa lógica vía mocks de .from(), se
// retiran de este archivo por la misma razón: dejaron de ejercitar código
// de la ruta.

function mockAnularVentaTxSuccess(overrides: Record<string, unknown> = {}, costoTotal = 0) {
  return {
    data: {
      venta: {
        id: "venta-1",
        estado: "anulada",
        total: 20000,
        impuesto: 2520,
        metodo_pago: "efectivo",
        canal: "pos",
        numero_comprobante: "20260417-ABC123",
        created_at: "2026-04-17T10:00:00Z",
        ...overrides,
      },
      costo_total: costoTotal,
    },
    error: null,
  };
}

function mockAnularVentaTxError(message: string) {
  return { data: null, error: { message } };
}

describe("PATCH /api/ventas/[id] - Anular venta", () => {
  const mockStoreId = "store-1";
  const mockVentaId = "venta-1";
  const mockUserId = "user-1";

  let mockRpc: jest.Mock;
  let mockPagosChain: Record<string, unknown>;

  // La ruta consulta pagos de la venta (select → eq → eq → await directo,
  // sin .single()) para decidir el builder del contra-asiento.
  function makePagosChain(pagos: Array<{ metodo: string; monto: number }>) {
    const c = {
      select: jest.fn(),
      eq: jest.fn(),
      then: (resolve: (v: unknown) => void) => resolve({ data: pagos, error: null }),
    };
    c.select.mockReturnValue(c);
    c.eq.mockReturnValue(c);
    return c;
  }

  // El asiento se construye dentro de una IIFE fire-and-forget que primero
  // hace await del lookup de pagos — hay que drenar la microtask queue antes
  // de verificar los mocks de contabilidad.
  const flushMicrotasks = () => new Promise((resolve) => setTimeout(resolve, 0));

  beforeEach(() => {
    jest.clearAllMocks();
    (authModule.getStoreId as jest.Mock).mockResolvedValue({ storeId: mockStoreId, userId: mockUserId });
    mockRpc = jest.fn().mockResolvedValue(mockAnularVentaTxSuccess());
    mockPagosChain = makePagosChain([]);
    (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
      from: jest.fn((table: string) => {
        if (table === "pagos") return mockPagosChain;
        throw new Error(`[test] la ruta no debería llamar a .from("${table}") — toda la lógica vive en el RPC (excepto el lookup de pagos para el espejo NC)`);
      }),
      rpc: mockRpc,
    });
  });

  function makeReq(body: object = { action: "anular" }) {
    return new NextRequest("http://localhost/api/ventas/venta-1", {
      method: "PATCH",
      body: JSON.stringify(body),
    });
  }

  it("llama a anular_venta_tx con store_id, venta_id y user_id correctos", async () => {
    await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });

    expect(mockRpc).toHaveBeenCalledWith("anular_venta_tx", {
      p_store_id: mockStoreId,
      p_venta_id: mockVentaId,
      p_user_id: mockUserId,
    });
  });

  it("anula venta exitosamente y genera asientos contables (ingreso + COGS)", async () => {
    mockRpc.mockResolvedValue(mockAnularVentaTxSuccess({}, 10000));

    const res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });
    const data = await res.json();
    await flushMicrotasks();

    expect(res.status).toBe(200);
    expect(data.estado).toBe("anulada");

    expect(contabilidad.crearAsiento).toHaveBeenCalledTimes(2);
    expect(contabilidad.lineasAnulacionVentaCanal).toHaveBeenCalledWith({
      canal: "pos",
      metodoPago: "efectivo",
      montoNeto: 17480,
      iva: 2520,
      total: 20000,
    });
    // El reverso COGS usa el costo_total devuelto por el RPC — la ruta ya no
    // lo calcula, solo lo pasa (la exclusión NC-aware ocurre dentro del RPC).
    expect(contabilidad.lineasAnulacionCOGS).toHaveBeenCalledWith(netoDesdeBruto(10000));
    expect(contabilidad.crearAsiento).toHaveBeenNthCalledWith(1, expect.objectContaining({
      storeId: mockStoreId,
      tipoMovimiento: "ANULACION_VENTA",
      referenciaNomero: "20260417-ABC123",
      fecha: "2026-04-17",
    }));
    expect(contabilidad.crearAsiento).toHaveBeenNthCalledWith(2, expect.objectContaining({
      storeId: mockStoreId,
      tipoMovimiento: "ANULACION_VENTA",
      descripcion: expect.stringContaining("COGS"),
      fecha: "2026-04-17",
    }));
  });

  // I-493: REGRESIÓN — mismo patrón que I-491 (ticket Trello
  // 6a77e779358cdccca29dc3e3): el asiento de anulación y su reverso de COGS
  // son dos crearAsiento() secuenciales dentro del mismo callback. Antes de
  // este fix vivían en un IIFE fire-and-forget sin after()/waitUntil, que en
  // serverless podía quedar congelado a mitad de ejecución y dejar la
  // anulación con el asiento de reverso de ingreso pero sin el reverso de
  // COGS. Ahora el bloque se agenda con after(), que garantiza que la
  // plataforma espere a que ambos asientos se creen tras responder.
  it("I-493: REGRESIÓN — anulación con costo agenda el asiento contable vía after() y crea ambos asientos", async () => {
    mockRpc.mockResolvedValue(mockAnularVentaTxSuccess({}, 10000));

    const res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });
    await flushMicrotasks();

    expect(res.status).toBe(200);
    expect(after).toHaveBeenCalledTimes(1);
    expect(contabilidad.crearAsiento).toHaveBeenCalledTimes(2);
  });

  it("no genera reverso COGS cuando costo_total es 0 (sin stock que restaurar)", async () => {
    mockRpc.mockResolvedValue(mockAnularVentaTxSuccess({}, 0));

    const res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });
    await flushMicrotasks();
    expect(res.status).toBe(200);
    expect(contabilidad.crearAsiento).toHaveBeenCalledTimes(1);
    expect(contabilidad.lineasAnulacionCOGS).not.toHaveBeenCalled();
  });

  // I-437 — REGRESIÓN (ticket Trello 6a5f9ad3fbf979e68251d40e): anular una
  // venta pagada 100% con nota de crédito acreditaba el TOTAL a Banco (porque
  // venta.metodo_pago='nota_credito' ≠ 'efectivo' → lineasAnulacionVentaCanal
  // elige BANCO) aunque ese dinero nunca entró al banco — inflando la cuenta
  // (posible saldo negativo) y dejando Saldos a Favor sin reacreditar.
  it("I-437: venta pagada 100% con NC → reverso acredita Saldos a Favor, no Caja/Banco", async () => {
    mockPagosChain = makePagosChain([{ metodo: "nota_credito", monto: 20000 }]);

    const res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });
    await flushMicrotasks();
    expect(res.status).toBe(200);

    // Espejo por pagos (093): la NC se reacredita a Saldos a Favor
    // (cuentaDeMetodoPago; la cuenta exacta se prueba en contabilidad-generador).
    expect(contabilidad.lineasAnulacionVentaPagos).toHaveBeenCalledWith({
      pagos: [{ metodo: "nota_credito", monto: 20000 }],
      montoNeto: 17480,
      iva: 2520,
    });
    expect(contabilidad.lineasAnulacionVentaCanal).not.toHaveBeenCalled();
  });

  // I-438 — misma regresión, variante pago mixto: el crédito va a Saldos a
  // Favor y solo el resto pagado en dinero revierte a la cuenta del método
  // del pago resto (tarjeta → Banco).
  it("I-438: venta mixta (NC + tarjeta) → reverso espejo: Saldos a Favor por NC y Banco solo por el resto", async () => {
    mockPagosChain = makePagosChain([
      { metodo: "nota_credito", monto: 12000 },
      { metodo: "tarjeta", monto: 8000 },
    ]);

    const res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });
    await flushMicrotasks();
    expect(res.status).toBe(200);

    expect(contabilidad.lineasAnulacionVentaPagos).toHaveBeenCalledWith({
      pagos: [
        { metodo: "nota_credito", monto: 12000 },
        { metodo: "tarjeta", monto: 8000 },
      ],
      montoNeto: 17480,
      iva: 2520,
    });
    expect(contabilidad.lineasAnulacionVentaCanal).not.toHaveBeenCalled();
  });

  // Contracara de I-437/I-438: una venta pagada solo en dinero también se
  // reversa espejando su pago (desde la 093 todo el POS usa el espejo por
  // pagos; un pago en efectivo vuelve a Caja, igual que con el builder de
  // canal).
  it("I-438b: venta pagada solo en efectivo → reverso espejo por pagos", async () => {
    mockPagosChain = makePagosChain([{ metodo: "efectivo", monto: 20000 }]);

    const res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });
    await flushMicrotasks();
    expect(res.status).toBe(200);

    expect(contabilidad.lineasAnulacionVentaPagos).toHaveBeenCalledWith({
      pagos: [{ metodo: "efectivo", monto: 20000 }],
      montoNeto: 17480,
      iva: 2520,
    });
    expect(contabilidad.lineasAnulacionVentaCanal).not.toHaveBeenCalled();
  });

  // I-800 — REGRESIÓN (pago mixto): con dos pagos en dinero, el reverso usaba
  // solo el primero (.find) y el segundo quedaba sin reversar. Ahora se
  // espeja CADA pago.
  it("I-800: venta mixta efectivo + débito → el reverso incluye ambos pagos", async () => {
    mockPagosChain = makePagosChain([
      { metodo: "efectivo", monto: 5000 },
      { metodo: "debito", monto: 15000 },
    ]);

    const res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });
    await flushMicrotasks();
    expect(res.status).toBe(200);

    expect(contabilidad.lineasAnulacionVentaPagos).toHaveBeenCalledWith({
      pagos: [
        { metodo: "efectivo", monto: 5000 },
        { metodo: "debito", monto: 15000 },
      ],
      montoNeto: 17480,
      iva: 2520,
    });
  });

  // I-801 — datos antiguos: si los pagos no suman el total (p. ej. pagos
  // sueltos de /api/pagos), el espejo quedaría descuadrado y crearAsiento lo
  // rechazaría; se usa el reverso de un solo método, como antes. Canal externo:
  // siempre la CxC del canal.
  it("I-801: pagos que no suman el total, o canal externo → reverso de un solo método", async () => {
    mockPagosChain = makePagosChain([{ metodo: "efectivo", monto: 12000 }]);
    let res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });
    await flushMicrotasks();
    expect(res.status).toBe(200);
    expect(contabilidad.lineasAnulacionVentaPagos).not.toHaveBeenCalled();
    expect(contabilidad.lineasAnulacionVentaCanal).toHaveBeenCalledTimes(1);

    jest.clearAllMocks();
    mockRpc.mockResolvedValue(mockAnularVentaTxSuccess({ canal: "rappi", metodo_pago: "plataforma" }));
    mockPagosChain = makePagosChain([{ metodo: "plataforma", monto: 20000 }]);
    res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });
    await flushMicrotasks();
    expect(res.status).toBe(200);
    expect(contabilidad.lineasAnulacionVentaPagos).not.toHaveBeenCalled();
    expect(contabilidad.lineasAnulacionVentaCanal).toHaveBeenCalledWith(expect.objectContaining({ canal: "rappi" }));
  });

  // REGRESIÓN: Estado de Resultado incluía venta anulada como ingreso cuando
  // la anulación ocurre en un período (mes) distinto al de la venta original.
  // El contra-asiento debe fechearse con venta.created_at, NO con la fecha
  // de hoy — de lo contrario el reverso cae en el mes de la anulación y
  // nunca netea contra el asiento original del mes de la venta.
  it("I-305: REGRESIÓN — contra-asiento de anulación usa la fecha ORIGINAL de la venta, no la fecha de hoy", async () => {
    const ventaAntigua = "2026-01-15T10:00:00Z"; // mes distinto al mes actual (julio 2026)
    mockRpc.mockResolvedValue(mockAnularVentaTxSuccess({
      total: 10000, impuesto: 1596, numero_comprobante: "20260115-XYZ", created_at: ventaAntigua,
    }));

    const res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });
    await flushMicrotasks();
    expect(res.status).toBe(200);

    expect(contabilidad.crearAsiento).toHaveBeenCalledWith(
      expect.objectContaining({ fecha: "2026-01-15" })
    );
    const fechasUsadas = (contabilidad.crearAsiento as jest.Mock).mock.calls.map((c) => c[0].fecha);
    expect(fechasUsadas.every((f) => f === "2026-01-15")).toBe(true);
  });

  it("retorna 404 si venta no existe", async () => {
    mockRpc.mockResolvedValue(mockAnularVentaTxError("Venta no encontrada"));

    const res = await PATCH(makeReq(), { params: Promise.resolve({ id: "venta-no-existe" }) });
    const data = await res.json();

    expect(res.status).toBe(404);
    expect(data.error).toContain("no encontrada");
    expect(contabilidad.crearAsiento).not.toHaveBeenCalled();
  });

  // I-411: cubre tanto la doble-anulación secuencial (click repetido) como la
  // concurrente (dos requests simultáneos para la misma venta) — el reclamo
  // atómico dentro de anular_venta_tx (UPDATE ... WHERE estado != 'anulada')
  // produce el mismo error en ambos casos, así que un solo status HTTP (409)
  // cubre ambas variantes correctamente sin distinguirlas.
  it("I-411: retorna 409 si la venta ya está anulada (incluye anulación concurrente)", async () => {
    mockRpc.mockResolvedValue(mockAnularVentaTxError("La venta ya está anulada"));

    const res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });
    const data = await res.json();

    expect(res.status).toBe(409);
    expect(data.error).toContain("ya está anulada");
    expect(contabilidad.crearAsiento).not.toHaveBeenCalled();
  });

  it("I-761: la anulación queda en auditoría con quién, qué venta y el monto", async () => {
    const res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });

    expect(res.status).toBe(200);
    expect(mockLogAudit).toHaveBeenCalledTimes(1);
    expect(mockLogAudit).toHaveBeenCalledWith(expect.objectContaining({
      storeId: mockStoreId,
      userId: mockUserId,
      action: "UPDATE",
      entityType: "venta",
      entityId: mockVentaId,
      newValues: { estado: "anulada", total: 20000 },
    }));
    expect(mockLogAudit.mock.calls[0][0].result).toBeUndefined();
  });

  it("I-762: un intento de anulación rechazado (ya anulada) queda en auditoría como failure", async () => {
    mockRpc.mockResolvedValue(mockAnularVentaTxError("La venta ya está anulada"));

    const res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });

    expect(res.status).toBe(409);
    expect(mockLogAudit).toHaveBeenCalledTimes(1);
    expect(mockLogAudit).toHaveBeenCalledWith(expect.objectContaining({
      storeId: mockStoreId,
      userId: mockUserId,
      action: "UPDATE",
      entityType: "venta",
      entityId: mockVentaId,
      result: "failure",
      errorMessage: "La venta ya está anulada",
    }));
  });

  it("retorna 400 si action no es válido", async () => {
    const req = makeReq({ action: "rechazar" });
    const res = await PATCH(req, { params: Promise.resolve({ id: mockVentaId }) });
    const data = await res.json();

    expect(res.status).toBe(400);
    expect(data.error).toContain("no válida");
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("retorna 401 sin autenticación", async () => {
    (authModule.getStoreId as jest.Mock).mockResolvedValue(null);

    const res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });
    expect(res.status).toBe(401);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  // SEC-11 — REGRESIÓN (QA 2026-09-27): con la sesión de un storeWorker el PATCH
  // anulaba la venta (200) y restituía stock, aunque /sales le está negada.
  // Regla del negocio: anular es solo storeAdmin/systemAdmin de la tienda.
  describe("SEC-11: anular exige storeAdmin/systemAdmin", () => {
    afterEach(() => {
      mockClaims = { sub: "user-1", publicMetadata: { storeId: "store-1", storeAdmin: true } };
      mockDeshabilitado.mockResolvedValue(false);
    });

    it("SEC-11: storeWorker → 403 sin llamar a anular_venta_tx", async () => {
      mockClaims = { sub: "user-1", publicMetadata: { storeId: "store-1", storeWorker: true } };
      const res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });
      expect(res.status).toBe(403);
      expect(mockRpc).not.toHaveBeenCalled();
    });

    // I-763: el 403 lo registra withErrorLogging (acceso denegado, ver
    // U-230); la ruta no anota una anulación que no ocurrió.
    it("I-763: storeWorker → 403 deja el acceso denegado en auditoría y ninguna anulación", async () => {
      mockClaims = { sub: "user-1", publicMetadata: { storeId: "store-1", storeWorker: true } };
      const res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });
      expect(res.status).toBe(403);
      // withErrorLogging real → after() (ejecutado en el acto por el mock) →
      // getStoreId + INSERT en audit_logs; se drena la cadena de promesas.
      await new Promise((r) => setImmediate(r));
      const fromCalls = ((supabaseModule.createServiceClient as jest.Mock).mock.results
        .map((r) => (r.value as { from: jest.Mock }).from.mock.calls)).flat();
      expect(fromCalls).toContainEqual(["audit_logs"]);
      expect(mockLogAudit).not.toHaveBeenCalled();
    });

    it("SEC-11: sesión sin publicMetadata → 403", async () => {
      mockClaims = { sub: "user-1" };
      const res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });
      expect(res.status).toBe(403);
      expect(mockRpc).not.toHaveBeenCalled();
    });

    it("SEC-11: storeAdmin de OTRA tienda → 403", async () => {
      mockClaims = { sub: "user-1", publicMetadata: { storeId: "store-2", storeAdmin: true } };
      const res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });
      expect(res.status).toBe(403);
      expect(mockRpc).not.toHaveBeenCalled();
    });

    it("SEC-11: admin deshabilitado → 403", async () => {
      mockDeshabilitado.mockResolvedValue(true);
      const res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });
      expect(res.status).toBe(403);
      expect(mockRpc).not.toHaveBeenCalled();
    });

    it("SEC-11: storeAdmin y systemAdmin de la tienda → 200 y anula", async () => {
      let res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });
      expect(res.status).toBe(200);
      expect(mockRpc).toHaveBeenCalledWith("anular_venta_tx", expect.objectContaining({ p_store_id: mockStoreId }));

      mockClaims = { sub: "user-1", publicMetadata: { systemAdmin: true } };
      mockRpc.mockClear();
      res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });
      expect(res.status).toBe(200);
      expect(mockRpc).toHaveBeenCalledWith("anular_venta_tx", expect.anything());
    });
  });

  // I-412: cualquier error del RPC que no sea "no encontrada" ni "ya está
  // anulada" (ej. una violación de constraint dentro de la transacción) se
  // trata como error interno genérico — la transacción ya hizo ROLLBACK
  // automático en Postgres, así que no hay estado parcial que reportar con
  // más detalle.
  it("I-412: retorna 500 ante un error inesperado del RPC (rollback automático de la transacción)", async () => {
    mockRpc.mockResolvedValue(mockAnularVentaTxError("insert or update on table violates foreign key constraint"));

    const res = await PATCH(makeReq(), { params: Promise.resolve({ id: mockVentaId }) });
    expect(res.status).toBe(500);
    const data = await res.json();
    expect(data.error).toContain("Error interno del servidor");
  });
});

// SEC-14 — QA 2026-09-27: GET /api/ventas/[id] para el worker (recibo del
// POS). Regla del negocio: ventas de su tienda creadas HOY (en el POS puede
// elegirse otro vendedor) o, si son antiguas, aquellas en que él es el
// vendedor. Otra venta → 404 (no confirma que exista). Admin: cualquiera.
describe("SEC-14: GET /api/ventas/[id] — alcance del worker", () => {
  const WORKER = "user-worker";
  const ANTIGUA = "2025-01-15T15:00:00Z";

  function montar(venta: Record<string, unknown>) {
    const ventaChain = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn().mockResolvedValue({ data: { id: "venta-1", estado: "completada", total: 1000, ...venta }, error: null }),
    };
    let columnas = "";
    const vendedor: Record<string, jest.Mock> = {
      select: jest.fn((cols: string) => { columnas = cols; return vendedor; }),
      eq: jest.fn().mockReturnThis(),
      single: jest.fn(async () => ({
        data: columnas.includes("email") ? { nombre: "Ana Admin", email: "ana@x.cl" } : { nombre: "Ana Admin" },
        error: null,
      })),
    };
    const lista = {
      select: jest.fn().mockReturnThis(),
      eq: jest.fn().mockResolvedValue({ data: [], error: null }),
    };
    (supabaseModule.createServiceClient as jest.Mock).mockReturnValue({
      from: jest.fn((t: string) => (t === "ventas" ? ventaChain : t === "clerk_users" ? vendedor : lista)),
    });
    return ventaChain;
  }
  const get = () => GET(new NextRequest("http://localhost/api/ventas/venta-1"), { params: Promise.resolve({ id: "venta-1" }) });

  beforeEach(() => {
    jest.clearAllMocks();
    (authModule.getStoreId as jest.Mock).mockResolvedValue({ storeId: "store-1", userId: WORKER });
    mockClaims = { sub: WORKER, publicMetadata: { storeId: "store-1", storeWorker: true } };
  });
  afterEach(() => {
    mockClaims = { sub: "user-1", publicMetadata: { storeId: "store-1", storeAdmin: true } };
    mockDeshabilitado.mockResolvedValue(false);
  });

  it("SEC-14: venta de hoy de OTRO vendedor → 200 (recibo del cajero)", async () => {
    const chain = montar({ created_at: new Date().toISOString(), worker_clerk_id: "otro-vendedor" });
    expect((await get()).status).toBe(200);
    expect(chain.eq).toHaveBeenCalledWith("store_id", "store-1");
  });

  it("SEC-14: venta antigua en que él es el vendedor → 200", async () => {
    montar({ created_at: ANTIGUA, worker_clerk_id: WORKER });
    expect((await get()).status).toBe(200);
  });

  it("SEC-14: venta antigua de otro vendedor (o sin vendedor) → 404 genérico", async () => {
    montar({ created_at: ANTIGUA, worker_clerk_id: "otro-vendedor" });
    const res = await get();
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Venta no encontrada" });
    montar({ created_at: ANTIGUA, worker_clerk_id: null });
    expect((await get()).status).toBe(404);
  });

  it("SEC-14: admin lee cualquier venta de su tienda, aunque sea antigua y de otro", async () => {
    mockClaims = { sub: "user-1", publicMetadata: { storeId: "store-1", storeAdmin: true } };
    montar({ created_at: ANTIGUA, worker_clerk_id: "otro-vendedor" });
    expect((await get()).status).toBe(200);
  });

  // SEC-15 — QA 2026-09-27: el worker leía el email del vendedor. Solo el
  // nombre (lo que muestra el recibo); el admin sigue viendo el email.
  it("SEC-15: el worker recibe el vendedor sin email; el admin, con email", async () => {
    montar({ created_at: new Date().toISOString(), worker_clerk_id: "otro-vendedor" });
    let body = await (await get()).json();
    expect(body.worker).toEqual({ nombre: "Ana Admin" });
    expect(JSON.stringify(body)).not.toContain("ana@x.cl");

    mockClaims = { sub: "user-1", publicMetadata: { storeId: "store-1", storeAdmin: true } };
    montar({ created_at: new Date().toISOString(), worker_clerk_id: "otro-vendedor" });
    body = await (await get()).json();
    expect(body.worker).toEqual({ nombre: "Ana Admin", email: "ana@x.cl" });
  });

  it("SEC-14: worker deshabilitado → 403", async () => {
    mockDeshabilitado.mockResolvedValue(true);
    montar({ created_at: new Date().toISOString(), worker_clerk_id: WORKER });
    expect((await get()).status).toBe(403);
  });
});

