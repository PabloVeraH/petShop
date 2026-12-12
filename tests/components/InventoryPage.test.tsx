/**
 * Tests C-07 a C-13: InventoryPage — tabs, renderizado y controles de admin
 * @jest-environment jsdom
 */
import "@testing-library/jest-dom";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

// ── Mocks ────────────────────────────────────────────────────────────────────

jest.mock("@clerk/nextjs", () => ({ useUser: jest.fn() }));

jest.mock("@/app/(app)/inventory/components/LotesPanel", () => ({
  LotesPanel: () => <div data-testid="lotes-panel" />,
}));

jest.mock("@/app/(app)/inventory/components/CategoriasTab", () => ({
  CategoriasTab: () => <div data-testid="categorias-tab" />,
}));

jest.mock("@/components/ui/table", () => ({
  Table: ({ children }: { children: ReactNode }) => <table>{children}</table>,
  TableHeader: ({ children }: { children: ReactNode }) => <thead>{children}</thead>,
  TableBody: ({ children }: { children: ReactNode }) => <tbody>{children}</tbody>,
  TableRow: ({ children, className }: { children: ReactNode; className?: string }) => (
    <tr className={className}>{children}</tr>
  ),
  TableHead: ({ children }: { children: ReactNode }) => <th>{children}</th>,
  TableCell: ({ children, className }: { children: ReactNode; className?: string }) => <td className={className}>{children}</td>,
}));

jest.mock("@/components/ui/badge", () => ({
  Badge: ({ children, variant }: { children: ReactNode; variant?: string }) => (
    <span data-variant={variant}>{children}</span>
  ),
}));

jest.mock("@/components/ui/input", () => ({
  Input: (props: React.ComponentProps<"input">) => <input {...props} />,
}));

jest.mock("@/components/ui/button", () => ({
  Button: ({
    children, onClick, disabled, variant, size,
  }: {
    children: ReactNode; onClick?: () => void; disabled?: boolean; variant?: string; size?: string;
  }) => (
    <button onClick={onClick} disabled={disabled} data-variant={variant} data-size={size}>
      {children}
    </button>
  ),
}));

// fetch no existe en jsdom — definir antes de cualquier test
global.fetch = jest.fn();

// ── Imports after mocks ───────────────────────────────────────────────────────

import { useUser } from "@clerk/nextjs";
import InventoryPage from "@/app/(app)/inventory/page";

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

function mockAsAdmin(systemAdmin = false) {
  (useUser as jest.Mock).mockReturnValue({
    user: { publicMetadata: systemAdmin ? { systemAdmin: true } : { storeAdmin: true } },
  });
}

function mockAsWorker() {
  (useUser as jest.Mock).mockReturnValue({ user: { publicMetadata: {} } });
}

const PRODUCTO = {
  id: "p1",
  nombre: "Alimento Premium",
  sku: "SKU-001",
  precio: 10000,
  costo: 5000,
  stock: 15,
  stock_minimo: 5,
  marca: null,
  peso_gramos: null,
  fecha_vencimiento: null,
  dias_alerta_expira: 30,
  precio_oferta: null,
  en_oferta: false,
  categoria_id: null,
  codigo_barra: null,
};

const PRODUCTO_BAJO_STOCK = { ...PRODUCTO, id: "p2", nombre: "Snack Perro", stock: 3, stock_minimo: 5 };

function setupFetch(productos: Record<string, unknown>[] = [PRODUCTO]) {
  (global.fetch as jest.Mock).mockImplementation((url: RequestInfo | URL) => {
    const u = url.toString();
    if (u.includes("/api/inventario")) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve(productos) } as Response);
    }
    if (u.includes("/api/categorias")) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve([]) } as Response);
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve([]) } as Response);
  });
}

// Botón "Eliminar" de la ventana de confirmación (la fila tiene otro igual).
const confirmarEliminar = () =>
  within(screen.getByText("¿Está seguro?").parentElement!).getByRole("button", { name: "Eliminar" });

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("InventoryPage — tabs", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupFetch();
  });

  // C-07
  it("C-07: admin ve tab bar con Productos y Categorías", () => {
    mockAsAdmin();
    render(<InventoryPage />, { wrapper: makeWrapper() });

    expect(screen.getByRole("button", { name: "Productos" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Categorías" })).toBeInTheDocument();
  });

  // C-08
  it("C-08: worker NO ve tab bar", () => {
    mockAsWorker();
    render(<InventoryPage />, { wrapper: makeWrapper() });

    expect(screen.queryByRole("button", { name: "Productos" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Categorías" })).not.toBeInTheDocument();
  });

  // C-09
  it("C-09: click en tab Categorías muestra CategoriasTab", () => {
    mockAsAdmin();
    render(<InventoryPage />, { wrapper: makeWrapper() });

    fireEvent.click(screen.getByRole("button", { name: "Categorías" }));

    expect(screen.getByTestId("categorias-tab")).toBeInTheDocument();
  });

  // C-10
  it("C-10: click en tab Categorías oculta la tabla de productos", () => {
    mockAsAdmin();
    render(<InventoryPage />, { wrapper: makeWrapper() });

    fireEvent.click(screen.getByRole("button", { name: "Categorías" }));

    // la barra de búsqueda de productos desaparece
    expect(screen.queryByPlaceholderText("Buscar por nombre o SKU...")).not.toBeInTheDocument();
  });
});

describe("InventoryPage — lista de productos", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAsAdmin();
  });

  // C-11
  it("C-11: muestra nombre y precio de productos al cargar", async () => {
    setupFetch([PRODUCTO]);
    render(<InventoryPage />, { wrapper: makeWrapper() });

    await waitFor(() =>
      expect(screen.getByText("Alimento Premium")).toBeInTheDocument()
    );
    expect(screen.getByText("$10.000")).toBeInTheDocument();
  });

  // C-12
  it("C-12: producto con stock <= stock_minimo muestra badge 'Bajo stock'", async () => {
    setupFetch([PRODUCTO_BAJO_STOCK]);
    render(<InventoryPage />, { wrapper: makeWrapper() });

    await waitFor(() =>
      expect(screen.getByText("Snack Perro")).toBeInTheDocument()
    );

    expect(screen.getByText("Bajo stock")).toBeInTheDocument();
  });

  // C-13
  it("C-13: producto con stock > stock_minimo muestra badge 'OK'", async () => {
    setupFetch([PRODUCTO]);
    render(<InventoryPage />, { wrapper: makeWrapper() });

    await waitFor(() =>
      expect(screen.getByText("Alimento Premium")).toBeInTheDocument()
    );

    expect(screen.getByText("OK")).toBeInTheDocument();
  });

  // C-15b: producto sin precio muestra badge 'Sin precio' en Estado
  it("C-15b: producto sin precio muestra badge 'Sin precio' en Estado, no 'OK'", async () => {
    const SIN_PRECIO = { ...PRODUCTO, id: "p5", nombre: "Collar", precio: null };
    setupFetch([SIN_PRECIO]);
    render(<InventoryPage />, { wrapper: makeWrapper() });

    await waitFor(() =>
      expect(screen.getByText("Collar")).toBeInTheDocument()
    );

    // El badge de Estado tiene data-variant="outline" (vs el span del precio que no lo tiene)
    const badges = screen.getAllByText("Sin precio");
    const estadoBadge = badges.find((el) => el.dataset.variant === "outline");
    expect(estadoBadge).toBeDefined();
    expect(screen.queryByText("OK")).not.toBeInTheDocument();
  });

  // IV-01: producto sin costo muestra badge 'Sin costo'
  it("IV-01: producto sin costo muestra badge 'Sin costo' en Estado", async () => {
    const SIN_COSTO = { ...PRODUCTO, costo: null };
    setupFetch([SIN_COSTO]);
    render(<InventoryPage />, { wrapper: makeWrapper() });

    await waitFor(() =>
      expect(screen.getByText("Alimento Premium")).toBeInTheDocument()
    );

    const badges = screen.getAllByText("Sin costo");
    const estadoBadge = badges.find((el) => el.dataset.variant === "outline");
    expect(estadoBadge).toBeDefined();
    expect(screen.queryByText("OK")).not.toBeInTheDocument();
  });

  // C-16: regresión — producto vencido con stock normal NO debe mostrar "OK"
  it("C-16: producto vencido con stock normal muestra 'Vencido' en Estado, no 'OK'", async () => {
    const ayer = new Date(Date.now() - 86400000).toISOString().split("T")[0];
    const PRODUCTO_VENCIDO = { ...PRODUCTO, id: "p3", nombre: "Pro Plan 3kg", fecha_vencimiento: ayer };
    setupFetch([PRODUCTO_VENCIDO]);
    render(<InventoryPage />, { wrapper: makeWrapper() });

    await waitFor(() =>
      expect(screen.getByText("Pro Plan 3kg")).toBeInTheDocument()
    );

    expect(screen.getByText("Vencido")).toBeInTheDocument();
    expect(screen.queryByText("OK")).not.toBeInTheDocument();
  });

  // C-17: vencido tiene prioridad sobre bajo stock
  it("C-17: producto vencido con bajo stock muestra 'Vencido', no 'Bajo stock'", async () => {
    const ayer = new Date(Date.now() - 86400000).toISOString().split("T")[0];
    const VENCIDO_BAJO_STOCK = { ...PRODUCTO, id: "p4", nombre: "Pro Plan 1kg", stock: 2, stock_minimo: 5, fecha_vencimiento: ayer };
    setupFetch([VENCIDO_BAJO_STOCK]);
    render(<InventoryPage />, { wrapper: makeWrapper() });

    await waitFor(() =>
      expect(screen.getByText("Pro Plan 1kg")).toBeInTheDocument()
    );

    expect(screen.getByText("Vencido")).toBeInTheDocument();
    expect(screen.queryByText("Bajo stock")).not.toBeInTheDocument();
  });

  // C-122: stock 0 dice "Sin stock" (antes "Bajo stock"), también si la fecha
  // de vencimiento ya pasó: sin unidades no hay nada vencido.
  it("C-122: stock 0 muestra 'Sin stock', no 'Bajo stock' ni 'Vencido'", async () => {
    const ayer = new Date(Date.now() - 86400000).toISOString().split("T")[0];
    setupFetch([
      { ...PRODUCTO, id: "p5", nombre: "Agotado A", stock: 0, stock_minimo: 5 },
      { ...PRODUCTO, id: "p6", nombre: "Agotado B", stock: 0, stock_minimo: 5, fecha_vencimiento: ayer },
    ]);
    render(<InventoryPage />, { wrapper: makeWrapper() });

    await waitFor(() => expect(screen.getByText("Agotado B")).toBeInTheDocument());
    expect(screen.getAllByText("Sin stock")).toHaveLength(2);
    expect(screen.queryByText("Bajo stock")).not.toBeInTheDocument();
    expect(screen.queryByText("Vencido")).not.toBeInTheDocument();
  });
});

describe("InventoryPage — formulario de producto", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAsAdmin();
    setupFetch();
  });

  // C-14
  it("C-14: '+ Nuevo producto' abre el modal de creación", () => {
    render(<InventoryPage />, { wrapper: makeWrapper() });

    fireEvent.click(screen.getByRole("button", { name: /\+ Nuevo producto/i }));

    expect(screen.getByText("Nuevo producto")).toBeInTheDocument();
  });

  // C-15
  it("C-15: Cancelar en el modal de creación cierra el formulario", () => {
    render(<InventoryPage />, { wrapper: makeWrapper() });

    fireEvent.click(screen.getByRole("button", { name: /\+ Nuevo producto/i }));
    expect(screen.getByText("Nuevo producto")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByText("Nuevo producto")).not.toBeInTheDocument();
  });

  // FP-07: crear producto con campos vacíos muestra errores inline
  it("FP-07: crear producto con campos vacíos muestra errores inline", async () => {
    render(<InventoryPage />, { wrapper: makeWrapper() });

    fireEvent.click(screen.getByRole("button", { name: /\+ Nuevo producto/i }));
    expect(screen.getByText("Nuevo producto")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Crear producto/i }));

    await waitFor(() => {
      expect(screen.getByText("El nombre debe tener al menos 2 caracteres")).toBeInTheDocument();
    });
    expect(screen.getByText("El SKU es obligatorio")).toBeInTheDocument();
    expect(screen.getByText("El precio debe ser mayor a 0")).toBeInTheDocument();
  });

  // FP-08: llenar campos requeridos hace desaparecer los errores inline
  it("FP-08: llenar nombre remueve su error inline", async () => {
    render(<InventoryPage />, { wrapper: makeWrapper() });

    fireEvent.click(screen.getByRole("button", { name: /\+ Nuevo producto/i }));
    fireEvent.click(screen.getByRole("button", { name: /Crear producto/i }));

    await waitFor(() => {
      expect(screen.getByText("El nombre debe tener al menos 2 caracteres")).toBeInTheDocument();
    });

    const nombreInput = screen.getByPlaceholderText("Alimento Premium Perro 15kg");
    fireEvent.change(nombreInput, { target: { value: "Alimento Premium" } });

    expect(screen.queryByText("El nombre debe tener al menos 2 caracteres")).not.toBeInTheDocument();
  });

  // FP-09: formulario válido no muestra errores inline
  it("FP-09: formulario válido no muestra errores inline", async () => {
    render(<InventoryPage />, { wrapper: makeWrapper() });

    fireEvent.click(screen.getByRole("button", { name: /\+ Nuevo producto/i }));

    const nombreInput = screen.getByPlaceholderText("Alimento Premium Perro 15kg");
    const skuInput = screen.getByPlaceholderText("PRD-001");
    const precioInput = screen.getByPlaceholderText("19990");

    fireEvent.change(nombreInput, { target: { value: "Alimento Premium" } });
    fireEvent.change(skuInput, { target: { value: "SKU-001" } });
    fireEvent.change(precioInput, { target: { value: "19990" } });

    fireEvent.click(screen.getByRole("button", { name: /Crear producto/i }));

    expect(screen.queryByText("El nombre debe tener al menos 2 caracteres")).not.toBeInTheDocument();
    expect(screen.queryByText("El SKU es obligatorio")).not.toBeInTheDocument();
    expect(screen.queryByText("El precio debe ser mayor a 0")).not.toBeInTheDocument();
  });

  // FP-11: inputs requeridos tienen atributo HTML required
  it("FP-11: inputs requeridos (nombre, sku, precio) tienen required en el DOM", () => {
    render(<InventoryPage />, { wrapper: makeWrapper() });

    fireEvent.click(screen.getByRole("button", { name: /\+ Nuevo producto/i }));

    const nombreInput = screen.getByPlaceholderText("Alimento Premium Perro 15kg");
    const skuInput = screen.getByPlaceholderText("PRD-001");
    const precioInput = screen.getByPlaceholderText("19990");

    expect(nombreInput).toHaveAttribute("required");
    expect(skuInput).toHaveAttribute("required");
    expect(precioInput).toHaveAttribute("required");
  });

  // FP-12: inputs no requeridos NO tienen atributo HTML required
  it("FP-12: inputs opcionales no tienen required en el DOM", () => {
    render(<InventoryPage />, { wrapper: makeWrapper() });

    fireEvent.click(screen.getByRole("button", { name: /\+ Nuevo producto/i }));

    const codigoBarraInput = screen.getByPlaceholderText("7891234567890");
    const costoInput = screen.getByPlaceholderText("12000");

    expect(codigoBarraInput).not.toHaveAttribute("required");
    expect(costoInput).not.toHaveAttribute("required");
  });

  // FP-10: onBlur en campo requerido vacío muestra error
  it("FP-10: onBlur en campo requerido vacío muestra 'Campo obligatorio'", () => {
    render(<InventoryPage />, { wrapper: makeWrapper() });

    fireEvent.click(screen.getByRole("button", { name: /\+ Nuevo producto/i }));

    const nombreInput = screen.getByPlaceholderText("Alimento Premium Perro 15kg");
    fireEvent.focus(nombreInput);
    fireEvent.blur(nombreInput);

    expect(screen.getByText("Campo obligatorio")).toBeInTheDocument();
  });

  // FP-13: cierra el gap de cobertura de CMP-IMG-06 (que no probaba el body real
  // de guardado) — verifica el wiring real entre ProductoImagenesField y el
  // fetch de creación, no solo el componente aislado.
  it("FP-13: guardar producto nuevo con foto subida incluye imagen_url en el body del POST", async () => {
    const IMG_URL = "https://pub-test.r2.dev/productos/store1/foto.webp";
    (global.fetch as jest.Mock).mockImplementation((url: RequestInfo | URL, init?: RequestInit) => {
      const u = url.toString();
      if (u.includes("/api/inventario")) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve([PRODUCTO]) } as Response);
      }
      if (u.includes("/api/categorias")) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve([]) } as Response);
      }
      if (u.includes("/api/productos/imagenes")) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ url: IMG_URL }) } as Response);
      }
      if (u === "/api/productos" && init?.method === "POST") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ id: "new1" }) } as Response);
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve([]) } as Response);
    });

    render(<InventoryPage />, { wrapper: makeWrapper() });

    fireEvent.click(screen.getByRole("button", { name: /\+ Nuevo producto/i }));

    const fileInput = document.querySelectorAll('input[type="file"]')[0] as HTMLInputElement;
    const file = new File(["dummy"], "foto.jpg", { type: "image/jpeg" });
    Object.defineProperty(file, "size", { value: 1024 });
    fireEvent.change(fileInput, { target: { files: [file] } });

    // Espera a que termine la subida (el slot pasa de "Seleccionar imagen" a mostrar "Eliminar")
    await waitFor(() => expect(within(document.querySelector("form")!).getByText("Eliminar")).toBeInTheDocument());

    fireEvent.change(screen.getByPlaceholderText("Alimento Premium Perro 15kg"), {
      target: { value: "Alimento Premium" },
    });
    fireEvent.change(screen.getByPlaceholderText("PRD-001"), { target: { value: "SKU-100" } });
    fireEvent.change(screen.getByPlaceholderText("19990"), { target: { value: "19990" } });

    fireEvent.click(screen.getByRole("button", { name: /Crear producto/i }));

    await waitFor(() => {
      const postCall = (global.fetch as jest.Mock).mock.calls.find(
        ([callUrl, callInit]) => callUrl === "/api/productos" && callInit?.method === "POST"
      );
      expect(postCall).toBeDefined();
      const body = JSON.parse((postCall![1] as RequestInit).body as string);
      expect(body.imagen_url).toBe(IMG_URL);
      expect(body.imagen_url_2).toBeNull();
    });

    // Deja que el onSuccess de la mutación (cierre del modal) termine de
    // asentarse antes de que el test finalice.
    await waitFor(() => expect(screen.queryByText("Nuevo producto")).not.toBeInTheDocument());
  });

  // FP-14: la foto ya guardada de un producto existente se prellena al editar
  // y viaja intacta en el PATCH si el usuario no la toca.
  it("FP-14: editar producto con foto existente preserva imagen_url en el PATCH", async () => {
    const IMG_URL = "https://pub-test.r2.dev/productos/store1/existente.webp";
    const PRODUCTO_CON_FOTO = { ...PRODUCTO, imagen_url: IMG_URL, imagen_url_2: null };

    (global.fetch as jest.Mock).mockImplementation((url: RequestInfo | URL, init?: RequestInit) => {
      const u = url.toString();
      if (u.includes("/api/inventario")) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve([PRODUCTO_CON_FOTO]) } as Response);
      }
      if (u.includes("/api/categorias")) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve([]) } as Response);
      }
      if (u === `/api/productos/${PRODUCTO_CON_FOTO.id}` && init?.method === "PATCH") {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(PRODUCTO_CON_FOTO) } as Response);
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve([]) } as Response);
    });

    render(<InventoryPage />, { wrapper: makeWrapper() });

    await waitFor(() => screen.getByText(PRODUCTO_CON_FOTO.nombre));
    fireEvent.click(screen.getByRole("button", { name: "Editar" }));

    // La miniatura de la foto existente ya está prellenada, sin necesidad de subir nada
    expect(screen.getByRole("img")).toHaveAttribute("src", IMG_URL);

    fireEvent.click(screen.getByRole("button", { name: /Guardar cambios|Actualizar/i }));

    await waitFor(() => {
      const patchCall = (global.fetch as jest.Mock).mock.calls.find(
        ([callUrl, callInit]) =>
          callUrl === `/api/productos/${PRODUCTO_CON_FOTO.id}` && callInit?.method === "PATCH"
      );
      expect(patchCall).toBeDefined();
      const body = JSON.parse((patchCall![1] as RequestInit).body as string);
      expect(body.imagen_url).toBe(IMG_URL);
    });

    await waitFor(() => expect(screen.queryByText(`Editar: ${PRODUCTO_CON_FOTO.nombre}`)).not.toBeInTheDocument());
  });

  // FP-15/FP-16: el código de barra del producto se prellena al editar y se
  // puede borrar (antes el popup lo mostraba vacío: GET /api/inventario no lo
  // traía — I-767 — y el PATCH mandaba undefined al vaciarlo).
  function setupEdicion(producto: Record<string, unknown>) {
    (global.fetch as jest.Mock).mockImplementation((url: RequestInfo | URL, init?: RequestInit) => {
      const u = url.toString();
      if (u.includes("/api/inventario")) return Promise.resolve({ ok: true, json: () => Promise.resolve([producto]) } as Response);
      if (init?.method === "PATCH") return Promise.resolve({ ok: true, json: () => Promise.resolve(producto) } as Response);
      return Promise.resolve({ ok: true, json: () => Promise.resolve([]) } as Response);
    });
  }
  const bodyDelPatch = () => {
    const call = (global.fetch as jest.Mock).mock.calls.find(([u, i]) => u === "/api/productos/p1" && i?.method === "PATCH");
    return call ? JSON.parse((call[1] as RequestInit).body as string) : undefined;
  };

  it("FP-15: al editar, el popup muestra el código de barra del producto y lo conserva en el PATCH", async () => {
    setupEdicion({ ...PRODUCTO, codigo_barra: "7801234567890" });
    render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => screen.getByText(PRODUCTO.nombre));
    fireEvent.click(screen.getByRole("button", { name: "Editar" }));

    expect(screen.getByPlaceholderText("7891234567890")).toHaveValue("7801234567890");

    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() => expect(bodyDelPatch()?.codigo_barra).toBe("7801234567890"));
    await waitFor(() => expect(screen.queryByText(`Editar: ${PRODUCTO.nombre}`)).not.toBeInTheDocument());
  });

  it("FP-16: borrar el código de barra al editar manda \"\" en el PATCH (el servidor lo deja en null)", async () => {
    setupEdicion({ ...PRODUCTO, codigo_barra: "7801234567890" });
    render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => screen.getByText(PRODUCTO.nombre));
    fireEvent.click(screen.getByRole("button", { name: "Editar" }));

    fireEvent.change(screen.getByPlaceholderText("7891234567890"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => expect(bodyDelPatch()).toBeDefined());
    expect(bodyDelPatch()).toHaveProperty("codigo_barra", "");
    await waitFor(() => expect(screen.queryByText(`Editar: ${PRODUCTO.nombre}`)).not.toBeInTheDocument());
  });

  // El costo se anota con IVA, igual que el precio: evita que se ingrese el neto de la factura.
  it("FP-17: el campo costo indica que va con IVA, al crear y al editar", async () => {
    setupEdicion(PRODUCTO);
    render(<InventoryPage />, { wrapper: makeWrapper() });

    fireEvent.click(screen.getByRole("button", { name: /\+ Nuevo producto/i }));
    expect(screen.getByText("Costo c/IVA (opcional)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    await waitFor(() => screen.getByText(PRODUCTO.nombre));
    fireEvent.click(screen.getByRole("button", { name: "Editar" }));
    expect(screen.getByText("Costo c/IVA (opcional)")).toBeInTheDocument();
  });
});

describe("InventoryPage — acciones responsivas", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setupFetch([PRODUCTO]);
  });

  // C-35: admin ve los 4 botones de acción sin ml-1 (regresión layout responsivo)
  it("C-35: admin ve Editar, Historial, Lotes y Eliminar sin ml-1", async () => {
    mockAsAdmin();
    render(<InventoryPage />, { wrapper: makeWrapper() });

    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());

    const editar = screen.getByText("Editar");
    const historial = screen.getByText("Historial");
    const lotes = screen.getByText("Lotes");
    const desact = screen.getByText("Eliminar");

    expect(editar).toBeInTheDocument();
    expect(historial).toBeInTheDocument();
    expect(lotes).toBeInTheDocument();
    expect(desact).toBeInTheDocument();

    expect(editar.classList.contains("ml-1")).toBe(false);
    expect(historial.classList.contains("ml-1")).toBe(false);
    expect(lotes.classList.contains("ml-1")).toBe(false);
    expect(desact.classList.contains("ml-1")).toBe(false);
  });

  // C-36: worker NO ve botones de acción (no tiene columna de acciones)
  it("C-36: worker no ve Editar/Historial/Lotes/Eliminar", async () => {
    mockAsWorker();
    render(<InventoryPage />, { wrapper: makeWrapper() });

    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());

    expect(screen.queryByText("Editar")).not.toBeInTheDocument();
    expect(screen.queryByText("Historial")).not.toBeInTheDocument();
    expect(screen.queryByText("Lotes")).not.toBeInTheDocument();
    expect(screen.queryByText("Eliminar")).not.toBeInTheDocument();
  });

  // C-37: Producto cell tiene clase truncate para evitar desbordar la tabla
  it("C-37: nombre de producto tiene clase truncate", async () => {
    mockAsAdmin();
    render(<InventoryPage />, { wrapper: makeWrapper() });

    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());

    const cells = screen.getAllByText("Alimento Premium");
    const td = cells[0].closest("td");
    expect(td).toBeTruthy();
    expect(td!.classList.contains("truncate")).toBe(true);
  });
});

// ── Ajuste de stock — regresión robo de foco (Motivo truncado) ────────────────
//
// Bug reportado: el campo "Motivo" del modal de ajuste de stock (y el de
// devolución parcial/NC) guardaba solo 1-2 caracteres del texto ingresado
// (ej. "QA test conteo fisico" → "Q"). Causa raíz real (no una columna
// VARCHAR(1) — se verificó que motivo/notas son TEXT sin límite en el schema):
// ModalOverlay volvía a robar el foco del input en cada re-render porque su
// efecto de foco dependía de `[open, onClose]`, y el modal de ajuste pasa un
// onClose inline (`function() {...}`) que es una referencia NUEVA en cada
// render — corregido en src/components/ui/modal-overlay.tsx (commit 1270b13)
// separando el efecto de foco (ahora solo depende de `[open]`) del efecto que
// sincroniza onCloseRef. Los tests MO-05/MO-06 prueban esto de forma aislada
// en ModalOverlay; estos dos tests prueban el mismo mecanismo end-to-end en
// el consumidor real que el bug reportó afectado.
describe("InventoryPage — ajuste de stock (Motivo)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAsAdmin();
    setupFetch([PRODUCTO]);
  });

  // IV-02: el texto completo (con acentos) ingresado en Motivo se envía
  // íntegro en el body del PATCH — no un prefijo truncado.
  it("IV-02: el Motivo completo con acentos se envía íntegro en el body del ajuste", async () => {
    render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "+" }));

    const motivoInput = screen.getByPlaceholderText(/conteo físico, devolución, merma/i);
    fireEvent.change(motivoInput, { target: { value: "QA test - devolución Arena Arenero" } });

    (global.fetch as jest.Mock).mockImplementationOnce(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve(PRODUCTO) } as Response)
    );

    fireEvent.click(screen.getByRole("button", { name: "Agregar" }));

    await waitFor(() => {
      const patchCall = (global.fetch as jest.Mock).mock.calls.find(
        ([, opts]: [string, RequestInit]) => opts?.method === "PATCH"
      );
      expect(patchCall).toBeDefined();
    });

    const patchCall = (global.fetch as jest.Mock).mock.calls.find(
      ([, opts]: [string, RequestInit]) => opts?.method === "PATCH"
    )!;
    const body = JSON.parse(patchCall[1].body as string);
    expect(body.notas).toBe("QA test - devolución Arena Arenero");
  });

  // IV-13 — MEJORA (ticket Trello 6a62eb3057bc5972b4ca8dcc): Motivo sigue
  // opcional, pero si se escribe algo debe alcanzar un mínimo de trazabilidad
  // real. Muestra el error y bloquea "Agregar" sin enviar el PATCH.
  it("IV-13: Motivo con menos de 5 caracteres muestra error y bloquea Agregar", async () => {
    render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "+" }));

    const motivoInput = screen.getByPlaceholderText(/conteo físico, devolución, merma/i);
    fireEvent.change(motivoInput, { target: { value: "ab" } });

    expect(screen.getByText(/El motivo debe tener al menos 5 caracteres/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Agregar" })).toBeDisabled();

    const fetchCallsAntes = (global.fetch as jest.Mock).mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }));
    expect((global.fetch as jest.Mock).mock.calls.length).toBe(fetchCallsAntes);
  });

  // IV-03: REGRESIÓN — re-renderizar mientras el modal de ajuste está abierto
  // (ej. al cambiar Cantidad, que pasa un onClose inline nuevo a ModalOverlay
  // en cada render) NO debe volver a robar el foco. Este test habría fallado
  // contra el ModalOverlay anterior a 1270b13 (focus() se llamaba de nuevo en
  // cada re-render por la dependencia [open, onClose]).
  it("IV-03: REGRESIÓN — cambiar Cantidad no vuelve a robar el foco del modal de ajuste", async () => {
    const focusSpy = jest.spyOn(HTMLElement.prototype, "focus");
    render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "+" }));
    const llamadasAlAbrir = focusSpy.mock.calls.length;
    expect(llamadasAlAbrir).toBeGreaterThan(0);

    // Forzar un re-render del modal cambiando otro estado del mismo componente
    // (Cantidad) — esto recrea el onClose inline pasado a ModalOverlay.
    const cantidadInput = screen.getByRole("spinbutton");
    fireEvent.change(cantidadInput, { target: { value: "5" } });

    expect(focusSpy).toHaveBeenCalledTimes(llamadasAlAbrir);

    focusSpy.mockRestore();
  });

  // IV-04: REGRESIÓN — ajuste de stock invalida ["inventario"] y ["productos"] para que
  // el POS (desmontado) muestre el stock actualizado al navegar
  // (2026-11-25: sin refetchType "all": las búsquedas fuera de pantalla quedan invalidadas y se piden al volver a mostrarse — ver C-119).
  it("IV-04: REGRESIÓN — ajuste de stock invalida ['inventario'] y ['productos'] (sin refetchType 'all')", async () => {
    mockAsAdmin();
    setupFetch([PRODUCTO]);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spy = jest.spyOn(qc, "invalidateQueries");

    render(<InventoryPage />, { wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    )});

    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());

    // Abrir modal de ajuste de entrada
    fireEvent.click(screen.getByRole("button", { name: "+" }));

    // Confirmar el ajuste
    (global.fetch as jest.Mock).mockImplementationOnce(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({ ...PRODUCTO, stock: 16 }) } as Response)
    );

    fireEvent.click(screen.getByRole("button", { name: "Agregar" }));

    // Debe invalidar ["inventario"] Y ["productos"], sin refetchType "all"
    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith({ queryKey: ["inventario"] });
    });
    expect(spy).toHaveBeenCalledWith({ queryKey: ["productos"] });
    // Con refetchType "all" cada ajuste volvía a pedir todas las búsquedas guardadas
    expect(spy).not.toHaveBeenCalledWith({ queryKey: ["inventario"], refetchType: "all" });
    expect(spy).not.toHaveBeenCalledWith({ queryKey: ["productos"], refetchType: "all" });

    spy.mockRestore();
  });

  // IV-05: REGRESIÓN — editar un producto invalida ["inventario"] y ["productos"],
  // sin refetchType "all" (mismo hueco que IV-04, en el mutation handler de
  // guardar producto en vez del de ajuste de stock).
  it("IV-05: REGRESIÓN — editar producto invalida ['inventario'] y ['productos'] (sin refetchType 'all')", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spy = jest.spyOn(qc, "invalidateQueries");

    render(<InventoryPage />, { wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    )});

    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());

    fireEvent.click(screen.getByText("Editar"));
    await waitFor(() => expect(screen.getByText("Editar: Alimento Premium")).toBeInTheDocument());

    (global.fetch as jest.Mock).mockImplementationOnce(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve(PRODUCTO) } as Response)
    );

    fireEvent.click(screen.getByRole("button", { name: /Guardar cambios/i }));

    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith({ queryKey: ["inventario"] });
    });
    expect(spy).toHaveBeenCalledWith({ queryKey: ["productos"] });
    expect(spy).not.toHaveBeenCalledWith({ queryKey: ["inventario"], refetchType: "all" });
    expect(spy).not.toHaveBeenCalledWith({ queryKey: ["productos"], refetchType: "all" });

    spy.mockRestore();
  });

  // IV-06: REGRESIÓN — desactivar un producto invalida ["inventario"] y ["productos"],
  // sin refetchType "all" (mismo hueco que IV-04/IV-05, en el mutation handler
  // de desactivar producto).
  it("IV-06: REGRESIÓN — desactivar producto invalida ['inventario'] y ['productos'] (sin refetchType 'all')", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spy = jest.spyOn(qc, "invalidateQueries");

    render(<InventoryPage />, { wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    )});

    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());

    fireEvent.click(screen.getByText("Eliminar"));
    await waitFor(() => expect(screen.getByText("¿Está seguro?")).toBeInTheDocument());

    (global.fetch as jest.Mock).mockImplementationOnce(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({ resultado: "desactivado", motivos: ["3 ventas"] }) } as Response)
    );

    fireEvent.click(confirmarEliminar());

    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith({ queryKey: ["inventario"] });
    });
    expect(spy).toHaveBeenCalledWith({ queryKey: ["productos"] });
    expect(spy).not.toHaveBeenCalledWith({ queryKey: ["inventario"], refetchType: "all" });
    expect(spy).not.toHaveBeenCalledWith({ queryKey: ["productos"], refetchType: "all" });

    spy.mockRestore();
  });

  // IV-07: REGRESIÓN — test end-to-end de que la tabla refleja el nuevo stock
  // tras una entrada de stock, sin recargar la página. Verifica que el refetch
  // disparado por la invalidación trae el valor actualizado del backend.
  it("IV-07: REGRESIÓN — la tabla muestra el stock actualizado tras entrada de stock sin recarga", async () => {
    mockAsAdmin();
    setupFetch([PRODUCTO]);
    render(<InventoryPage />, { wrapper: makeWrapper() });

    await waitFor(() => {
      expect(screen.getByText("Alimento Premium")).toBeInTheDocument();
    });

    // Verificar stock inicial: 15
    const stockCells = screen.getAllByRole("cell");
    const stockCell = stockCells.find((c) => c.textContent === "15");
    expect(stockCell).toBeInTheDocument();

    // Abrir modal de entrada de stock
    fireEvent.click(screen.getByRole("button", { name: "+" }));

    // Ingresar cantidad 5
    const cantidadInput = screen.getByRole("spinbutton");
    fireEvent.change(cantidadInput, { target: { value: "5" } });

    // Mock para la mutación PATCH
    (global.fetch as jest.Mock).mockImplementationOnce(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({ ...PRODUCTO, stock: 20 }) } as Response)
    );

    // Mock para el refetch del GET tras invalidación (devuelve stock actualizado)
    (global.fetch as jest.Mock).mockImplementationOnce(() =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve([{ ...PRODUCTO, stock: 20 }]),
      } as Response)
    );

    fireEvent.click(screen.getByRole("button", { name: "Agregar" }));

    // Esperar a que el stock en la tabla se actualice a 20
    await waitFor(() => {
      const cells = screen.getAllByRole("cell");
      const updatedStock = cells.find((c) => c.textContent === "20");
      expect(updatedStock).toBeInTheDocument();
    });

    // Verificar que el stock viejo 15 ya no aparece
    const cellsAfter = screen.getAllByRole("cell");
    expect(cellsAfter.find((c) => c.textContent === "15")).toBeUndefined();
  });

  // IV-08: REGRESIÓN — test end-to-end de que la tabla refleja el nuevo stock
  // tras editar un producto, sin recargar la página.
  it("IV-08: REGRESIÓN — la tabla muestra el stock actualizado tras editar producto sin recarga", async () => {
    mockAsAdmin();
    setupFetch([PRODUCTO]);
    render(<InventoryPage />, { wrapper: makeWrapper() });

    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());

    // Verificar stock inicial: 15
    const stockInitial = screen.getAllByRole("cell").find((c) => c.textContent === "15");
    expect(stockInitial).toBeInTheDocument();

    // Editar producto
    fireEvent.click(screen.getByText("Editar"));
    await waitFor(() => expect(screen.getByText("Editar: Alimento Premium")).toBeInTheDocument());

    // Cambiar el stock en el formulario (el campo Stock inicial)
    const stockInputs = screen.getAllByPlaceholderText("0");
    const stockInput = stockInputs.find((i) => i.tagName === "INPUT");
    expect(stockInput).toBeInTheDocument();
    fireEvent.change(stockInput!, { target: { value: "30" } });

    // Mocks para PATCH (mutación) y GET (refetch)
    (global.fetch as jest.Mock).mockImplementationOnce(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({ ...PRODUCTO, stock: 30 }) } as Response)
    );
    (global.fetch as jest.Mock).mockImplementationOnce(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve([{ ...PRODUCTO, stock: 30 }]) } as Response)
    );

    fireEvent.click(screen.getByRole("button", { name: /Guardar cambios/i }));

    await waitFor(() => {
      const cells = screen.getAllByRole("cell");
      expect(cells.find((c) => c.textContent === "30")).toBeInTheDocument();
    });

    // Stock viejo 15 ya no aparece
    expect(screen.getAllByRole("cell").find((c) => c.textContent === "15")).toBeUndefined();
  });

  // IV-09: REGRESIÓN — test end-to-end de que la tabla se actualiza tras
  // desactivar un producto, sin recargar la página.
  it("IV-09: REGRESIÓN — la tabla ya no muestra el producto tras desactivarlo sin recarga", async () => {
    mockAsAdmin();
    setupFetch([PRODUCTO]);
    render(<InventoryPage />, { wrapper: makeWrapper() });

    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());

    fireEvent.click(screen.getByText("Eliminar"));
    await waitFor(() => expect(screen.getByText("¿Está seguro?")).toBeInTheDocument());

    // Mock para DELETE
    (global.fetch as jest.Mock).mockImplementationOnce(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({ resultado: "eliminado", motivos: [] }) } as Response)
    );
    // Mock para refetch GET (devuelve array vacío — producto desactivado)
    (global.fetch as jest.Mock).mockImplementationOnce(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve([]) } as Response)
    );

    fireEvent.click(confirmarEliminar());

    await waitFor(() => {
      expect(screen.getByText("Sin productos")).toBeInTheDocument();
    });
    // Fuera de la tabla; el nombre solo sigue en el aviso "Producto eliminado".
    expect(screen.queryAllByRole("cell").some((c) => c.textContent === "Alimento Premium")).toBe(false);
    expect(screen.getByText("Producto eliminado")).toBeInTheDocument();
  });
});

// ── Salida de stock no puede exceder el disponible ────────────────────────────
//
// Bug reportado (ticket Trello 6a5f9a8c29a2a067617111f7): el modal de "Salida
// de stock" permitía descontar más unidades que el stock real (ej. 50 con
// stock 4); el backend clampeaba el stock a 0 pero registraba el movimiento
// completo (-50), dejando historial y stock inconsistentes. El backend ahora
// rechaza con 422 (I-54/I-436) y este modal previene/advierte antes de enviar.
describe("InventoryPage — salida de stock limitada al disponible", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAsAdmin();
    setupFetch([PRODUCTO_BAJO_STOCK]); // stock 3
  });

  // IV-10: cantidad mayor al stock muestra error inline, limita el input y
  // deshabilita "Descontar" — no se envía ningún PATCH.
  it("IV-10: salida con cantidad mayor al stock muestra error, max en input y deshabilita Descontar", async () => {
    render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getByText("Snack Perro")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "−" }));
    expect(screen.getByText("Salida de stock")).toBeInTheDocument();

    const cantidadInput = screen.getByRole("spinbutton");
    expect(cantidadInput).toHaveAttribute("max", "3");

    fireEvent.change(cantidadInput, { target: { value: "50" } });

    expect(screen.getByText("Stock insuficiente: disponible 3")).toBeInTheDocument();
    const descontar = screen.getByRole("button", { name: "Descontar" });
    expect(descontar).toBeDisabled();

    fireEvent.click(descontar);
    const patchCall = (global.fetch as jest.Mock).mock.calls.find(
      ([, opts]: [string, RequestInit]) => opts?.method === "PATCH"
    );
    expect(patchCall).toBeUndefined();
  });

  // IV-11: frontera — cantidad igual al stock se permite (no sobre-bloquear)
  // y envía el PATCH con esa cantidad.
  it("IV-11: salida con cantidad igual al stock habilita Descontar y envía el PATCH", async () => {
    render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getByText("Snack Perro")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "−" }));
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "3" } });

    expect(screen.queryByText(/Stock insuficiente/)).not.toBeInTheDocument();
    const descontar = screen.getByRole("button", { name: "Descontar" });
    expect(descontar).not.toBeDisabled();

    (global.fetch as jest.Mock).mockImplementationOnce(() =>
      Promise.resolve({ ok: true, json: () => Promise.resolve({ ...PRODUCTO_BAJO_STOCK, stock: 0 }) } as Response)
    );

    fireEvent.click(descontar);

    await waitFor(() => {
      const patchCall = (global.fetch as jest.Mock).mock.calls.find(
        ([, opts]: [string, RequestInit]) => opts?.method === "PATCH"
      );
      expect(patchCall).toBeDefined();
    });
    const patchCall = (global.fetch as jest.Mock).mock.calls.find(
      ([, opts]: [string, RequestInit]) => opts?.method === "PATCH"
    )!;
    const body = JSON.parse(patchCall[1].body as string);
    expect(body).toMatchObject({ tipo: "salida", cantidad: 3 });
  });

  // IV-12: si el backend rechaza con 422 (stock cambió desde que se cargó la
  // tabla), el mensaje de error del backend se muestra en el modal — la
  // operación no falla en silencio.
  it("IV-12: rechazo 422 del backend se muestra como error en el modal", async () => {
    render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getByText("Snack Perro")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "−" }));
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "3" } });

    (global.fetch as jest.Mock).mockImplementationOnce(() =>
      Promise.resolve({
        ok: false,
        status: 422,
        json: () => Promise.resolve({ error: "Stock insuficiente: disponible 1, solicitado 3" }),
      } as Response)
    );

    fireEvent.click(screen.getByRole("button", { name: "Descontar" }));

    await waitFor(() =>
      expect(screen.getByText("Stock insuficiente: disponible 1, solicitado 3")).toBeInTheDocument()
    );
    // El modal sigue abierto para que el usuario corrija
    expect(screen.getByText("Salida de stock")).toBeInTheDocument();
  });

  // IV-14 — REGRESIÓN (ticket Trello 6a77e8454f3227d6d4a42437): entrada de
  // stock en un producto con lotes activos se bloquea en el backend (409, ver
  // I-500) para no desincronizar productos.stock de la suma de lotes_producto.
  // El modal es genérico (renderiza ajusteError.message sin importar el status
  // HTTP, ver IV-12) — este test confirma que el mensaje de error del backend
  // llega a pantalla también para este caso, sin cambios de componente.
  it("IV-14: rechazo 409 por lotes activos se muestra como error en el modal de entrada", async () => {
    render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getByText("Snack Perro")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "+" }));
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "5" } });

    (global.fetch as jest.Mock).mockImplementationOnce(() =>
      Promise.resolve({
        ok: false,
        status: 409,
        json: () => Promise.resolve({
          error: "Este producto tiene lotes activos. Usa el panel \"Lotes\" para agregar stock con su fecha de vencimiento.",
        }),
      } as Response)
    );

    fireEvent.click(screen.getByRole("button", { name: "Agregar" }));

    await waitFor(() =>
      expect(screen.getByText(/tiene lotes activos/i)).toBeInTheDocument()
    );
    // El modal sigue abierto — el usuario debe ir al panel "Lotes" a resolverlo
    expect(screen.getByText("Entrada de stock")).toBeInTheDocument();
  });
});

// ── Fase 1 (docs/canales-stock/stock_canales_externos.md): gate de ajuste, conteo físico (D22)
// y filtro de stock con decimales (S9) ──────────────────────────────────────
describe("InventoryPage — conteo físico y gates de stock", () => {
  const PRODUCTO_DECIMAL = { ...PRODUCTO, id: "p3", nombre: "Granel Saco 15kg", stock: 9.5 };

  beforeEach(() => {
    jest.clearAllMocks();
    setupFetch([PRODUCTO, PRODUCTO_DECIMAL]);
  });

  // IV-15 — gate de UX: storeWorker no ve ajuste +/−, Conteo ni el filtro de
  // decimales. NO es el control de seguridad: PATCH /api/inventario/[id] y
  // POST .../conteo exigen storeAdmin/systemAdmin en el servidor (I-532,
  // I-555).
  it("IV-15: storeWorker no ve ajuste +/−, Conteo ni 'Con decimales' (gate de UX)", async () => {
    mockAsWorker();
    render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());

    expect(screen.queryByRole("button", { name: "+" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "−" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Conteo" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Con decimales" })).not.toBeInTheDocument();
  });

  // IV-16 — admin abre "Conteo" y el modal envía el POST real.
  it("IV-16: admin abre Conteo y registra el conteo con POST /api/inventario/[id]/conteo", async () => {
    mockAsAdmin();
    render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());

    fireEvent.click(screen.getAllByRole("button", { name: "Conteo" })[0]);
    await waitFor(() => expect(screen.getByLabelText(/Cantidad contada/)).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText(/Cantidad contada/), { target: { value: "14" } });
    fireEvent.change(screen.getByLabelText(/Motivo/), { target: { value: "Conteo de fin de mes" } });
    fireEvent.click(screen.getByRole("button", { name: "Registrar conteo" }));

    await waitFor(() => {
      const call = (global.fetch as jest.Mock).mock.calls.find(
        ([url, opts]: [string, RequestInit]) => String(url).includes("/conteo") && opts?.method === "POST"
      );
      expect(call).toBeDefined();
      expect(call[0]).toBe("/api/inventario/p1/conteo");
      expect(JSON.parse(call[1].body as string)).toEqual({ stock_contado: 14, motivo: "Conteo de fin de mes" });
    });
  });

  // IV-17 — "Con decimales" deja solo los productos con stock fraccionario
  // (heredado de S9) para corregirlos por conteo.
  it("IV-17: filtro 'Con decimales' muestra solo productos con stock fraccionario", async () => {
    mockAsAdmin();
    render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());
    expect(screen.getByText("Granel Saco 15kg")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Con decimales" }));

    expect(screen.queryByText("Alimento Premium")).not.toBeInTheDocument();
    expect(screen.getByText("Granel Saco 15kg")).toBeInTheDocument();
  });

  // IV-18 — admin sigue viendo el ajuste +/− (el gate no rompe su flujo).
  it("IV-18: admin ve ajuste +/− por producto", async () => {
    mockAsAdmin();
    render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());
    expect(screen.getAllByRole("button", { name: "+" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "−" })).toHaveLength(2);
  });
});

// ── Fase 1b (granel, migración 077): "N sacos + X kg" (G11) y gate de UX de
// "Deshacer apertura" (G2). El control real es el servidor: POST
// /api/productos/[id]/saco con accion "deshacer" exige admin (I-575).
describe("InventoryPage — granel", () => {
  const GRANEL_ABIERTO = {
    ...PRODUCTO, id: "pg", nombre: "Granel Abierto", stock: 9.967,
    precio_venta_kg: 5000, peso_gramos: 15000, saco_abierto_gramos: 14500,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    setupFetch([PRODUCTO, GRANEL_ABIERTO]);
  });

  it("IV-19: muestra 'N sacos + X kg'; 'Deshacer apertura' solo para admin y solo con saco abierto", async () => {
    mockAsAdmin();
    const { unmount } = render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getByText("Granel Abierto")).toBeInTheDocument());
    expect(screen.getByText("9 sacos + 14,5 kg")).toBeInTheDocument();
    // Solo el producto con saco abierto ofrece deshacer.
    expect(screen.getAllByRole("button", { name: "Deshacer apertura" })).toHaveLength(1);
    unmount();

    mockAsWorker();
    render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getByText("Granel Abierto")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Deshacer apertura" })).not.toBeInTheDocument();
  });
});

// IV-20 — REGRESIÓN (QA 2026-09-27, BUG 2): con /api en 429 la pantalla debe
// decir que hay demasiadas solicitudes, no "Sin productos".
describe("InventoryPage — errores de la API (IV-20)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAsAdmin();
  });

  it("IV-20: 429 muestra 'Demasiadas solicitudes' con el tiempo de espera y no 'Sin productos'", async () => {
    (global.fetch as jest.Mock).mockImplementation(() =>
      Promise.resolve({
        ok: false,
        status: 429,
        headers: new Headers({ "Retry-After": "300" }),
        json: () => Promise.resolve({ error: "Too many requests. Please try again later." }),
      } as unknown as Response)
    );
    render(<InventoryPage />, { wrapper: makeWrapper() });
    expect(await screen.findByRole("alert")).toHaveTextContent("Demasiadas solicitudes. Reintenta en 300 s.");
    expect(screen.queryByText("Sin productos")).not.toBeInTheDocument();
  });
});

// IV-21 — REGRESIÓN (QA 2026-09-27, BUG 8): "ajuste_conteo" salía en rojo aun
// con cantidad positiva (el color dependía solo de tipo === "entrada").
describe("InventoryPage — historial de movimientos (IV-21)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAsAdmin();
  });

  it("IV-21: el color del tipo sigue el signo de la cantidad (+ verde, − rojo, 0 gris)", async () => {
    (global.fetch as jest.Mock).mockImplementation((url: RequestInfo | URL) => {
      const u = url.toString();
      if (u.includes("/api/stock-movements")) {
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([
          { id: "m1", tipo: "ajuste_conteo", cantidad: 2, notas: "Conteo", created_at: "2026-09-27T10:00:00Z", user_id: null, user_name: "Sistema" },
          { id: "m2", tipo: "salida", cantidad: -1, notas: "Venta", created_at: "2026-09-27T09:00:00Z", user_id: null, user_name: "Ana" },
          { id: "m3", tipo: "apertura_saco", cantidad: 0, notas: "Apertura", created_at: "2026-09-27T08:00:00Z", user_id: null, user_name: "Ana" },
        ]) } as Response);
      }
      if (u.includes("/api/inventario")) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([PRODUCTO]) } as Response);
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) } as Response);
    });
    render(<InventoryPage />, { wrapper: makeWrapper() });
    fireEvent.click(await screen.findByText("Historial"));
    expect(await screen.findByText("ajuste_conteo")).toHaveClass("text-green-600");
    expect(screen.getByText("salida")).toHaveClass("text-red-500");
    expect(screen.getByText("apertura_saco")).toHaveClass("text-gray-500");
  });
});

// VENC-C-11…12 — REGRESIÓN (mascotaspetshop, 2026-11-23): en un producto con
// lotes, "Fecha vencimiento" aparecía vacía (el trigger la calcula solo con
// lotes vigentes) y escribirla no cambiaba el lote, así que la venta seguía
// bloqueada. Ahora el formulario manda a editar el lote.
describe("InventoryPage — vencimiento de productos con lotes", () => {
  function setupConLotes(lotes: unknown[]) {
    (global.fetch as jest.Mock).mockImplementation((url: RequestInfo | URL) => {
      const u = url.toString();
      if (u.includes("/api/inventario")) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([PRODUCTO]) } as Response);
      if (u.startsWith("/api/lotes?producto_id=p1")) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ lotes }) } as Response);
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve([]) } as Response);
    });
  }

  beforeEach(() => {
    jest.clearAllMocks();
    mockAsAdmin();
  });

  it("VENC-C-11: con lotes, el campo de fecha se reemplaza por el aviso y el botón abre el panel de Lotes", async () => {
    setupConLotes([{ id: "l1", producto_id: "p1", cantidad_actual: 1, fecha_vencimiento: "2026-10-31", activo: true }]);
    render(<InventoryPage />, { wrapper: makeWrapper() });
    fireEvent.click(await screen.findByRole("button", { name: "Editar" }));

    expect(await screen.findByText("Este producto usa lotes: la fecha de vencimiento se edita en cada lote.")).toBeInTheDocument();
    expect(screen.queryByText("Fecha vencimiento (opcional)")).not.toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledWith("/api/lotes?producto_id=p1", undefined);

    fireEvent.click(screen.getByRole("button", { name: "Editar vencimiento en Lotes" }));
    expect(await screen.findByTestId("lotes-panel")).toBeInTheDocument();
    expect(screen.queryByText(`Editar: ${PRODUCTO.nombre}`)).not.toBeInTheDocument();
  });

  it("VENC-C-12: sin lotes, el formulario sigue mostrando 'Fecha vencimiento (opcional)'", async () => {
    setupConLotes([]);
    render(<InventoryPage />, { wrapper: makeWrapper() });
    fireEvent.click(await screen.findByRole("button", { name: "Editar" }));
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith("/api/lotes?producto_id=p1", undefined));
    expect(screen.getByText("Fecha vencimiento (opcional)")).toBeInTheDocument();
    expect(screen.queryByText(/Este producto usa lotes/)).not.toBeInTheDocument();
  });
});

// C-120 — REGRESIÓN (mascotaspetshop, 2026-11-25): el buscador de inventario
// pedía /api/inventario por cada letra (el 75 % de las requests del pico) y
// cada letra quedaba en la caché que las invalidaciones volvían a pedir.
describe("InventoryPage — búsqueda con espera (C-120)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAsAdmin();
    setupFetch();
  });

  const llamadasInventario = () =>
    (global.fetch as jest.Mock).mock.calls.map(([u]) => String(u)).filter((u) => u.startsWith("/api/inventario?"));

  it("C-120: escribir varias letras seguidas pide el inventario una sola vez, con el texto final", async () => {
    render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());
    (global.fetch as jest.Mock).mockClear();

    const input = screen.getByPlaceholderText("Buscar por nombre o SKU...");
    for (const v of ["L", "LA", "LAT", "LATA"]) fireEvent.change(input, { target: { value: v } });
    expect(llamadasInventario()).toHaveLength(0);

    await waitFor(() => expect(llamadasInventario()).toEqual(["/api/inventario?search=LATA"]));
  });
});

// IV-22 a IV-24 — filtro "Margen bajo": productos con margen (precio y costo con
// IVA) menor al % escrito, de menor a mayor, con el precio que da ese margen.
describe("InventoryPage — filtro de margen bajo", () => {
  const MARGEN_4 = { ...PRODUCTO, id: "m4", nombre: "Margen Cuatro", precio: 10000, costo: 9600 };
  const PIERDE = { ...PRODUCTO, id: "mn", nombre: "Pierde Plata", precio: 10000, costo: 11000 };
  const SIN_COSTO = { ...PRODUCTO, id: "sc", nombre: "Sin Costo", costo: null };
  // Saco 20 kg a $60.000 ($3.000/kg): por saco gana 14,3%, a granel ($3.100/kg) solo 3,2%.
  const GRANEL = { ...PRODUCTO, id: "gr", nombre: "Saco Granel", precio: 70000, costo: 60000, precio_venta_kg: 3100, peso_gramos: 20000 };

  beforeEach(() => {
    jest.clearAllMocks();
    setupFetch([PRODUCTO, MARGEN_4, PIERDE, SIN_COSTO, GRANEL]);
  });

  const nombresEnTabla = () =>
    screen.getAllByRole("row").slice(1).map((r) => r.querySelector("td")?.textContent);

  it("IV-22: con 5% por defecto lista solo los bajo 5%, de menor a mayor, con margen y precio sugerido", async () => {
    mockAsAdmin();
    render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "Margen bajo" }));

    expect(screen.getByLabelText("Margen mínimo (%)")).toHaveValue(5);
    expect(nombresEnTabla()).toEqual(["Pierde Plata", "Saco Granel", "Margen Cuatro"]);
    expect(screen.getByText("-10%")).toBeInTheDocument();
    expect(screen.getByText("granel 3,2%")).toBeInTheDocument();
    // 9.600 ÷ (1 − 0,05) = 10.105,26 → $10.106; 11.000 ÷ 0,95 → $11.579; 3.000/kg ÷ 0,95 → $3.158/kg.
    expect(screen.getByText("$10.106")).toBeInTheDocument();
    expect(screen.getByText("$11.579")).toBeInTheDocument();
    expect(screen.getByText("$3.158/kg")).toBeInTheDocument();
    expect(screen.getByText(/1 producto sin costo no se revisa/)).toBeInTheDocument();
  });

  it("IV-23: cambiar el % recalcula la lista; un % inválido lo avisa", async () => {
    mockAsAdmin();
    render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Margen bajo" }));

    fireEvent.change(screen.getByLabelText("Margen mínimo (%)"), { target: { value: "0" } });
    expect(nombresEnTabla()).toEqual(["Pierde Plata"]);

    fireEvent.change(screen.getByLabelText("Margen mínimo (%)"), { target: { value: "60" } });
    expect(nombresEnTabla()).toEqual(["Pierde Plata", "Saco Granel", "Margen Cuatro", "Alimento Premium"]);
    // Alimento Premium: 5.000 ÷ (1 − 0,60) = $12.500
    expect(screen.getByText("$12.500")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Margen mínimo (%)"), { target: { value: "100" } });
    expect(screen.getByText("Escribe un margen entre 0 y 99,9")).toBeInTheDocument();

    // Apagar el filtro vuelve a la lista completa.
    fireEvent.click(screen.getByRole("button", { name: "Margen bajo" }));
    expect(screen.getByText("Sin Costo")).toBeInTheDocument();
  });

  // Gate de UX: /api/inventario (con el costo) ya es solo admin en el servidor.
  it("IV-24: storeWorker no ve el filtro 'Margen bajo' (gate de UX)", async () => {
    mockAsWorker();
    render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Margen bajo" })).not.toBeInTheDocument();
  });
});

// IV-25 a IV-29 — "Eliminar" (antes "Desact."): confirma, el servidor borra o
// solo desactiva y la UI lo explica; "Desactivados" lista y reactiva.
describe("InventoryPage — eliminar y reactivar productos", () => {
  function fetchCon(deleteResp: { ok: boolean; body: unknown }) {
    (global.fetch as jest.Mock).mockImplementation((url: RequestInfo | URL, init?: RequestInit) => {
      const u = url.toString();
      if (u === "/api/productos/p1" && init?.method === "DELETE") {
        return Promise.resolve({ ok: deleteResp.ok, json: () => Promise.resolve(deleteResp.body) } as Response);
      }
      if (u.includes("/api/inventario")) {
        const lista = u.includes("inactivos=1") ? [{ ...PRODUCTO, id: "p9", nombre: "Producto Viejo" }] : [PRODUCTO];
        return Promise.resolve({ ok: true, json: () => Promise.resolve(lista) } as Response);
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) } as Response);
    });
  }

  async function abrirConfirmacion() {
    mockAsAdmin();
    render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());
    fireEvent.click(screen.getByText("Eliminar"));
    expect(screen.getByText("¿Está seguro?")).toBeInTheDocument();
    expect(screen.getByText(/borrará/)).toHaveTextContent("Esto borrará Alimento Premium de la tienda");
  }

  beforeEach(() => jest.clearAllMocks());

  it("IV-25: confirmar Eliminar llama DELETE /api/productos/[id] y avisa que se borró", async () => {
    fetchCon({ ok: true, body: { resultado: "eliminado", motivos: [] } });
    await abrirConfirmacion();
    fireEvent.click(confirmarEliminar());
    expect(await screen.findByText("Producto eliminado")).toBeInTheDocument();
    expect((global.fetch as jest.Mock).mock.calls.some(([u, i]) => u === "/api/productos/p1" && i?.method === "DELETE")).toBe(true);
  });

  it("IV-26: si el servidor solo desactiva, el aviso dice por qué", async () => {
    fetchCon({ ok: true, body: { resultado: "desactivado", motivos: ["5 unidades en stock", "3 ventas"] } });
    await abrirConfirmacion();
    fireEvent.click(confirmarEliminar());
    expect(await screen.findByText("Producto desactivado")).toBeInTheDocument();
    expect(screen.getByText(/no se eliminará/)).toHaveTextContent(
      "Alimento Premium tiene 5 unidades en stock, 3 ventas, por lo que no se eliminará y solo se desactivará."
    );
  });

  it("IV-27: Cancelar no llama a la API; un error de la API se muestra en la confirmación", async () => {
    fetchCon({ ok: false, body: { error: "Forbidden" } });
    await abrirConfirmacion();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByText("¿Está seguro?")).not.toBeInTheDocument();
    expect((global.fetch as jest.Mock).mock.calls.some(([, i]) => i?.method === "DELETE")).toBe(false);

    fireEvent.click(screen.getByText("Eliminar"));
    fireEvent.click(confirmarEliminar());
    expect(await screen.findByRole("alert")).toHaveTextContent("Forbidden");
    expect(screen.getByText("¿Está seguro?")).toBeInTheDocument();
  });

  it("IV-28: 'Desactivados' lista los inactivos y 'Reactivar' manda PATCH { activo: true }", async () => {
    fetchCon({ ok: true, body: {} });
    mockAsAdmin();
    render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "Desactivados" }));
    expect(await screen.findByText("Producto Viejo")).toBeInTheDocument();
    expect(screen.queryByText("Editar")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reactivar" }));
    await waitFor(() => {
      const call = (global.fetch as jest.Mock).mock.calls.find(([u, i]) => u === "/api/productos/p9" && i?.method === "PATCH");
      expect(call).toBeDefined();
      expect(JSON.parse(call[1].body)).toEqual({ activo: true });
    });
  });

  // Gate de UX: DELETE y PATCH { activo } exigen admin en el servidor (I-864, I-873).
  it("IV-29: storeWorker no ve 'Eliminar' ni 'Desactivados' (gate de UX)", async () => {
    setupFetch();
    mockAsWorker();
    render(<InventoryPage />, { wrapper: makeWrapper() });
    await waitFor(() => expect(screen.getByText("Alimento Premium")).toBeInTheDocument());
    expect(screen.queryByText("Eliminar")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Desactivados" })).not.toBeInTheDocument();
  });
});
