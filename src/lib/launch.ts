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

/**
 * En qué etapa está la cuenta regresiva (cambia el título de la página
 * "Muy pronto" para que se sienta cada vez más cerca):
 *   days       → falta 1 día o más
 *   hours      → menos de 24 horas
 *   lastHour   → menos de 1 hora
 *   lastMinute → menos de 1 minuto
 *   open       → llegó la hora
 */
export type LaunchPhase = "days" | "hours" | "lastHour" | "lastMinute" | "open";

export function launchPhase(ms: number): LaunchPhase {
  if (ms <= 0) return "open";
  if (ms < 60_000) return "lastMinute";
  if (ms < 3_600_000) return "lastHour";
  if (ms < 86_400_000) return "hours";
  return "days";
}

/**
 * Link de Google Calendar para agendar la apertura (evento de 1 hora).
 * Las fechas van en UTC con el formato que pide Google: 20261206T130000Z.
 */
export function launchCalendarUrl(launchAt: string, storeUrl: string | null): string | null {
  const start = Date.parse(launchAt);
  if (!Number.isFinite(start)) return null;
  const fmt = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: CALENDAR_TITLE,
    dates: `${fmt(start)}/${fmt(start + 60 * 60 * 1000)}`,
    details: storeUrl
      ? `Abre la tienda online de Home Deko: bazar, blanquería y deco para tu casa. Entrá en ${storeUrl}`
      : "Abre la tienda online de Home Deko: bazar, blanquería y deco para tu casa.",
    ctz: AR_TZ,
  });
  if (storeUrl) params.set("location", storeUrl);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

const CALENDAR_TITLE = "Apertura de la tienda online de Home Deko";

/**
 * Link para Android que abre la APP de calendario del celular (que ya tiene
 * la cuenta iniciada) en "Nuevo evento", con todo cargado: así no pide
 * iniciar sesión como la web de Google Calendar. Si el celular no puede
 * abrirla, Chrome va a fallbackUrl (el archivo .ics).
 * Formato "intent:" de Chrome para Android; los textos van codificados.
 */
export function launchAndroidCalendarIntent(
  launchAt: string,
  storeUrl: string | null,
  fallbackUrl: string,
): string | null {
  const start = Date.parse(launchAt);
  if (!Number.isFinite(start)) return null;
  const enc = encodeURIComponent;
  const description = storeUrl
    ? `Abre la tienda online de Home Deko: bazar, blanquería y deco para tu casa. Entrá en ${storeUrl}`
    : "Abre la tienda online de Home Deko: bazar, blanquería y deco para tu casa.";
  const parts = [
    "action=android.intent.action.INSERT",
    "type=vnd.android.cursor.item/event",
    `S.title=${enc(CALENDAR_TITLE)}`,
    `S.description=${enc(description)}`,
    ...(storeUrl ? [`S.eventLocation=${enc(storeUrl)}`] : []),
    `l.beginTime=${start}`,
    `l.endTime=${start + 60 * 60 * 1000}`,
    `S.browser_fallback_url=${enc(fallbackUrl)}`,
  ];
  return `intent:#Intent;${parts.join(";")};end`;
}

/**
 * Archivo de calendario (.ics) con la apertura: en iPhone abre directo
 * "Agregar al calendario" con todo cargado; en Android y en la compu, el
 * calendario que tenga la persona. Evento de 1 hora y aviso 1 hora antes.
 * stamp: cuándo se armó (DTSTAMP). null si la fecha no es válida.
 */
export function launchIcs(launchAt: string, storeUrl: string | null, stamp: Date): string | null {
  const start = Date.parse(launchAt);
  if (!Number.isFinite(start)) return null;
  const fmt = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  // Texto de iCalendar: escapar \ ; , y saltos de línea.
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
  const description = storeUrl
    ? `Abre la tienda online de Home Deko: bazar, blanquería y deco para tu casa. Entrá en ${storeUrl}`
    : "Abre la tienda online de Home Deko: bazar, blanquería y deco para tu casa.";

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Home Deko//Apertura//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:apertura-${fmt(start)}@homedeko`,
    `DTSTAMP:${fmt(stamp.getTime())}`,
    `DTSTART:${fmt(start)}`,
    `DTEND:${fmt(start + 60 * 60 * 1000)}`,
    `SUMMARY:${esc(CALENDAR_TITLE)}`,
    `DESCRIPTION:${esc(description)}`,
    ...(storeUrl ? [`URL:${storeUrl}`, `LOCATION:${esc(storeUrl)}`] : []),
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${esc("En 1 hora abre la tienda online de Home Deko")}`,
    "TRIGGER:-PT1H",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  // Las líneas largas se cortan (la norma pide 75 bytes: 60 caracteres deja
  // margen para las tildes) y siguen en la línea de abajo con un espacio.
  const fold = (line: string) => line.match(/.{1,60}/g)!.join("\r\n ");
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

/**
 * LAUNCH_PREVIEW="2026-12-06T10:00" (hora de Argentina), SOLO en desarrollo:
 * "Muy pronto" y /api/apertura usan esa fecha sin tocar la base de producción.
 */
export function launchPreview(): string | null {
  if (process.env.NODE_ENV === "production") return null;
  return process.env.LAUNCH_PREVIEW ? argentinaLocalToIso(process.env.LAUNCH_PREVIEW) : null;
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
