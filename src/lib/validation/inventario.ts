import { z } from "zod";
import { UUIDSchema } from "./primitives";

export const CategoriaCreateSchema = z.object({
  nombre: z.string().min(2, "El nombre debe tener al menos 2 caracteres").max(100),
  descripcion: z.string().max(500).optional(),
});

export const CategoriaUpdateSchema = z.object({
  nombre: z.string().min(2, "El nombre debe tener al menos 2 caracteres").max(100).optional(),
  descripcion: z.string().max(500).optional(),
  activo: z.boolean().optional(),
  es_alimento: z.boolean().optional(),
});

export const InventarioUpdateSchema = z.object({
  tipo: z.enum(["entrada", "salida"]),
  cantidad: z.number().int().positive(),
  notas: z.string().max(255, "El motivo no puede superar los 255 caracteres").optional().refine(
    (v) => v == null || v.trim().length === 0 || v.trim().length >= 5,
    { message: "El motivo debe tener al menos 5 caracteres" }
  ),
});

const imagenUrlField = z.string().url().max(2048).nullable().optional()
  .refine((v) => {
    if (!v) return true;
    // Fail-closed: sin R2_PUBLIC_URL configurada, ningún valor es válido —
    // v.startsWith("") sería siempre true y aceptaría cualquier URL externa.
    const base = process.env.R2_PUBLIC_URL;
    return !!base && v.startsWith(base);
  }, {
    message: "URL de imagen inválida",
  });

export const ProductoCreateSchema = z.object({
  // Opcional: id generado en el cliente (crypto.randomUUID()) antes de crear el
  // producto, para que las fotos ya subidas a R2 bajo ese id (ver
  // /api/productos/imagenes) queden asociadas a la fila real al insertarla.
  // Si se omite, la base de datos genera el id como siempre (gen_random_uuid()).
  id: UUIDSchema.optional(),
  nombre: z.string().min(2, "El nombre debe tener al menos 2 caracteres").max(100),
  sku: z.string().min(1, "El SKU es obligatorio").max(50),
  precio: z.number().positive("El precio debe ser mayor a 0"),
  costo: z.number().nonnegative("El costo no puede ser negativo").optional(),
  stock: z.number().nonnegative("El stock no puede ser negativo").optional(),
  stock_minimo: z.number().nonnegative("El stock mínimo no puede ser negativo").optional(),
  marca: z.string().max(50).optional(),
  peso_gramos: z.number().int().positive("El peso debe ser mayor a 0").optional(),
  fecha_vencimiento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Formato de fecha inválido (YYYY-MM-DD)").optional(),
  dias_alerta_expira: z.number().int().positive().max(365).optional(),
  precio_oferta: z.number().nonnegative("El precio de oferta no puede ser negativo").optional(),
  en_oferta: z.boolean().optional(),
  categoria_id: UUIDSchema.nullable().optional(),
  codigo_barra: z.string().max(100).nullable().optional(),
  precio_venta_kg: z.number().positive("El precio por kg debe ser mayor a 0").nullable().optional(),
  imagen_url: imagenUrlField,
  imagen_url_2: imagenUrlField,
}).refine(
  (data) => !(data.precio_venta_kg && !data.peso_gramos),
  { message: "El peso por unidad (gramos) es obligatorio para productos granel", path: ["peso_gramos"] }
);

export const ProductoUpdateSchema = z.object({
  nombre: z.string().min(2, "El nombre debe tener al menos 2 caracteres").max(100).optional(),
  sku: z.string().min(1, "El SKU es obligatorio").max(50).optional(),
  precio: z.number().positive("El precio debe ser mayor a 0").optional(),
  costo: z.number().nonnegative("El costo no puede ser negativo").optional(),
  stock: z.number().nonnegative("El stock no puede ser negativo").optional(),
  stock_minimo: z.number().nonnegative("El stock mínimo no puede ser negativo").optional(),
  marca: z.string().max(50).optional(),
  peso_gramos: z.number().int().positive("El peso debe ser mayor a 0").optional(),
  fecha_vencimiento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Formato de fecha inválido (YYYY-MM-DD)").optional(),
  dias_alerta_expira: z.number().int().positive().max(365).optional(),
  precio_oferta: z.number().nonnegative("El precio de oferta no puede ser negativo").optional(),
  en_oferta: z.boolean().optional(),
  categoria_id: UUIDSchema.nullable().optional(),
  codigo_barra: z.string().max(100).nullable().optional(),
  precio_venta_kg: z.number().positive("El precio por kg debe ser mayor a 0").nullable().optional(),
  imagen_url: imagenUrlField,
  imagen_url_2: imagenUrlField,
  // Solo reactivar: desactivar/borrar pasa por DELETE, que revisa el historial.
  activo: z.literal(true).optional(),
}).refine(
  (data) => !(data.precio_venta_kg && !data.peso_gramos),
  { message: "El peso por unidad (gramos) es obligatorio para productos granel", path: ["peso_gramos"] }
);

export const StockMovementsSchema = z.object({
  productoId: UUIDSchema,
  tipo: z.enum(["entrada", "salida", "ajuste"]),
  cantidad: z.number().int(),
  notas: z.string().max(500).optional(),
});

export const ProductoImportRowSchema = z.object({
  sku: z.string().min(1, "SKU es obligatorio").max(100),
  nombre: z.string().min(1, "Nombre es obligatorio").max(255),
  precio: z.number("Precio es obligatorio o inválido").positive("Precio debe ser mayor a 0"),
  costo: z.number().nonnegative().optional(),
  stock: z.number().int().nonnegative().default(0),
  stock_minimo: z.number().int().nonnegative().default(5),
  marca: z.string().max(100).optional(),
  peso_gramos: z.number().int().positive().optional(),
  codigo_barra: z.string().max(100).optional(),
  categoria: z.string().max(100).optional(),
  fecha_vencimiento: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Formato de fecha inválido (debe ser YYYY-MM-DD)")
    .optional()
    .nullable(),
});

export const LoteCreateSchema = z.object({
  producto_id:       z.string().uuid(),
  numero_lote:       z.string().max(100).optional().nullable(),
  cantidad_inicial:  z.number().int().positive(),
  cantidad_actual:   z.number().int().min(0).optional(),
  fecha_vencimiento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato YYYY-MM-DD'),
  fecha_ingreso:     z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  orden_compra_id:   z.string().uuid().optional().nullable(),
  notas:             z.string().max(500).optional().nullable(),
  // D11/D21: vencimiento del stock suelto existente, que se convierte en
  // "LOTE-0" al registrar el primer lote. Si se omite, la BD usa
  // productos.fecha_vencimiento; sin ninguna de las dos, rechaza.
  fecha_vencimiento_stock_existente: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato YYYY-MM-DD').optional().nullable(),
}).refine(
  (d) => d.cantidad_actual === undefined || d.cantidad_actual <= d.cantidad_inicial,
  { message: "La cantidad actual no puede superar la inicial", path: ["cantidad_actual"] }
);

// D22 — ajuste por conteo físico. Si el producto tiene lotes, el conteo es
// por lote. stock_contado son unidades o sacos CERRADOS (o el lote contado):
// siempre enteros. Desde la migración 077 la fracción de un granel se cuenta
// aparte, en gramos del saco abierto; un stock con decimales heredado de S9 se
// corrige fijando el entero contado.
export const ConteoFisicoSchema = z.object({
  stock_contado: z.number()
    .int("La cantidad contada debe ser un número entero de unidades o sacos cerrados (la fracción del saco abierto se cuenta en gramos)")
    .nonnegative("La cantidad contada no puede ser negativa")
    .max(9_999_999, "Cantidad fuera de rango"),
  lote_id: UUIDSchema.optional().nullable(),
  motivo: z.string().trim().min(5, "El motivo debe tener al menos 5 caracteres").max(255),
  // Granel (migración 077): gramos contados en el saco abierto. Con granel,
  // stock_contado son los sacos CERRADOS; 0 g cierra el saco abierto.
  gramos_saco_abierto: z.number()
    .int("Los gramos deben ser enteros")
    .nonnegative("Los gramos no pueden ser negativos")
    .max(10_000_000, "Cantidad fuera de rango")
    .optional()
    .nullable(),
  // Migración 096: saco cuyos gramos se contaron (obligatorio con 2+ abiertos;
  // lo exige la BD).
  saco_id: UUIDSchema.optional(),
});

// D23 — merma por vencimiento de un lote.
export const MermaLoteSchema = z.object({
  motivo: z.string().trim().max(255).optional(),
});

// Granel (§4.6, D18/D19) — acciones sobre el saco abierto de un producto:
// abrir (D18, cualquier usuario de la tienda), merma del resto (G6, guarda
// el usuario) y deshacer apertura (G2, solo storeAdmin/systemAdmin — lo
// valida el endpoint). Migración 096: varios sacos abiertos — abrir otro con
// gramos en los abiertos exige permitir_otro (confirmación del cajero); merma
// y deshacer pueden indicar el saco (merma lo exige con 2+ abiertos).
export const SacoAccionSchema = z.discriminatedUnion("accion", [
  z.object({
    accion: z.literal("abrir"),
    nota: z.string().trim().max(255).optional(),
    permitir_otro: z.boolean().optional(),
  }),
  z.object({
    accion: z.literal("merma"),
    motivo: z.string().trim().min(5, "El motivo debe tener al menos 5 caracteres").max(255),
    saco_id: UUIDSchema.optional(),
  }),
  z.object({
    accion: z.literal("deshacer"),
    saco_id: UUIDSchema.optional(),
  }),
]);

export const LoteUpdateSchema = z.object({
  numero_lote:       z.string().max(100).optional().nullable(),
  cantidad_actual:   z.number().int().min(0).optional(),
  fecha_vencimiento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notas:             z.string().max(500).optional().nullable(),
  activo:            z.boolean().optional(),
});

export type LoteCreateInput = z.infer<typeof LoteCreateSchema>;
export type ConteoFisicoInput = z.infer<typeof ConteoFisicoSchema>;
export type SacoAccionInput = z.infer<typeof SacoAccionSchema>;
export type LoteUpdateInput = z.infer<typeof LoteUpdateSchema>;
