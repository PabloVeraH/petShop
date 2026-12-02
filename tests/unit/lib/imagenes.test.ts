/**
 * U-277: urlMiniatura — URL de Cloudflare Image Transformations para fotos de R2.
 */
import { urlMiniatura } from "@/lib/imagenes";

describe("urlMiniatura (U-277)", () => {
  const original = "https://imgs.ammapet.cl/productos/s1/p1/foto.webp";

  it("U-277: inserta /cdn-cgi/image con ancho y format=auto antes de la ruta", () => {
    expect(urlMiniatura(original, 112)).toBe(
      "https://imgs.ammapet.cl/cdn-cgi/image/width=112,format=auto/productos/s1/p1/foto.webp"
    );
  });

  it("U-277: URL inválida, http o ya transformada se devuelve igual", () => {
    expect(urlMiniatura("no es url", 112)).toBe("no es url");
    expect(urlMiniatura("http://imgs.ammapet.cl/a.webp", 112)).toBe("http://imgs.ammapet.cl/a.webp");
    const yaTransformada = urlMiniatura(original, 112);
    expect(urlMiniatura(yaTransformada, 112)).toBe(yaTransformada);
  });
});
