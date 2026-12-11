/**
 * MRG-01 a MRG-05: margen de ganancia (src/lib/margen.ts). Precio y costo con IVA.
 */
import { margenProducto, margenMinimo, precioParaMargen } from "@/lib/margen";

const BASE = { precio: 10000, costo: 9600, en_oferta: false, precio_oferta: null, precio_venta_kg: null, peso_gramos: null };

describe("margen", () => {
  it("MRG-01: margen = (precio − costo) / precio, sobre el precio y no sobre el costo", () => {
    expect(margenProducto(BASE)).toEqual({ unidad: 4, granel: null });
    expect(margenProducto({ ...BASE, costo: 12000 })!.unidad).toBe(-20);
    expect(margenProducto({ ...BASE, costo: 10000 })!.unidad).toBe(0);
  });

  it("MRG-02: con oferta activa usa el precio de oferta", () => {
    expect(margenProducto({ ...BASE, en_oferta: true, precio_oferta: 12000 })!.unidad).toBe(20);
    // Oferta marcada sin precio de oferta: vale el precio normal.
    expect(margenProducto({ ...BASE, en_oferta: true, precio_oferta: null })!.unidad).toBe(4);
  });

  it("MRG-03: granel compara el precio por kilo con el costo por kilo del saco", () => {
    // Saco 20 kg a $60.000 → $3.000/kg; vendido a $3.500/kg = 14,3%.
    const m = margenProducto({ ...BASE, precio: 70000, costo: 60000, precio_venta_kg: 3500, peso_gramos: 20000 })!;
    expect(m).toEqual({ unidad: 14.3, granel: 14.3 });
    expect(margenMinimo({ unidad: 14.3, granel: 2 })).toBe(2);
    expect(margenMinimo({ unidad: null, granel: 2 })).toBe(2);
  });

  it("MRG-04: sin costo o sin ningún precio no hay margen", () => {
    expect(margenProducto({ ...BASE, costo: null })).toBeNull();
    expect(margenProducto({ ...BASE, costo: 0 })).toBeNull();
    expect(margenProducto({ ...BASE, precio: null })).toBeNull();
  });

  it("MRG-05: precio para un margen = costo ÷ (1 − margen), hacia arriba", () => {
    expect(precioParaMargen(10000, 30)).toBe(14286);
    expect(precioParaMargen(7000, 30)).toBe(10000);
    expect(precioParaMargen(9500, 5)).toBe(10000);
    expect(precioParaMargen(10000, 0)).toBe(10000);
    expect(precioParaMargen(10000, 100)).toBeNull();
    expect(precioParaMargen(10000, -1)).toBeNull();
    expect(precioParaMargen(10000, NaN)).toBeNull();
    // El precio sugerido siempre alcanza el margen pedido.
    for (const costo of [1, 333, 7000, 32490]) {
      for (const m of [0.5, 5, 12.5, 30, 60]) {
        const precio = precioParaMargen(costo, m)!;
        expect((precio - costo) / precio).toBeGreaterThanOrEqual(m / 100 - 1e-12);
      }
    }
  });
});
