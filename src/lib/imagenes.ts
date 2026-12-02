/**
 * URL de una versión achicada de una foto de producto, generada al vuelo por
 * Cloudflare Image Transformations (activado en la zona del dominio de R2).
 * `format=auto` entrega AVIF o WebP según lo que acepte el navegador; en R2
 * sigue guardada solo la foto original.
 *
 * Si la zona no tiene transformaciones activas (otra tienda, otro dominio) o
 * se agotó la cuota gratis, Cloudflare responde error: quien muestre la
 * miniatura debe caer a la URL original en `onError`.
 */
export function urlMiniatura(url: string, ancho: number): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  if (u.protocol !== "https:" || u.pathname.startsWith("/cdn-cgi/")) return url;
  return `${u.origin}/cdn-cgi/image/width=${ancho},format=auto${u.pathname}`;
}
