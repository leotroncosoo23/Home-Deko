/**
 * LANZAMIENTO DE LA TIENDA (modo construcción).
 *
 * La tienda está ABIERTA si:
 *   - is_launched: se abrió a mano ("Mostrar la tienda ahora"), o
 *   - launch_at ya pasó: se programó una fecha y hora y llegó.
 * Así se abre sola a la hora programada, sin ningún proceso aparte: el proxy
 * (src/proxy.ts) lo revisa en cada visita, y getStoreSettings() vence su
 * caché justo a esa hora.
 *
 * Lanzar, programar o cerrar: solo el desarrollador (set_store_launch() en
 * la base; tarjeta "Lanzamiento" en Configuración).
 *
 * Las fechas se escriben y se muestran en hora de Argentina (UTC−3 todo el
 * año, sin horario de verano). Funciones puras: src/lib/launch.test.ts.
 */

const AR_OFFSET = "-03:00";
const AR_TZ = "America/Argentina/Buenos_Aires";

export function isStoreOpen(isLaunched: boolean, launchAt: string | null, now: number = Date.now()): boolean {
  if (isLaunched) return true;
  if (!launchAt) return false;
  const at = Date.parse(launchAt);
  return Number.isFinite(at) && at <= now;
}

/** Segundos hasta la apertura programada, o null si no hay una por venir. */
export function secondsUntilLaunch(launchAt: string | null, now: number = Date.now()): number | null {
  if (!launchAt) return null;
  const at = Date.parse(launchAt);
  if (!Number.isFinite(at) || at <= now) return null;
  return Math.max(1, Math.ceil((at - now) / 1000));
}

/**
 * "2026-12-06T10:00" (lo que da un <input type="datetime-local">, en hora de
 * Argentina) → ISO con la zona ("2026-12-06T13:00:00.000Z"). null si no es válido.
 */
export function argentinaLocalToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const ms = Date.parse(`${value}:00${AR_OFFSET}`);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** ISO → "2026-12-06T10:00" (para el valor inicial del input, en hora de Argentina). */
export function isoToArgentinaLocal(iso: string): string {
  const d = new Date(Date.parse(iso) - 3 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 16);
}

/** ISO → "domingo 6 de diciembre a las 10:00" (hora de Argentina). */
export function formatLaunchDate(iso: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString("es-AR", { timeZone: AR_TZ, weekday: "long", day: "numeric", month: "long" });
  const time = d.toLocaleTimeString("es-AR", { timeZone: AR_TZ, hour: "2-digit", minute: "2-digit", hour12: false });
  return `${day} a las ${time}`;
}

/** Cuánto falta, en partes (para la cuenta regresiva). */
export function countdownParts(ms: number): { days: number; hours: number; minutes: number; seconds: number } {
  const total = Math.max(0, Math.floor(ms / 1000));
  return {
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
}
