// Recarga completa de la página. En un módulo aparte para poder simularla en
// tests (jsdom no permite redefinir window.location).
export function recargarPagina(): void {
  window.location.reload();
}
