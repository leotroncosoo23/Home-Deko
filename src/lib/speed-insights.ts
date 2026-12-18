/**
 * Qué dirección se le manda a Vercel Speed Insights (medición de velocidad).
 *
 * - Panel (/admin): null = no se mide. Solo interesa la velocidad que ven los clientes.
 * - Se saca todo lo que va después de "?" o "#": el link de un pedido lleva ahí
 *   su clave secreta (?t=…) y la búsqueda, lo que escribió la persona.
 * - El número interno del pedido también se reemplaza.
 */
export function speedInsightsUrl(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null; // Ante la duda, no se manda nada.
  }
  const { origin, pathname } = parsed;
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return null;
  return origin + pathname.replace(/^\/pedido\/[^/]+/, "/pedido/[id]");
}
