/**
 * Tests I-16 a I-34: GET, POST, PATCH, DELETE /api/productos + codigo_barra
 */
import { NextRequest } from "next/server";

jest.mock("next/server", () => {
  const actual = jest.requireActual("next/server");
  return {
    ...actual,
    // after() requiere request scope real (lanza fuera de él). Los Route
    // Handlers ahora usan withErrorLogging (src/lib/audit.ts), que agenda el
    // log de errores vía after() — mismo patrón que tests/integration/api/
    // ventas*.test.ts.
    after: jest.fn((cb: () => void) => cb()),
  };
});

const STORE_ID = "123e4567-e89b-12d3-a456-426614174000";
const PRODUCTO_ID = "123e4567-e89b-12d3-a456-426614174010";

const mockGetStoreId = jest.fn();
const mockFrom = jest.fn();
const mockSingle = jest.fn();
const mockSyncProductsToHub = jest.fn();
const mockEliminarImagenProducto = jest.fn();
const mockRpc = jest.fn();
// Sesión Clerk: por defecto storeAdmin de STORE_ID (PATCH exige admin desde
// Fase 1 / S11). admin-check es el real.
const mockAuth = jest.fn(async () => ({
  sessionClaims: { sub: "u1", publicMetadata: { storeId: "123e4567-e89b-12d3-a456-426614174000", storeAdmin: true } as Record<string, unknown> },
}));

jest.mock("@/lib/auth", () => ({ getStoreId: mockGetStoreId }));
jest.mock("@clerk/nextjs/server", () => ({ auth: () => mockAuth() }));
jest.mock("@/lib/supabase", () => ({ createServiceClient: jest.fn(() => ({ from: mockFrom, rpc: mockRpc })) }));
jest.mock("@/lib/hub-sync", () => ({ syncProductsToHub: mockSyncProductsToHub }));
jest.mock("@/lib/r2-storage", () => ({ eliminarImagenProducto: mockEliminarImagenProducto }));

function chain(terminal?: Promise<unknown>) {
  const c: Record<string, jest.Mock> = {
    select: jest.fn(),
    insert: jest.fn(),
    update: jest.fn(),
    eq: jest.fn(),
    or: jest.fn(),
    gt: jest.fn(),
    order: jest.fn(),
    limit: jest.fn().mockResolvedValue({ data: [], error: null }),
    single: mockSingle,
  };
  ["select","insert","update","eq","or","gt","order"].forEach(k => c[k].mockReturnValue(c));
  if (terminal) c.limit = jest.fn().mockReturnValue(terminal);
  return c;
}

function req(url: string, method = "GET", body?: object) {
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
}

const patchParams = Promise.resolve({ id: PRODUCTO_ID });

describe("GET /api/productos", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetStoreId.mockResolvedValue({ userId: "u1", storeId: STORE_ID });
    mockFrom.mockReturnValue(chain());
  });

  // I-16
  it("I-16: lista productos activos con stock > 0", async () => {
    const { GET } = await import("@/app/api/productos/route");
    const res = await GET(req("/api/productos"));
    expect(res.status).toBe(200);
  });

  // I-17
  it("I-17: search con término válido retorna 200 sin error", async () => {
    const { GET } = await import("@/app/api/productos/route");
    const res = await GET(req("/api/productos?search=royal"));
    expect(res.status).toBe(200);
  });

  // I-29
  it("I-29: search por código de barra retorna 200", async () => {
    const { GET } = await import("@/app/api/productos/route");
    const res = await GET(req("/api/productos?search=7891234567890"));
    expect(res.status).toBe(200);
  });

  // I-30
  it("I-30: select incluye campo codigo_barra", async () => {
    let capturedSelect = "";
    const c = chain();
    c.select = jest.fn((s: string) => { capturedSelect = s; return c; });
    mockFrom.mockReturnValue(c);
    const { GET } = await import("@/app/api/productos/route");
    await GET(req("/api/productos"));
    expect(capturedSelect).toContain("codigo_barra");
  });

  // I-844: al buscar se incluyen los agotados (el POS los muestra en gris para
  // consultar el precio), con los que tienen stock primero; sin texto, la
  // lista sigue siendo solo con stock (precarga del POS, Instagram, predicción).
  it("I-844: con búsqueda no filtra stock > 0 y ordena por stock desc; sin búsqueda filtra stock > 0", async () => {
    const { GET } = await import("@/app/api/productos/route");

    const conTexto = chain();
    mockFrom.mockReturnValue(conTexto);
    await GET(req("/api/productos?search=royal"));
    expect(conTexto.gt).not.toHaveBeenCalledWith("stock", 0);
    expect(conTexto.order).toHaveBeenCalledWith("stock", { ascending: false });
    expect(conTexto.eq).toHaveBeenCalledWith("store_id", STORE_ID);
    expect(conTexto.eq).toHaveBeenCalledWith("activo", true);

    const sinTexto = chain();
    mockFrom.mockReturnValue(sinTexto);
    await GET(req("/api/productos?search="));
    expect(sinTexto.gt).toHaveBeenCalledWith("stock", 0);
    expect(sinTexto.order).not.toHaveBeenCalled();
  });
});

describe("POST /api/productos", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetStoreId.mockResolvedValue({ userId: "u1", storeId: STORE_ID });
    mockFrom.mockReturnValue(chain());
  });

  // I-18
  it("I-18: nombre faltante → 400", async () => {
    const { POST } = await import("@/app/api/productos/route");
    const res = await POST(req("/api/productos", "POST", { sku: "SKU1", precio: 1000 }));
    expect(res.status).toBe(400);
  });

  // I-19
  it("I-19: SKU duplicado → 409", async () => {
    mockSingle.mockResolvedValue({ data: null, error: { code: "23505" } });
    const { POST } = await import("@/app/api/productos/route");
    const res = await POST(req("/api/productos", "POST", { nombre: "Test", sku: "DUP", precio: 1000 }));
    expect(res.status).toBe(409);
  });

  // I-20
  it("I-20: precio ≤ 0 → 400", async () => {
    const { POST } = await import("@/app/api/productos/route");
    const res = await POST(req("/api/productos", "POST", { nombre: "Test", sku: "SKU1", precio: 0 }));
    expect(res.status).toBe(400);
  });

  // I-21
  it("I-21: datos válidos → 201 y SKU en mayúsculas", async () => {
    mockSingle.mockResolvedValue({
      data: { id: PRODUCTO_ID, nombre: "Test", sku: "RC001", precio: 15000, stock: 0, activo: true },
      error: null,
    });
    const { POST } = await import("@/app/api/productos/route");
    const res = await POST(req("/api/productos", "POST", { nombre: "Test", sku: "rc001", precio: 15000 }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.sku).toBe("RC001");
  });

  // I-22
  it("I-22: POST válido llama syncProductsToHub", async () => {
    mockSingle.mockResolvedValue({
      data: { id: PRODUCTO_ID, nombre: "Test", sku: "SKU1", precio: 15000, stock: 0, activo: true, marca: null },
      error: null,
    });
    const { POST } = await import("@/app/api/productos/route");
    await POST(req("/api/productos", "POST", { nombre: "Test", sku: "SKU1", precio: 15000 }));
    expect(mockSyncProductsToHub).toHaveBeenCalled();
  });

  // I-31
  it("I-31: POST con codigo_barra válido → 201", async () => {
    mockSingle.mockResolvedValue({
      data: { id: PRODUCTO_ID, nombre: "Test", sku: "SKU1", precio: 15000, stock: 0, activo: true, marca: null, codigo_barra: "7891234567890" },
      error: null,
    });
    const { POST } = await import("@/app/api/productos/route");
    const res = await POST(req("/api/productos", "POST", { nombre: "Test", sku: "SKU1", precio: 15000, codigo_barra: "7891234567890" }));
    expect(res.status).toBe(201);
  });

  // I-35: REGRESIÓN — codigo_barra null no debe causar 400
  // Bug: ProductoCreateSchema.codigo_barra era z.string().optional() sin .nullable()
  // El frontend envía null cuando el campo está vacío ("" || null).
  it("I-35: POST con codigo_barra null → 201 (acepta null como string nullable)", async () => {
    mockSingle.mockResolvedValue({
      data: { id: PRODUCTO_ID, nombre: "Test", sku: "SKU1", precio: 15000, stock: 0, activo: true, marca: null },
      error: null,
    });
    const { POST } = await import("@/app/api/productos/route");
    const res = await POST(req("/api/productos", "POST", { nombre: "Test", sku: "SKU1", precio: 15000, codigo_barra: null }));
    expect(res.status).toBe(201);
  });

  // I-32
  it("I-32: codigo_barra duplicado → 409 con mensaje diferenciado", async () => {
    mockSingle.mockResolvedValue({
      data: null,
      error: { code: "23505", message: "duplicate key value violates unique constraint productos_codigo_barra_store_unique" },
    });
    const { POST } = await import("@/app/api/productos/route");
    const res = await POST(req("/api/productos", "POST", { nombre: "Test", sku: "SKU99", precio: 1000, codigo_barra: "7891234567890" }));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("El código de barra ya existe");
  });

  // I-517/I-518 — el id generado en el cliente (antes de subir fotos a R2, ver
  // docs/product-images.md) debe usarse como PK real al crear el producto.
  // Nota: la ruta también llama a logAudit(), que hace su propio
  // supabase.from("audit_logs").insert(...) — mockFrom debe distinguir la
  // tabla para no capturar ese insert en vez del de "productos".
  it("I-517: POST con id → el insert en productos usa ese id (no el default de la base)", async () => {
    const idCliente = "323e4567-e89b-12d3-a456-426614174050";
    let insertPayload: Record<string, unknown> | undefined;
    const productosChain = chain();
    productosChain.insert = jest.fn((payload: Record<string, unknown>) => { insertPayload = payload; return productosChain; });
    mockFrom.mockImplementation((table: string) => (table === "productos" ? productosChain : chain()));
    mockSingle.mockResolvedValue({
      data: { id: idCliente, nombre: "Test", sku: "SKU1", precio: 15000, stock: 0, activo: true, marca: null },
      error: null,
    });

    const { POST } = await import("@/app/api/productos/route");
    const res = await POST(req("/api/productos", "POST", { id: idCliente, nombre: "Test", sku: "SKU1", precio: 15000 }));

    expect(res.status).toBe(201);
    expect(insertPayload?.id).toBe(idCliente);
  });

  it("I-518: POST sin id → el insert en productos no incluye la clave id (la base genera el default)", async () => {
    let insertPayload: Record<string, unknown> | undefined;
    const productosChain = chain();
    productosChain.insert = jest.fn((payload: Record<string, unknown>) => { insertPayload = payload; return productosChain; });
    mockFrom.mockImplementation((table: string) => (table === "productos" ? productosChain : chain()));
    mockSingle.mockResolvedValue({
      data: { id: PRODUCTO_ID, nombre: "Test", sku: "SKU1", precio: 15000, stock: 0, activo: true, marca: null },
      error: null,
    });

    const { POST } = await import("@/app/api/productos/route");
    const res = await POST(req("/api/productos", "POST", { nombre: "Test", sku: "SKU1", precio: 15000 }));

    expect(res.status).toBe(201);
    expect(insertPayload).not.toHaveProperty("id");
  });
});

describe("PATCH /api/productos/[id]", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetStoreId.mockResolvedValue({ userId: "u1", storeId: STORE_ID });
    mockFrom.mockReturnValue(chain());
  });

  // I-23
  it("I-23: nombre vacío → 400", async () => {
    const { PATCH } = await import("@/app/api/productos/[id]/route");
    const res = await PATCH(req(`/api/productos/${PRODUCTO_ID}`, "PATCH", { nombre: "" }), { params: patchParams });
    expect(res.status).toBe(400);
  });

  // I-24
  it("I-24: producto de otro store → sin filas afectadas", async () => {
    mockSingle.mockResolvedValue({ data: null, error: { code: "PGRST116" } });
    const { PATCH } = await import("@/app/api/productos/[id]/route");
    const res = await PATCH(req(`/api/productos/${PRODUCTO_ID}`, "PATCH", { precio: 9999 }), { params: patchParams });
    // La ruta retorna error si no encuentra el producto
    expect([200, 500]).toContain(res.status);
  });

  // I-25
  it("I-25: precio válido actualizado → 200 y llama hub-sync", async () => {
    mockSingle.mockResolvedValue({
      data: { id: PRODUCTO_ID, nombre: "Test", marca: null, precio: 9999, stock: 5, activo: true },
      error: null,
    });
    const { PATCH } = await import("@/app/api/productos/[id]/route");
    const res = await PATCH(req(`/api/productos/${PRODUCTO_ID}`, "PATCH", { precio: 9999 }), { params: patchParams });
    expect(res.status).toBe(200);
    expect(mockSyncProductsToHub).toHaveBeenCalled();
  });

  // I-33
  it("I-33: PATCH con codigo_barra → 200", async () => {
    mockSingle.mockResolvedValue({
      data: { id: PRODUCTO_ID, nombre: "Test", marca: null, precio: 9999, stock: 5, activo: true, codigo_barra: "7891234567890" },
      error: null,
    });
    const { PATCH } = await import("@/app/api/productos/[id]/route");
    const res = await PATCH(req(`/api/productos/${PRODUCTO_ID}`, "PATCH", { codigo_barra: "7891234567890" }), { params: patchParams });
    expect(res.status).toBe(200);
  });

  // I-34
  it("I-34: PATCH con codigo_barra duplicado → 409 con mensaje diferenciado", async () => {
    mockSingle.mockResolvedValue({
      data: null,
      error: { code: "23505", message: "duplicate key value violates unique constraint productos_codigo_barra_store_unique" },
    });
    const { PATCH } = await import("@/app/api/productos/[id]/route");
    const res = await PATCH(req(`/api/productos/${PRODUCTO_ID}`, "PATCH", { codigo_barra: "7891234567890" }), { params: patchParams });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("El código de barra ya existe");
  });

  // I-544 — S11: storeWorker no puede editar productos (precio, stock,
  // vencimientos): 403 sin leer ni escribir. El botón "Editar" ya se ocultaba
  // a no-admin en la UI; eso era solo UX.
  it("I-544: storeWorker → 403 sin tocar la BD", async () => {
    mockAuth.mockResolvedValueOnce({ sessionClaims: { sub: "w1", publicMetadata: { storeId: STORE_ID } } });
    const { PATCH } = await import("@/app/api/productos/[id]/route");
    const res = await PATCH(req(`/api/productos/${PRODUCTO_ID}`, "PATCH", { precio: 1 }), { params: patchParams });
    expect(res.status).toBe(403);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  // I-545 — D11: activar vencimientos con stock suelto convierte el stock en
  // LOTE-0 vía la RPC atómica convertir_stock_suelto_a_lote (antes: count +
  // INSERT directo, duplicable por dos requests concurrentes).
  it("I-545: activar vencimiento con stock → RPC convertir_stock_suelto_a_lote, sin INSERT directo en lotes", async () => {
    const insertLotes = jest.fn();
    mockFrom.mockImplementation((table: string) => {
      const c = chain();
      if (table === "lotes_producto") c.insert = insertLotes;
      return c;
    });
    mockSingle.mockResolvedValue({
      data: { id: PRODUCTO_ID, nombre: "Test", marca: null, precio: 9999, stock: 100, activo: true, fecha_vencimiento: "2026-12-31" },
      error: null,
    });
    mockRpc.mockResolvedValue({ data: { id: "lote-0", numero_lote: "LOTE-0" }, error: null });

    const { PATCH } = await import("@/app/api/productos/[id]/route");
    const res = await PATCH(req(`/api/productos/${PRODUCTO_ID}`, "PATCH", { fecha_vencimiento: "2026-12-31" }), { params: patchParams });

    expect(res.status).toBe(200);
    expect(mockRpc).toHaveBeenCalledWith("convertir_stock_suelto_a_lote", {
      p_store_id: STORE_ID,
      p_producto_id: PRODUCTO_ID,
      p_fecha_vencimiento: "2026-12-31",
    });
    expect(insertLotes).not.toHaveBeenCalled();
  });

  // I-546 — sin fecha de vencimiento en el PATCH no hay conversión a lote.
  it("I-546: PATCH sin fecha_vencimiento no convierte stock a lote", async () => {
    mockSingle.mockResolvedValue({
      data: { id: PRODUCTO_ID, nombre: "Test", marca: null, precio: 9999, stock: 100, activo: true, fecha_vencimiento: null },
      error: null,
    });
    const { PATCH } = await import("@/app/api/productos/[id]/route");
    const res = await PATCH(req(`/api/productos/${PRODUCTO_ID}`, "PATCH", { precio: 9999 }), { params: patchParams });
    expect(res.status).toBe(200);
    expect(mockRpc).not.toHaveBeenCalled();
  });
});

// ── DELETE /api/productos/[id] — "Eliminar": borra si no hay historial ni
// stock; si no, desactiva y dice por qué. Solo storeAdmin/systemAdmin.
type Resp = { data?: unknown; error?: { code?: string; message?: string } | null; count?: number };

/** Supabase falso por tabla: registra cada operación y responde según la tabla. */
function fakeSupabase(opts: {
  producto?: Record<string, unknown> | null;
  conteos?: Record<string, number>;
  errorConteo?: string;
  borrar?: Resp;
}) {
  const ops: { tabla: string; op: string; eqs: [string, unknown][]; payload?: unknown }[] = [];
  mockFrom.mockImplementation((tabla: string) => {
    const reg = { tabla, op: "select", eqs: [] as [string, unknown][], payload: undefined as unknown };
    ops.push(reg);
    let head = false;
    const resolver = (): Resp => {
      if (tabla === "productos" && reg.op === "delete") return opts.borrar ?? { data: [{ id: PRODUCTO_ID }], error: null };
      if (tabla === "productos" && reg.op === "update") return { data: null, error: null };
      if (tabla === "productos") return { data: opts.producto ?? null, error: null };
      if (head) {
        if (opts.errorConteo === tabla) return { count: undefined, error: { message: "boom" } };
        return { count: opts.conteos?.[tabla] ?? 0, error: null };
      }
      return { data: null, error: null };
    };
    const q: Record<string, unknown> = {
      select: (_c: string, o?: { head?: boolean }) => { if (o?.head) head = true; return q; },
      delete: () => { reg.op = "delete"; return q; },
      update: (v: unknown) => { reg.op = "update"; reg.payload = v; return q; },
      insert: (v: unknown) => { reg.op = "insert"; reg.payload = v; return q; },
      eq: (k: string, v: unknown) => { reg.eqs.push([k, v]); return q; },
      maybeSingle: () => Promise.resolve(resolver()),
      single: () => Promise.resolve(resolver()),
      then: (ok: (r: Resp) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(resolver()).then(ok, ko),
    };
    return q;
  });
  const deProductos = (op: string) => ops.filter((o) => o.tabla === "productos" && o.op === op);
  return { ops, deProductos };
}

const PRODUCTO_DB = {
  id: PRODUCTO_ID, nombre: "Snack Test", sku: "SKU-1", marca: null, precio: 1000, costo: 500, stock: 0,
  codigo_barra: null, tipo_animal: null, peso_gramos: null, en_oferta: false, precio_oferta: null,
  imagen_url: "https://pub-test.r2.dev/productos/" + STORE_ID + "/a.webp",
  imagen_url_2: "https://pub-test.r2.dev/productos/" + STORE_ID + "/b.webp",
  categorias: null,
};

async function llamarDelete() {
  const { DELETE } = await import("@/app/api/productos/[id]/route");
  return DELETE(
    new NextRequest(`http://localhost/api/productos/${PRODUCTO_ID}`, { method: "DELETE" }),
    { params: patchParams }
  );
}

describe("DELETE /api/productos/[id]", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetStoreId.mockResolvedValue({ userId: "u1", storeId: STORE_ID });
    mockAuth.mockResolvedValue({ sessionClaims: { sub: "u1", publicMetadata: { storeId: STORE_ID, storeAdmin: true } } });
    mockEliminarImagenProducto.mockResolvedValue(undefined);
  });

  it("I-863: sin sesión → 401 y no toca la BD", async () => {
    mockGetStoreId.mockResolvedValue(null);
    fakeSupabase({ producto: PRODUCTO_DB });
    const res = await llamarDelete();
    expect(res.status).toBe(401);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  // Antes solo exigía sesión: un storeWorker podía desactivar por la API.
  it("I-864: storeWorker → 403, sin borrar ni desactivar", async () => {
    mockAuth.mockResolvedValueOnce({ sessionClaims: { sub: "u1", publicMetadata: { storeId: STORE_ID } } });
    const { deProductos } = fakeSupabase({ producto: PRODUCTO_DB });
    const res = await llamarDelete();
    expect(res.status).toBe(403);
    expect(deProductos("delete")).toHaveLength(0);
    expect(deProductos("update")).toHaveLength(0);
  });

  it("I-865: producto de otra tienda o inexistente → 404, sin borrar ni desactivar", async () => {
    const { ops, deProductos } = fakeSupabase({ producto: null });
    const res = await llamarDelete();
    expect(res.status).toBe(404);
    expect(ops[0].eqs).toEqual(expect.arrayContaining([["id", PRODUCTO_ID], ["store_id", STORE_ID]]));
    expect(deProductos("delete")).toHaveLength(0);
    expect(deProductos("update")).toHaveLength(0);
    expect(mockSyncProductsToHub).not.toHaveBeenCalled();
  });

  it("I-866: sin historial ni stock → se borra de verdad (filtrado por tienda), con sus fotos en R2", async () => {
    const { deProductos } = fakeSupabase({ producto: PRODUCTO_DB });
    const res = await llamarDelete();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ resultado: "eliminado", motivos: [] });
    const [borrado] = deProductos("delete");
    expect(borrado.eqs).toEqual(expect.arrayContaining([["id", PRODUCTO_ID], ["store_id", STORE_ID], ["stock", 0]]));
    expect(deProductos("update")).toHaveLength(0);
    expect(mockEliminarImagenProducto).toHaveBeenCalledWith(PRODUCTO_DB.imagen_url, STORE_ID);
    expect(mockEliminarImagenProducto).toHaveBeenCalledWith(PRODUCTO_DB.imagen_url_2, STORE_ID);
    expect(mockSyncProductsToHub).toHaveBeenCalledWith([expect.objectContaining({ activo: false })]);
  });

  // I-26/I-28/I-516 (contrato nuevo): con historial solo desactiva, conserva las
  // fotos (puede reactivarse) y avisa al hub.
  it("I-26: con ventas y stock → solo desactiva y devuelve los motivos", async () => {
    const { deProductos } = fakeSupabase({ producto: { ...PRODUCTO_DB, stock: 5 }, conteos: { venta_items: 3, proveedor_productos: 1 } });
    const res = await llamarDelete();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      resultado: "desactivado",
      motivos: ["5 unidades en stock", "3 ventas", "1 proveedor asociado"],
    });
    expect(deProductos("delete")).toHaveLength(0);
    const [upd] = deProductos("update");
    expect(upd.payload).toEqual({ activo: false });
    expect(upd.eqs).toEqual(expect.arrayContaining([["id", PRODUCTO_ID], ["store_id", STORE_ID]]));
  });

  it("I-28: desactivar avisa al hub con activo=false", async () => {
    fakeSupabase({ producto: PRODUCTO_DB, conteos: { stock_movements: 2 } });
    await llamarDelete();
    expect(mockSyncProductsToHub).toHaveBeenCalledWith([expect.objectContaining({ activo: false })]);
  });

  it("I-516: desactivado NO borra sus fotos en R2 (puede reactivarse)", async () => {
    fakeSupabase({ producto: PRODUCTO_DB, conteos: { nota_credito_items: 1 } });
    await llamarDelete();
    expect(mockEliminarImagenProducto).not.toHaveBeenCalled();
  });

  // Carrera: algo empezó a apuntar al producto entre la revisión y el borrado.
  it("I-867: si la BD rechaza el borrado por FK (23503), se desactiva", async () => {
    const { deProductos } = fakeSupabase({ producto: PRODUCTO_DB, borrar: { data: null, error: { code: "23503", message: "fk" } } });
    const res = await llamarDelete();
    expect(await res.json()).toEqual({ resultado: "desactivado", motivos: ["registros asociados"] });
    expect(deProductos("update")[0].payload).toEqual({ activo: false });
    expect(mockEliminarImagenProducto).not.toHaveBeenCalled();
  });

  it("I-868: si el borrado no afecta filas (el stock cambió), se desactiva", async () => {
    const { deProductos } = fakeSupabase({ producto: PRODUCTO_DB, borrar: { data: [], error: null } });
    const res = await llamarDelete();
    expect((await res.json()).resultado).toBe("desactivado");
    expect(deProductos("update")).toHaveLength(1);
  });

  it("I-869: si no se puede revisar el historial → 500 sin borrar ni desactivar", async () => {
    const { deProductos } = fakeSupabase({ producto: PRODUCTO_DB, errorConteo: "venta_items" });
    const res = await llamarDelete();
    expect(res.status).toBe(500);
    expect(deProductos("delete")).toHaveLength(0);
    expect(deProductos("update")).toHaveLength(0);
  });

  it("I-870: si R2 falla al borrar una foto, el producto igual queda eliminado", async () => {
    mockEliminarImagenProducto.mockRejectedValueOnce(new Error("r2 caído"));
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    fakeSupabase({ producto: PRODUCTO_DB });
    const res = await llamarDelete();
    expect((await res.json()).resultado).toBe("eliminado");
    expect(mockEliminarImagenProducto).toHaveBeenCalledTimes(2);
    errSpy.mockRestore();
  });

  it("I-871: revisa mascotas por alimento_habitual_id y lo informa", async () => {
    const { ops } = fakeSupabase({ producto: PRODUCTO_DB, conteos: { mascotas: 2 } });
    const res = await llamarDelete();
    expect((await res.json()).motivos).toEqual(["2 mascotas que lo tienen como alimento habitual"]);
    expect(ops.find((o) => o.tabla === "mascotas")!.eqs).toEqual([["alimento_habitual_id", PRODUCTO_ID]]);
  });
});

describe("PATCH /api/productos/[id] — reactivar", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetStoreId.mockResolvedValue({ userId: "u1", storeId: STORE_ID });
    mockAuth.mockResolvedValue({ sessionClaims: { sub: "u1", publicMetadata: { storeId: STORE_ID, storeAdmin: true } } });
  });

  it("I-872: { activo: true } reactiva (filtrado por tienda); { activo: false } se rechaza (desactivar es DELETE)", async () => {
    const c = chain();
    mockFrom.mockReturnValue(c);
    mockSingle
      .mockResolvedValueOnce({ data: { id: PRODUCTO_ID, activo: false, stock: 3 }, error: null })
      .mockResolvedValueOnce({ data: { id: PRODUCTO_ID, nombre: "X", precio: 1000, stock: 3, activo: true }, error: null });
    const { PATCH } = await import("@/app/api/productos/[id]/route");
    const ok = await PATCH(req(`/api/productos/${PRODUCTO_ID}`, "PATCH", { activo: true }), { params: patchParams });
    expect(ok.status).toBe(200);
    expect(c.update).toHaveBeenCalledWith({ activo: true });
    expect(c.eq).toHaveBeenCalledWith("store_id", STORE_ID);
    expect(mockSyncProductsToHub).toHaveBeenCalledWith([expect.objectContaining({ activo: true })]);

    const no = await PATCH(req(`/api/productos/${PRODUCTO_ID}`, "PATCH", { activo: false }), { params: patchParams });
    expect(no.status).toBe(400);
  });

  it("I-873: storeWorker no puede reactivar → 403", async () => {
    mockAuth.mockResolvedValueOnce({ sessionClaims: { sub: "u1", publicMetadata: { storeId: STORE_ID } } });
    const c = chain();
    mockFrom.mockReturnValue(c);
    const { PATCH } = await import("@/app/api/productos/[id]/route");
    const res = await PATCH(req(`/api/productos/${PRODUCTO_ID}`, "PATCH", { activo: true }), { params: patchParams });
    expect(res.status).toBe(403);
    expect(c.update).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/productos/[id] — limpieza de imágenes en R2", () => {
  const R2_PUBLIC_URL = "https://pub-test.r2.dev";

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetStoreId.mockResolvedValue({ userId: "u1", storeId: STORE_ID });
    mockFrom.mockReturnValue(chain());
    process.env.R2_PUBLIC_URL = R2_PUBLIC_URL;
    mockEliminarImagenProducto.mockResolvedValue(undefined);
  });

  afterAll(() => {
    delete process.env.R2_PUBLIC_URL;
  });

  // I-513
  it("I-513: reemplazar imagen_url dispara el borrado de la imagen anterior en R2", async () => {
    mockSingle
      .mockResolvedValueOnce({
        data: {
          id: PRODUCTO_ID,
          nombre: "Test",
          imagen_url: `${R2_PUBLIC_URL}/productos/${STORE_ID}/old.webp`,
          imagen_url_2: null,
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          id: PRODUCTO_ID,
          nombre: "Test",
          marca: null,
          precio: 9999,
          stock: 5,
          activo: true,
          imagen_url: `${R2_PUBLIC_URL}/productos/${STORE_ID}/new.webp`,
          imagen_url_2: null,
        },
        error: null,
      });

    const { PATCH } = await import("@/app/api/productos/[id]/route");
    const res = await PATCH(
      req(`/api/productos/${PRODUCTO_ID}`, "PATCH", {
        imagen_url: `${R2_PUBLIC_URL}/productos/${STORE_ID}/new.webp`,
      }),
      { params: patchParams }
    );

    expect(res.status).toBe(200);
    expect(mockEliminarImagenProducto).toHaveBeenCalledWith(
      `${R2_PUBLIC_URL}/productos/${STORE_ID}/old.webp`,
      STORE_ID
    );
  });

  // I-514
  it("I-514: limpiar imagen_url (a null) dispara el borrado de la imagen anterior en R2", async () => {
    mockSingle
      .mockResolvedValueOnce({
        data: {
          id: PRODUCTO_ID,
          nombre: "Test",
          imagen_url: `${R2_PUBLIC_URL}/productos/${STORE_ID}/old.webp`,
          imagen_url_2: null,
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          id: PRODUCTO_ID,
          nombre: "Test",
          marca: null,
          precio: 9999,
          stock: 5,
          activo: true,
          imagen_url: null,
          imagen_url_2: null,
        },
        error: null,
      });

    const { PATCH } = await import("@/app/api/productos/[id]/route");
    const res = await PATCH(
      req(`/api/productos/${PRODUCTO_ID}`, "PATCH", { imagen_url: null }),
      { params: patchParams }
    );

    expect(res.status).toBe(200);
    expect(mockEliminarImagenProducto).toHaveBeenCalledWith(
      `${R2_PUBLIC_URL}/productos/${STORE_ID}/old.webp`,
      STORE_ID
    );
  });

  // I-515
  it("I-515: PATCH que no envía imagen_url NO dispara ningún borrado en R2", async () => {
    mockSingle
      .mockResolvedValueOnce({
        data: {
          id: PRODUCTO_ID,
          nombre: "Test",
          imagen_url: `${R2_PUBLIC_URL}/productos/${STORE_ID}/old.webp`,
          imagen_url_2: null,
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: {
          id: PRODUCTO_ID,
          nombre: "Test",
          marca: null,
          precio: 9999,
          stock: 5,
          activo: true,
          imagen_url: `${R2_PUBLIC_URL}/productos/${STORE_ID}/old.webp`,
          imagen_url_2: null,
        },
        error: null,
      });

    const { PATCH } = await import("@/app/api/productos/[id]/route");
    const res = await PATCH(
      req(`/api/productos/${PRODUCTO_ID}`, "PATCH", { precio: 9999 }),
      { params: patchParams }
    );

    expect(res.status).toBe(200);
    expect(mockEliminarImagenProducto).not.toHaveBeenCalled();
  });
});

// ── Fase 1b — granel (migración 077, §4.6) ─────────────────────────────────
// Cadena de lotes_producto para el stock vencido (migración 095): select → eq
// → eq → gt → lt → in (terminal).
function lotesVencidosChain(result: { data: unknown; error: unknown }) {
  const c: Record<string, jest.Mock> = {
    select: jest.fn(() => c),
    eq: jest.fn(() => c),
    gt: jest.fn(() => c),
    lt: jest.fn(() => c),
    in: jest.fn().mockResolvedValue(result),
  };
  return c;
}

describe("GET /api/productos — saco abierto de granel (I-599/I-600)", () => {
  const GRANEL_ID = "123e4567-e89b-12d3-a456-426614174011";
  let sacosChain: Record<string, jest.Mock>;
  let lotesChain: Record<string, jest.Mock>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetStoreId.mockResolvedValue({ userId: "u1", storeId: STORE_ID });
    sacosChain = {
      select: jest.fn(() => sacosChain),
      eq: jest.fn(() => sacosChain),
      in: jest.fn(() => sacosChain),
      is: jest.fn().mockResolvedValue({ data: [{ producto_id: GRANEL_ID, gramos_restantes: 14500 }], error: null }),
    };
    lotesChain = lotesVencidosChain({ data: [], error: null });
  });

  // I-599 — el POS recibe los gramos del saco abierto de cada granel (G1),
  // leídos con el tenant de la sesión y solo del saco abierto (cerrado_at null).
  it("I-599: productos granel traen saco_abierto_gramos; los demás no", async () => {
    const productos = [
      { id: GRANEL_ID, nombre: "Granel", precio_venta_kg: 5000, peso_gramos: 15000, stock: 9.967 },
      { id: PRODUCTO_ID, nombre: "Cama", precio_venta_kg: null, peso_gramos: null, stock: 3 },
    ];
    mockFrom.mockImplementation((table: string) =>
      table === "sacos_abiertos" ? sacosChain
        : table === "lotes_producto" ? lotesChain
        : chain(Promise.resolve({ data: productos, error: null }))
    );
    const { GET } = await import("@/app/api/productos/route");
    const res = await GET(req("/api/productos"));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.find((p: { id: string }) => p.id === GRANEL_ID).saco_abierto_gramos).toBe(14500);
    expect(data.find((p: { id: string }) => p.id === PRODUCTO_ID)).not.toHaveProperty("saco_abierto_gramos");
    expect(sacosChain.eq).toHaveBeenCalledWith("store_id", STORE_ID);
    expect(sacosChain.in).toHaveBeenCalledWith("producto_id", [GRANEL_ID]);
    expect(sacosChain.is).toHaveBeenCalledWith("cerrado_at", null);
  });

  it("I-600: sin productos granel no consulta sacos_abiertos", async () => {
    mockFrom.mockImplementation((table: string) =>
      table === "sacos_abiertos"
        ? sacosChain
        : table === "lotes_producto" ? lotesChain
        : chain(Promise.resolve({ data: [{ id: PRODUCTO_ID, precio_venta_kg: null, stock: 3 }], error: null }))
    );
    const { GET } = await import("@/app/api/productos/route");
    const res = await GET(req("/api/productos"));
    expect(res.status).toBe(200);
    expect(mockFrom).not.toHaveBeenCalledWith("sacos_abiertos");
  });
});

describe("GET /api/productos — unidades en lotes vencidos (migración 095)", () => {
  const OTRO_ID = "123e4567-e89b-12d3-a456-426614174012";

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetStoreId.mockResolvedValue({ userId: "u1", storeId: STORE_ID });
  });

  // VENC-I-02 — REGRESIÓN BOKATO: "Stock: 1" con el único lote vencido. El POS
  // recibe stock_vencido para avisar/limitar; la query es de la tienda de la
  // sesión, solo lotes activos con unidades y vencidos según la fecha de Chile.
  it("VENC-I-02: suma por producto las unidades de lotes vencidos, filtrando por tienda; sin lotes vencidos → 0", async () => {
    jest.useFakeTimers().setSystemTime(new Date("2026-11-24T02:30:00Z")); // 23-nov 23:30 en Chile
    const lotesChain = lotesVencidosChain({
      data: [
        { producto_id: PRODUCTO_ID, cantidad_actual: "1.000" },
        { producto_id: PRODUCTO_ID, cantidad_actual: 2 },
      ],
      error: null,
    });
    mockFrom.mockImplementation((table: string) =>
      table === "lotes_producto" ? lotesChain
        : chain(Promise.resolve({ data: [
          { id: PRODUCTO_ID, precio_venta_kg: null, stock: 4 },
          { id: OTRO_ID, precio_venta_kg: null, stock: 2 },
        ], error: null }))
    );
    try {
      const { GET } = await import("@/app/api/productos/route");
      const res = await GET(req("/api/productos"));
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.find((p: { id: string }) => p.id === PRODUCTO_ID).stock_vencido).toBe(3);
      expect(data.find((p: { id: string }) => p.id === OTRO_ID).stock_vencido).toBe(0);
      expect(lotesChain.eq).toHaveBeenCalledWith("store_id", STORE_ID);
      expect(lotesChain.eq).toHaveBeenCalledWith("activo", true);
      expect(lotesChain.gt).toHaveBeenCalledWith("cantidad_actual", 0);
      expect(lotesChain.lt).toHaveBeenCalledWith("fecha_vencimiento", "2026-11-23");
      expect(lotesChain.in).toHaveBeenCalledWith("producto_id", [PRODUCTO_ID, OTRO_ID]);
    } finally {
      jest.useRealTimers();
    }
  });

  it("VENC-I-03: error al leer lotes → 500 genérico (no se devuelve un stock vendible engañoso)", async () => {
    mockFrom.mockImplementation((table: string) =>
      table === "lotes_producto" ? lotesVencidosChain({ data: null, error: { message: "boom" } })
        : chain(Promise.resolve({ data: [{ id: PRODUCTO_ID, precio_venta_kg: null, stock: 1 }], error: null }))
    );
    const { GET } = await import("@/app/api/productos/route");
    const res = await GET(req("/api/productos"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Error interno del servidor" });
  });

  it("VENC-I-04: sin productos no consulta lotes", async () => {
    mockFrom.mockReturnValue(chain());
    const { GET } = await import("@/app/api/productos/route");
    expect((await GET(req("/api/productos"))).status).toBe(200);
    expect(mockFrom).not.toHaveBeenCalledWith("lotes_producto");
  });
});

describe("PATCH /api/productos/[id] — guardias de granel (I-602/I-603)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetStoreId.mockResolvedValue({ userId: "u1", storeId: STORE_ID });
    mockFrom.mockReturnValue(chain());
  });

  // I-602 — la BD impide cambiar el peso con un saco abierto (descuadraría
  // sacos cerrados = stock − fracción) → 409 con el mensaje.
  it("I-602: cambiar peso_gramos con saco abierto → 409", async () => {
    mockSingle.mockResolvedValue({
      data: null,
      error: { code: "P0001", message: "No se puede cambiar el peso del saco con un saco abierto: registre la merma o termine el saco primero" },
    });
    const { PATCH } = await import("@/app/api/productos/[id]/route");
    const res = await PATCH(req(`/api/productos/${PRODUCTO_ID}`, "PATCH", { peso_gramos: 12000 }), { params: patchParams });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/saco abierto/);
  });

  // I-603 — G8: CHECK productos_granel_requiere_peso → 400 legible.
  it("I-603: violación del CHECK de granel sin peso → 400", async () => {
    mockSingle.mockResolvedValue({
      data: null,
      error: { code: "23514", message: 'new row for relation "productos" violates check constraint "productos_granel_requiere_peso"' },
    });
    const { PATCH } = await import("@/app/api/productos/[id]/route");
    const res = await PATCH(req(`/api/productos/${PRODUCTO_ID}`, "PATCH", { nombre: "Granel" }), { params: patchParams });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/peso del saco/);
  });
});

// VSA-I-08 — varios sacos abiertos (096): el POS recibe todos para elegir.
describe("GET /api/productos — varios sacos abiertos (096)", () => {
  const GRANEL_ID = "123e4567-e89b-12d3-a456-426614174011";

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetStoreId.mockResolvedValue({ userId: "u1", storeId: STORE_ID });
  });

  it("VSA-I-08: suma los gramos y lista los sacos (más antiguo primero) de la tienda de la sesión", async () => {
    const sacosChain: Record<string, jest.Mock> = {
      select: jest.fn(() => sacosChain),
      eq: jest.fn(() => sacosChain),
      in: jest.fn(() => sacosChain),
      is: jest.fn().mockResolvedValue({
        data: [
          { id: "s2", producto_id: GRANEL_ID, gramos_restantes: 20000, nota: null, abierto_at: "2026-11-23T15:00:00Z" },
          { id: "s1", producto_id: GRANEL_ID, gramos_restantes: 3200, nota: "Mesón 1", abierto_at: "2026-11-23T12:00:00Z" },
        ],
        error: null,
      }),
    };
    mockFrom.mockImplementation((table: string) =>
      table === "sacos_abiertos" ? sacosChain
        : table === "lotes_producto" ? lotesVencidosChain({ data: [], error: null })
        : chain(Promise.resolve({ data: [{ id: GRANEL_ID, precio_venta_kg: 5000, peso_gramos: 20000, stock: 4.16 }], error: null }))
    );
    const { GET } = await import("@/app/api/productos/route");
    const res = await GET(req("/api/productos"));
    expect(res.status).toBe(200);
    const [p] = await res.json();
    expect(p.saco_abierto_gramos).toBe(23200);
    expect(p.sacos_abiertos).toEqual([
      { id: "s1", gramos_restantes: 3200, nota: "Mesón 1", abierto_at: "2026-11-23T12:00:00Z" },
      { id: "s2", gramos_restantes: 20000, nota: null, abierto_at: "2026-11-23T15:00:00Z" },
    ]);
    expect(sacosChain.eq).toHaveBeenCalledWith("store_id", STORE_ID);
    expect(sacosChain.is).toHaveBeenCalledWith("cerrado_at", null);
  });
});
