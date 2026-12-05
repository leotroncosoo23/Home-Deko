/**
 * Rutas que se ven SIEMPRE, aunque la tienda esté en modo construcción
 * (la página "Muy pronto" del paso 0 no las tiene que tapar).
 *
 *   - /privacidad y /terminos: Google las pide públicas para el inicio de
 *     sesión con Google y la verificación de la marca.
 *   - /auth y /sin-acceso: para que los dueños puedan entrar. (/admin/login y
 *     la redirección del /login viejo los resuelve el proxy antes de llegar acá.)
 *   - /api/mercadopago: los avisos de pago (webhook). Mercado Pago no tiene
 *     sesión; si no estuviera acá, el aviso terminaría en "Muy pronto".
 *     La seguridad la da la firma del aviso, no el proxy.
 *   - /api/getnet: lo mismo para Getnet (la seguridad es su Basic auth).
 *   - /api/nave: lo mismo para Naranja X (la seguridad es la clave secreta
 *     de cada pedido en la URL, y el estado se consulta a la API de Nave).
 *   - /api/apertura: el archivo de calendario de la apertura (botón "Agendalo"
 *     de "Muy pronto"): justamente se usa con la tienda cerrada.
 *
 * Las usa src/proxy.ts. Si sumás una página que tenga que verse siempre,
 * agregala acá.
 */
export const ALWAYS_PUBLIC_PATHS = [
  "/privacidad",
  "/terminos",
  "/auth",
  "/sin-acceso",
  "/api/mercadopago",
  "/api/getnet",
  "/api/nave",
  "/api/apertura",
];

/** true si la ruta (o una subruta, ej. /auth/callback) está en la lista. */
export function isAlwaysPublic(pathname: string) {
  return ALWAYS_PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
