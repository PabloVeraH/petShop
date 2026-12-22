// Autoformato del RUT mientras se escribe (POS y devoluciones): "111111111" → "11.111.111-1".
// Distinto del autoFormatRUT de /citas (agrupa izquierda→derecha, decisión de ese buscador).
export function autoFormatRUT(value: string): string {
  // Extraer solo los caracteres válidos (quitar puntos y guiones que ya existen)
  const raw = value
    .replace(/\./g, "")
    .replace(/-/g, "")
    .replace(/[^0-9kK]/g, "")
    .toUpperCase()
    .slice(0, 9); // max 8 dígitos cuerpo + 1 DV

  if (raw.length <= 3) return raw;

  // A partir de 4 chars: el último siempre es el DV
  const body = raw.slice(0, -1);
  const dv   = raw.slice(-1);
  const bodyFmt = body.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${bodyFmt}-${dv}`;
}
