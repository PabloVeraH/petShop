import { getStoreId } from "@/lib/auth";
import { auth } from "@clerk/nextjs/server";
import { exigirStoreAdmin, getAdminStatus, requireStoreAdmin } from "@/lib/admin-check";
import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase";
import { syncProductsToHub } from "@/lib/hub-sync";
import { ProductoUpdateSchema } from "@/lib/validation";
import { logAudit, getRequestMetadata, withErrorLogging } from "@/lib/audit";
import { eliminarImagenProducto } from "@/lib/r2-storage";

export const PATCH = withErrorLogging(async (req: NextRequest,
  { params }: { params: Promise<{ id: string }> }) => {
  const ctx = await getStoreId();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { storeId: store_id } = ctx;

  // S11: editar un producto (precio, stock, vencimientos) es solo para
  // storeAdmin/systemAdmin — la UI ya muestra "Editar" solo a admin, pero eso
  // es UX; el control real es este.
  const { sessionClaims } = await auth();
  try {
    requireStoreAdmin(getAdminStatus(sessionClaims), store_id);
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const supabase = createServiceClient();

  const { id } = await params;

  const { data: productoActual } = await supabase
    .from("productos")
    .select("*")
    .eq("id", id)
    .eq("store_id", store_id)
    .single();

  const body = await req.json();
  const parsed = ProductoUpdateSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  }

  // Only block stock edits when the value actually changes — if the form sends the same
  // stock value it read, there's no real change and no need to guard against lot products.
  const stockCambia = parsed.data.stock !== undefined &&
    Number(parsed.data.stock) !== Number(productoActual?.stock);

  if (stockCambia) {
    const { count } = await supabase
      .from("lotes_producto")
      .select("*", { count: "exact", head: true })
      .eq("producto_id", id)
      .eq("store_id", store_id)
      .eq("activo", true);

    if ((count ?? 0) > 0) {
      return NextResponse.json(
        { error: "Este producto usa sistema de lotes. Modificar stock a través de lotes." },
        { status: 422 }
      );
    }
  }

  const updates: Record<string, unknown> = {};
  if (parsed.data.nombre !== undefined) updates.nombre = parsed.data.nombre.trim();
  if (parsed.data.sku !== undefined) updates.sku = parsed.data.sku.trim().toUpperCase();
  if (parsed.data.precio !== undefined) updates.precio = parsed.data.precio;
  if (parsed.data.costo !== undefined) updates.costo = parsed.data.costo;
  if (parsed.data.stock_minimo !== undefined) updates.stock_minimo = parsed.data.stock_minimo;
  if (parsed.data.marca !== undefined) updates.marca = parsed.data.marca?.trim() || null;
  if (parsed.data.peso_gramos !== undefined) updates.peso_gramos = parsed.data.peso_gramos;
  if (parsed.data.fecha_vencimiento !== undefined) {
    updates.fecha_vencimiento = parsed.data.fecha_vencimiento || null;
    if (parsed.data.fecha_vencimiento) updates.tiene_vencimiento = true;
  }
  if (parsed.data.dias_alerta_expira !== undefined) updates.dias_alerta_expira = parsed.data.dias_alerta_expira || 30;
  if (parsed.data.precio_oferta !== undefined) updates.precio_oferta = parsed.data.precio_oferta;
  if (parsed.data.en_oferta !== undefined) updates.en_oferta = parsed.data.en_oferta;
  if (parsed.data.categoria_id !== undefined) updates.categoria_id = parsed.data.categoria_id;
  if (parsed.data.codigo_barra !== undefined) updates.codigo_barra = parsed.data.codigo_barra?.trim() || null;
  if (parsed.data.precio_venta_kg !== undefined) updates.precio_venta_kg = parsed.data.precio_venta_kg;
  if (parsed.data.imagen_url !== undefined) updates.imagen_url = parsed.data.imagen_url ?? null;
  if (parsed.data.imagen_url_2 !== undefined) updates.imagen_url_2 = parsed.data.imagen_url_2 ?? null;
  if (parsed.data.activo !== undefined) updates.activo = true;

  const { data, error } = await supabase
    .from("productos")
    .update(updates)
    .eq("id", id)
    .eq("store_id", store_id)
    .select("*, categorias(nombre)")
    .single();

  if (error) {
    const { ipAddress, userAgent } = getRequestMetadata(req);
    logAudit({
      storeId: store_id,
      userId: ctx.userId,
      action: "UPDATE",
      entityType: "producto",
      entityId: id,
      changeDescription: "Error actualizando producto",
      ipAddress,
      userAgent,
      result: "failure",
      errorMessage: error.message,
    }).catch(() => {});
    if (error.code === "23505") {
      const msg = error.message?.includes("codigo_barra") ? "El código de barra ya existe" : "El SKU ya existe";
      return NextResponse.json({ error: msg }, { status: 409 });
    }
    // Granel (migración 077): el peso del saco no cambia con un saco abierto
    // (trigger) y un precio por kg exige peso del saco (CHECK G8).
    if (error.message?.startsWith("No se puede cambiar el peso del saco")) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error.code === "23514" && error.message?.includes("productos_granel_requiere_peso")) {
      return NextResponse.json(
        { error: "Para vender a granel el producto necesita el peso del saco (peso en gramos)" },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }

  const { ipAddress, userAgent } = getRequestMetadata(req);
  logAudit({
    storeId: store_id,
    userId: ctx.userId,
    action: "UPDATE",
    entityType: "producto",
    entityId: id,
    oldValues: productoActual ?? undefined,
    newValues: updates,
    changeDescription: `Producto actualizado: ${Object.keys(updates).join(", ")}`,
    ipAddress,
    userAgent,
  }).catch(() => {});

  // Limpiar imágenes huérfanas en R2 cuando se reemplazan o borran (fire-and-forget)
  if (data) {
    const imagenesParaLimpiar: Array<{ url: string; storeId: string }> = [];
    if (updates.imagen_url !== undefined && productoActual?.imagen_url && productoActual.imagen_url !== data.imagen_url) {
      imagenesParaLimpiar.push({ url: productoActual.imagen_url, storeId: store_id });
    }
    if (updates.imagen_url_2 !== undefined && productoActual?.imagen_url_2 && productoActual.imagen_url_2 !== data.imagen_url_2) {
      imagenesParaLimpiar.push({ url: productoActual.imagen_url_2, storeId: store_id });
    }
    for (const img of imagenesParaLimpiar) {
      eliminarImagenProducto(img.url, img.storeId).catch(() => {});
    }
  }

  if (data) {
    if (data.fecha_vencimiento && data.stock > 0 && updates.tiene_vencimiento) {
      // D11: al activar vencimientos, el stock suelto pasa a "LOTE-0". La RPC
      // bloquea el producto y es no-op si ya tiene lotes activos (antes: un
      // count + insert separados que dos requests concurrentes podían
      // duplicar). fecha_ingreso = alta del producto, para que FIFO lo
      // consuma primero.
      const { data: loteInicial, error: loteError } = await supabase.rpc("convertir_stock_suelto_a_lote", {
        p_store_id:          store_id,
        p_producto_id:       id,
        p_fecha_vencimiento: data.fecha_vencimiento,
      });
      const { ipAddress, userAgent } = getRequestMetadata(req);
      if (loteError) {
        console.error("[productos PATCH] Error convirtiendo stock a LOTE-0:", loteError.message);
        logAudit({
          storeId: store_id,
          userId: ctx.userId,
          action: "CREATE",
          entityType: "lote_producto",
          entityId: id,
          changeDescription: "Error convirtiendo stock existente a lote inicial",
          ipAddress,
          userAgent,
          result: "failure",
          errorMessage: loteError.message,
        }).catch(() => {});
      } else if (loteInicial) {
        logAudit({
          storeId: store_id,
          userId: ctx.userId,
          action: "CREATE",
          entityType: "lote_producto",
          entityId: (loteInicial as { id: string }).id,
          newValues: loteInicial as Record<string, unknown>,
          changeDescription: `Stock existente convertido a lote inicial: ${data.nombre} × ${data.stock} unidades`,
          ipAddress,
          userAgent,
        }).catch(() => {});
      }
    }

    syncProductsToHub([{
      producto_id: data.id,
      nombre_producto: data.nombre,
      marca: data.marca ?? undefined,
      codigo_barra: data.codigo_barra ?? null,
      precio: Number(data.precio),
      stock: data.stock,
      tipo_animal: data.tipo_animal ?? undefined,
      peso_gramos: data.peso_gramos ?? undefined,
      precio_oferta: data.precio_oferta ? Number(data.precio_oferta) : undefined,
      en_oferta: data.en_oferta ?? false,
      categoria: (data.categorias as unknown as { nombre: string } | null)?.nombre ?? undefined,
      imagen_url: data.imagen_url ?? null,
      activo: data.activo ?? true,
    }]);
  }

  return NextResponse.json(data);
}, { endpoint: "PATCH /api/productos/id" });

// Lo que impide borrar un producto: historial o datos de clientes que apuntan a
// él. Con alguno de estos, "Eliminar" solo desactiva (se puede reactivar). Las
// FK sin CASCADE de la BD son la red de seguridad si aparece uno nuevo entre la
// revisión y el borrado (ver el 23503 más abajo).
const MOTIVOS_PARA_NO_BORRAR: { tabla: string; columna: string; texto: (n: number) => string }[] = [
  { tabla: "venta_items", columna: "producto_id", texto: (n) => `${n} venta${n === 1 ? "" : "s"}` },
  { tabla: "nota_credito_items", columna: "producto_id", texto: (n) => `${n} devolucion${n === 1 ? "" : "es"}` },
  { tabla: "ventas_historico", columna: "producto_id", texto: (n) => `${n} venta${n === 1 ? "" : "s"} histórica${n === 1 ? "" : "s"}` },
  { tabla: "ordenes_compra_items", columna: "producto_id", texto: (n) => `${n} orden${n === 1 ? "" : "es"} de compra` },
  { tabla: "stock_movements", columna: "producto_id", texto: (n) => `${n} movimiento${n === 1 ? "" : "s"} de stock` },
  { tabla: "sacos_abiertos", columna: "producto_id", texto: (n) => `${n} saco${n === 1 ? "" : "s"} abierto${n === 1 ? "" : "s"} a granel` },
  { tabla: "proveedor_productos", columna: "producto_id", texto: (n) => `${n} proveedor${n === 1 ? "" : "es"} asociado${n === 1 ? "" : "s"}` },
  { tabla: "canal_producto_config", columna: "producto_id", texto: () => "configuración en canales de venta" },
  { tabla: "consumo_configs", columna: "producto_id", texto: (n) => `${n} configuración${n === 1 ? "" : "es"} de consumo de clientes` },
  { tabla: "consumo_alertas", columna: "producto_id", texto: (n) => `${n} alerta${n === 1 ? "" : "s"} de consumo de clientes` },
  { tabla: "mascotas", columna: "alimento_habitual_id", texto: (n) => `${n} mascota${n === 1 ? "" : "s"} que lo tiene${n === 1 ? "" : "n"} como alimento habitual` },
];

/**
 * "Eliminar" producto (solo storeAdmin/systemAdmin). Si el producto no tiene
 * stock ni nada en MOTIVOS_PARA_NO_BORRAR, se borra de verdad; si no, solo se
 * desactiva y la respuesta dice por qué: { resultado, motivos }.
 */
export const DELETE = withErrorLogging(async (req: NextRequest,
  { params }: { params: Promise<{ id: string }> }) => {
  const ctx = await getStoreId();
  if (!ctx) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { storeId: store_id } = ctx;

  // Antes solo exigía sesión: un storeWorker podía desactivar productos
  // llamando a la API (la UI ya ocultaba el botón).
  const denegado = await exigirStoreAdmin(store_id);
  if (denegado) return denegado;

  const supabase = createServiceClient();
  const { id } = await params;

  const columnas = "id, nombre, sku, marca, precio, costo, stock, codigo_barra, tipo_animal, peso_gramos, en_oferta, precio_oferta, imagen_url, imagen_url_2, categorias(nombre)";
  const { data: producto } = await supabase
    .from("productos")
    .select(columnas)
    .eq("id", id)
    .eq("store_id", store_id)
    .maybeSingle();
  if (!producto) return NextResponse.json({ error: "Producto no encontrado" }, { status: 404 });

  // El producto ya es de esta tienda, así que las filas hijas que lo apuntan
  // también (venta_items y nota_credito_items no tienen store_id).
  const conteos = await Promise.all(
    MOTIVOS_PARA_NO_BORRAR.map(({ tabla, columna }) =>
      supabase.from(tabla).select("id", { count: "exact", head: true }).eq(columna, id)
    )
  );
  // Si no se pudo revisar, no se borra nada.
  if (conteos.some((r) => r.error)) {
    return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }
  const motivos: string[] = [];
  const stock = Number(producto.stock);
  if (stock !== 0) motivos.push(`${stock.toLocaleString("es-CL")} unidad${stock === 1 ? "" : "es"} en stock`);
  conteos.forEach((r, i) => {
    if ((r.count ?? 0) > 0) motivos.push(MOTIVOS_PARA_NO_BORRAR[i].texto(r.count ?? 0));
  });

  let resultado: "eliminado" | "desactivado" = "desactivado";
  if (motivos.length === 0) {
    const { data: borrado, error } = await supabase
      .from("productos")
      .delete()
      .eq("id", id)
      .eq("store_id", store_id)
      .eq("stock", 0)
      .select("id");
    if (!error && (borrado?.length ?? 0) > 0) {
      resultado = "eliminado";
    } else if (error && error.code !== "23503") {
      return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
    } else {
      // Algo empezó a apuntar al producto (o cambió su stock) después de la
      // revisión: la BD no deja borrarlo, así que se desactiva.
      motivos.push("registros asociados");
    }
  }

  if (resultado === "desactivado") {
    const { error } = await supabase
      .from("productos")
      .update({ activo: false })
      .eq("id", id)
      .eq("store_id", store_id);
    if (error) return NextResponse.json({ error: "Error interno del servidor" }, { status: 500 });
  }

  const { ipAddress, userAgent } = getRequestMetadata(req);
  logAudit({
    storeId: store_id,
    userId: ctx.userId,
    action: "DELETE",
    entityType: "producto",
    entityId: id,
    oldValues: producto as unknown as Record<string, unknown>,
    changeDescription: resultado === "eliminado"
      ? `Producto "${producto.nombre}" eliminado`
      : `Producto "${producto.nombre}" desactivado (no se elimina: ${motivos.join(", ")})`,
    ipAddress,
    userAgent,
  }).catch(() => {});

  // Fotos: solo se borran de R2 si el producto se borró; desactivado puede
  // reactivarse y las necesita (I-516). Se espera el borrado antes de responder
  // (sin await, la función puede congelarse al responder y dejar el archivo).
  // Si R2 falla, el producto igual quedó borrado: se registra y sigue.
  if (resultado === "eliminado") {
    const fotos = [producto.imagen_url, producto.imagen_url_2].filter((u): u is string => !!u);
    const borrados = await Promise.allSettled(fotos.map((url) => eliminarImagenProducto(url, store_id)));
    borrados.forEach((r, i) => {
      if (r.status === "rejected") console.error("[productos DELETE] No se pudo borrar la foto en R2:", fotos[i], r.reason);
    });
  }

  syncProductsToHub([{
    producto_id: producto.id,
    nombre_producto: producto.nombre,
    marca: producto.marca ?? undefined,
    codigo_barra: producto.codigo_barra ?? null,
    precio: Number(producto.precio),
    stock: producto.stock,
    tipo_animal: producto.tipo_animal ?? undefined,
    peso_gramos: producto.peso_gramos ?? undefined,
    precio_oferta: producto.precio_oferta ? Number(producto.precio_oferta) : undefined,
    en_oferta: producto.en_oferta ?? false,
    categoria: (producto.categorias as unknown as { nombre: string } | null)?.nombre ?? undefined,
    imagen_url: producto.imagen_url ?? null,
    activo: false,
  }]);

  return NextResponse.json({ resultado, motivos });
}, { endpoint: "DELETE /api/productos/id" });
