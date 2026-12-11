/**
 * Margen de ganancia de un producto. Precio y costo son brutos (con IVA), así
 * que el IVA se cancela: margen = (precio − costo) / precio.
 * El precio que logra un margen m es costo / (1 − m), redondeado hacia arriba
 * para no quedar bajo el margen pedido.
 */

export type ProductoMargen = {
  precio: number | null;
  costo: number | null;
  en_oferta: boolean;
  precio_oferta: number | null;
  precio_venta_kg: number | null;
  peso_gramos: number | null;
};

export type Margen = {
  /** Margen en % del precio con que se vende (el de oferta si está activa), 1 decimal. */
  unidad: number | null;
  /** Margen en % del precio por kilo contra el costo por kilo del saco. */
  granel: number | null;
};

function pct(precio: number, costo: number): number {
  return Math.round(((precio - costo) / precio) * 1000) / 10;
}

export function margenProducto(p: ProductoMargen): Margen | null {
  const costo = Number(p.costo);
  if (!(costo > 0)) return null;
  const precio = p.en_oferta && Number(p.precio_oferta) > 0 ? Number(p.precio_oferta) : Number(p.precio);
  const kg = Number(p.precio_venta_kg);
  const gramos = Number(p.peso_gramos);
  const unidad = precio > 0 ? pct(precio, costo) : null;
  const granel = kg > 0 && gramos > 0 ? pct(kg, (costo * 1000) / gramos) : null;
  if (unidad == null && granel == null) return null;
  return { unidad, granel };
}

/** El menor de los dos márgenes: el que decide si el producto queda bajo el umbral. */
export function margenMinimo(m: Margen): number {
  return Math.min(m.unidad ?? Infinity, m.granel ?? Infinity);
}

/** Precio con IVA que da `margenPct` sobre `costo`. null si el margen no es válido (fuera de 0 a 99,9). */
export function precioParaMargen(costo: number, margenPct: number): number | null {
  if (!(margenPct >= 0 && margenPct < 100)) return null;
  // costo·100/(100−m) en vez de costo/(1−m/100): menos error de coma flotante; el
  // −1e-9 evita que un resultado exacto (10000,000…02) suba un peso.
  return Math.ceil((costo * 100) / (100 - margenPct) - 1e-9);
}
