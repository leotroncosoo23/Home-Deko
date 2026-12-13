/**
 * FECHAS ESPECIALES: temas de temporada para el inicio de la tienda
 * (Navidad, Año Nuevo, Black Friday, Día de la Madre…).
 *
 * Cada tema está DISEÑADO en el código (efectos, colores y decoración de las
 * tarjetas: src/components/store/seasonal/ y globals.css). En la base
 * (tabla seasonal_themes) solo se guarda, por tema: si está prendido, desde
 * y hasta qué día se ve, y un mensaje opcional para la franja de arriba.
 *
 * Este archivo es PURO (sin base ni navegador): lo usan la tienda, el panel
 * y los tests (seasonal-themes.test.ts).
 *
 * Fechas: siempre DÍAS de Argentina ("2026-12-25"). Un tema se ve desde las
 * 00:00 del "desde" hasta las 23:59 del "hasta".
 */

// ---------------------------------------------------------------------------
// Catálogo de temas
// ---------------------------------------------------------------------------

export const SEASONAL_THEME_KEYS = [
  "san-valentin",
  "pascuas",
  "hot-sale",
  "dia-del-padre",
  "fiestas-patrias",
  "dia-del-amigo",
  "dia-del-nino",
  "primavera",
  "dia-de-la-madre",
  "cyber",
  "black-friday",
  "navidad",
  "ano-nuevo",
  "aniversario",
] as const;

export type SeasonalThemeKey = (typeof SEASONAL_THEME_KEYS)[number];

export type DayRange = { startsOn: string; endsOn: string };

export type SeasonalThemeInfo = {
  key: SeasonalThemeKey;
  /** Nombre en el panel. */
  name: string;
  emoji: string;
  /** Qué se ve en la tienda (para el panel). */
  looks: string;
  /** Texto de la franja de arriba si no se escribe otro. */
  defaultMessage: string;
  /** Fechas sugeridas del año dado (null = sin sugerencia: las elige el desarrollador). */
  suggest: ((year: number) => DayRange) | null;
  /** El inicio y el catálogo se ponen oscuros (Black Friday, Cyber, Año Nuevo). */
  dark: boolean;
  /** Franja con "Termina en 1 d 04:12:33" (promos: Black Friday, Cyber, Hot Sale). */
  countdown?: boolean;
};

/** Largo máximo del mensaje de la franja (igual que el check de la base). */
export const THEME_MESSAGE_MAX = 80;

/*
 * Ojo con las marcas: "Hot Sale" y "CyberMonday" son marcas de la CACE. En el
 * PANEL se nombran así (es como las conocen), pero los textos de la TIENDA
 * (defaultMessage) no las usan: "Semana Hot", "Semana Cyber".
 */
export const SEASONAL_THEMES: readonly SeasonalThemeInfo[] = [
  {
    key: "san-valentin",
    name: "San Valentín",
    emoji: "💘",
    looks: "Corazones que suben flotando y tarjetas con un corazón en la esquina.",
    defaultMessage: "San Valentín: regalos con amor para la casa",
    suggest: (y) => ({ startsOn: day(y, 2, 7), endsOn: day(y, 2, 14) }),
    dark: false,
  },
  {
    key: "pascuas",
    name: "Pascuas",
    emoji: "🐣",
    looks: "Huevitos de colores que caen y tarjetas con un huevo pintado.",
    defaultMessage: "¡Felices Pascuas!",
    suggest: (y) => {
      const easter = easterSunday(y);
      return { startsOn: addDays(easter, -7), endsOn: easter };
    },
    dark: false,
  },
  {
    key: "hot-sale",
    name: "Hot Sale",
    emoji: "🔥",
    looks: "Chispas de fuego que suben y tarjetas con un brillo naranja, como brasas.",
    defaultMessage: "Semana Hot: ofertas que queman",
    // La CACE lo hace en mayo, de lunes a miércoles (2024: 13–15; 2025: 12–14).
    suggest: (y) => {
      const monday = nthWeekday(y, 5, 1, 2);
      return { startsOn: monday, endsOn: addDays(monday, 2) };
    },
    dark: false,
    countdown: true,
  },
  {
    key: "dia-del-padre",
    name: "Día del Padre",
    emoji: "👔",
    looks: "Estrellitas y papelitos en azul, y tarjetas con un moño de corbata.",
    defaultMessage: "Día del Padre: regalos para papá",
    // Tercer domingo de junio.
    suggest: (y) => weekBefore(nthWeekday(y, 6, 0, 3)),
    dark: false,
  },
  {
    key: "fiestas-patrias",
    name: "Fiestas patrias",
    emoji: "🇦🇷",
    looks: "Papelitos celestes y blancos, banderines arriba y una escarapela en cada tarjeta. Sirve para el 25 de Mayo y el 9 de Julio.",
    defaultMessage: "¡Viva la Patria!",
    suggest: (y) => ({ startsOn: day(y, 7, 3), endsOn: day(y, 7, 9) }),
    dark: false,
  },
  {
    key: "dia-del-amigo",
    name: "Día del Amigo",
    emoji: "🤝",
    looks: "Papelitos de colores, banderines y tarjetas con estrellitas.",
    defaultMessage: "Feliz Día del Amigo",
    suggest: (y) => ({ startsOn: day(y, 7, 14), endsOn: day(y, 7, 20) }),
    dark: false,
  },
  {
    key: "dia-del-nino",
    name: "Día del Niño",
    emoji: "🎈",
    looks: "Globos de colores que suben, banderines y tarjetas con borde arcoíris.",
    defaultMessage: "Día del Niño: ¡a jugar!",
    // Tercer domingo de agosto.
    suggest: (y) => weekBefore(nthWeekday(y, 8, 0, 3)),
    dark: false,
  },
  {
    key: "primavera",
    name: "Primavera",
    emoji: "🌸",
    looks: "Flores y pétalos que caen con el viento y tarjetas con flores en la esquina.",
    defaultMessage: "Llegó la primavera",
    suggest: (y) => ({ startsOn: day(y, 9, 15), endsOn: day(y, 9, 21) }),
    dark: false,
  },
  {
    key: "dia-de-la-madre",
    name: "Día de la Madre",
    emoji: "💐",
    looks: "Pétalos y corazones que caen suave y tarjetas con un ramito de flores.",
    defaultMessage: "Día de la Madre: regalos para mamá",
    // Tercer domingo de octubre.
    suggest: (y) => weekBefore(nthWeekday(y, 10, 0, 3)),
    dark: false,
  },
  {
    key: "cyber",
    name: "CyberMonday",
    emoji: "⚡",
    looks: "Inicio oscuro con neón azul y violeta, grilla de fondo, chispas eléctricas y tarjetas con borde de neón.",
    defaultMessage: "Semana Cyber: ofertas online",
    // La CACE lo hace en noviembre, el primer lunes (2024: 4–6; 2025: 3–5).
    suggest: (y) => {
      const monday = nthWeekday(y, 11, 1, 1);
      return { startsOn: monday, endsOn: addDays(monday, 2) };
    },
    dark: true,
    countdown: true,
  },
  {
    key: "black-friday",
    name: "Black Friday",
    emoji: "🖤",
    looks: "Inicio en negro con dorado, cinta \"BLACK FRIDAY\" que corre, destellos y tarjetas con marco dorado.",
    defaultMessage: "BLACK FRIDAY",
    // El viernes después del cuarto jueves de noviembre, hasta el lunes.
    suggest: (y) => {
      const friday = addDays(nthWeekday(y, 11, 4, 4), 1);
      return { startsOn: friday, endsOn: addDays(friday, 3) };
    },
    dark: true,
    countdown: true,
  },
  {
    key: "navidad",
    name: "Navidad",
    emoji: "🎄",
    looks: "Nieve que cae, guirnalda con bolitas del árbol, Papá Noel en trineo que cruza cada tanto y tarjetas con un marco de hielo celeste cristalino y un copo en la esquina.",
    defaultMessage: "¡Feliz Navidad! Regalos para toda la casa",
    suggest: (y) => ({ startsOn: day(y, 12, 1), endsOn: day(y, 12, 25) }),
    dark: false,
  },
  {
    key: "ano-nuevo",
    name: "Año Nuevo",
    emoji: "🎆",
    looks: "Inicio de noche con fuegos artificiales, cohetes que suben, destellos dorados y la cuenta regresiva \"Se acerca el año nuevo\".",
    defaultMessage: "¡Feliz año nuevo!",
    suggest: (y) => ({ startsOn: day(y, 12, 26), endsOn: day(y + 1, 1, 1) }),
    dark: true,
  },
  {
    key: "aniversario",
    name: "Aniversario de Home Deko",
    emoji: "🎉",
    looks: "Papelitos rojos y blancos, banderines de la marca y tarjetas con un corazón.",
    defaultMessage: "¡Cumplimos años y lo festejamos con vos!",
    suggest: null,
    dark: false,
  },
];

const BY_KEY = new Map(SEASONAL_THEMES.map((t) => [t.key, t]));

export function isSeasonalThemeKey(value: unknown): value is SeasonalThemeKey {
  return typeof value === "string" && BY_KEY.has(value as SeasonalThemeKey);
}

export function themeInfo(key: SeasonalThemeKey): SeasonalThemeInfo {
  return BY_KEY.get(key)!;
}

// ---------------------------------------------------------------------------
// Estado de cada tema y cuál se ve hoy
// ---------------------------------------------------------------------------

/** Una fila de seasonal_themes, como la usa la app. */
export type SeasonalThemeSetting = {
  key: SeasonalThemeKey;
  enabled: boolean;
  startsOn: string | null;
  endsOn: string | null;
  message: string | null;
  /** Logo especial (Storage, carpeta temas/), o null = el de siempre. */
  logoPath?: string | null;
  /** Cupón del cartel del inicio (solo en el panel), o null = sin cartel. */
  couponId?: string | null;
};

/** Lo que necesita la tienda para dibujar el tema. */
export type ActiveSeasonalTheme = { key: SeasonalThemeKey; message: string | null; endsOn: string | null };

/**
 *   live      → prendido y hoy está entre sus fechas (se ve en la tienda)
 *   scheduled → prendido, empieza más adelante
 *   ended     → prendido, ya pasó
 *   off       → apagado
 */
export type SeasonalThemeStatus = "live" | "scheduled" | "ended" | "off";

export function themeStatus(s: SeasonalThemeSetting, today: string): SeasonalThemeStatus {
  if (!s.enabled || !s.startsOn || !s.endsOn) return "off";
  if (today < s.startsOn) return "scheduled";
  if (today > s.endsOn) return "ended";
  return "live";
}

/**
 * El tema que se ve hoy, o null. La base no deja superponer dos temas
 * prendidos; si igual pasara, gana el que empezó más tarde (el más puntual).
 */
export function activeTheme(settings: SeasonalThemeSetting[], today: string): ActiveSeasonalTheme | null {
  const live = settings
    .filter((s) => themeStatus(s, today) === "live")
    .sort((a, b) => (a.startsOn! < b.startsOn! ? 1 : -1));
  const s = live[0];
  return s ? { key: s.key, message: s.message, endsOn: s.endsOn } : null;
}

/** ¿Se pisan dos rangos de días? (los dos extremos cuentan) */
export function rangesOverlap(a: DayRange, b: DayRange): boolean {
  return a.startsOn <= b.endsOn && b.startsOn <= a.endsOn;
}

/**
 * El primer tema prendido (que no sea `key`) cuyas fechas se pisan con las
 * dadas, o null. Misma regla que save_seasonal_theme() en la base.
 */
export function overlappingTheme(
  key: SeasonalThemeKey,
  range: DayRange,
  settings: SeasonalThemeSetting[],
): SeasonalThemeSetting | null {
  return (
    settings.find(
      (s) =>
        s.key !== key &&
        s.enabled &&
        s.startsOn &&
        s.endsOn &&
        rangesOverlap(range, { startsOn: s.startsOn, endsOn: s.endsOn }),
    ) ?? null
  );
}

/**
 * Fechas sugeridas: las de este año o, si ya pasaron, las del que viene.
 * null si el tema no tiene sugerencia (Aniversario).
 */
export function suggestedRange(key: SeasonalThemeKey, today: string): DayRange | null {
  const suggest = themeInfo(key).suggest;
  if (!suggest) return null;
  const year = Number(today.slice(0, 4));
  // Año Nuevo arranca en diciembre del año anterior: mirar también ese.
  for (const y of [year - 1, year, year + 1]) {
    const r = suggest(y);
    if (r.endsOn >= today) return r;
  }
  return suggest(year + 1);
}

// ---------------------------------------------------------------------------
// Caché: cuándo vence
// ---------------------------------------------------------------------------

/** Argentina: UTC−3 todo el año (sin horario de verano). */
const AR_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Hoy en Argentina, como "2026-12-10". */
export function argentinaToday(now: Date = new Date()): string {
  return new Date(now.getTime() - AR_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Segundos hasta la próxima medianoche de Argentina en la que algún tema
 * prendido empieza o termina, o null si ninguno va a cambiar solo. Con esto
 * la caché del inicio vence justo a tiempo (como el descuento general).
 */
export function secondsUntilThemeChange(settings: SeasonalThemeSetting[], now: Date = new Date()): number | null {
  const boundaries: number[] = [];
  for (const s of settings) {
    if (!s.enabled || !s.startsOn || !s.endsOn) continue;
    boundaries.push(argentinaMidnight(s.startsOn), argentinaMidnight(s.endsOn) + DAY_MS);
  }
  const next = boundaries.filter((t) => t > now.getTime()).sort((a, b) => a - b)[0];
  return next === undefined ? null : Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}

function argentinaMidnight(d: string): number {
  return Date.parse(`${d}T00:00:00Z`) + AR_OFFSET_MS;
}

// ---------------------------------------------------------------------------
// Año Nuevo: "Se acerca 2027 · faltan 5 días"
// ---------------------------------------------------------------------------

/**
 * Cuenta regresiva al próximo 1 de enero (hoy en Argentina). El 1 de enero
 * mismo: days = 0 y year = el año que empezó ("¡Feliz 2027!").
 */
export function newYearCountdown(today: string): { year: number; days: number } {
  const year = Number(today.slice(0, 4));
  if (today.slice(5) === "01-01") return { year, days: 0 };
  const target = Date.parse(`${year + 1}-01-01T00:00:00Z`);
  return { year: year + 1, days: Math.round((target - Date.parse(`${today}T00:00:00Z`)) / DAY_MS) };
}

// ---------------------------------------------------------------------------
// Promos: "Termina en 1 d 04:12:33"
// ---------------------------------------------------------------------------

/** Último instante del "hasta" (23:59:59 de Argentina), en milisegundos. */
export function themeEndsAt(endsOn: string): number {
  return argentinaMidnight(endsOn) + DAY_MS - 1000;
}

/**
 * Cuenta regresiva hasta `endsAt`: "1 d 04:12:33", "04:12:33" (menos de un
 * día) o null si ya terminó.
 */
export function formatCountdown(endsAt: number, now: number): string | null {
  const total = Math.floor((endsAt - now) / 1000);
  if (total < 0) return null;
  const days = Math.floor(total / 86400);
  const pad = (n: number) => String(n).padStart(2, "0");
  const clock = `${pad(Math.floor((total % 86400) / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
  return days > 0 ? `${days} d ${clock}` : clock;
}

// ---------------------------------------------------------------------------
// Ayudas de calendario (todo en días "AAAA-MM-DD", sin zona horaria)
// ---------------------------------------------------------------------------

function day(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function addDays(d: string, n: number): string {
  return new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** Los 7 días que terminan en `d` (la semana antes de un domingo especial). */
function weekBefore(d: string): DayRange {
  return { startsOn: addDays(d, -6), endsOn: d };
}

/**
 * El n-ésimo día de la semana de un mes. weekday: 0 = domingo … 6 = sábado.
 * Ej.: tercer domingo de octubre de 2026 → nthWeekday(2026, 10, 0, 3) = "2026-10-18".
 */
export function nthWeekday(y: number, month: number, weekday: number, n: number): string {
  const first = new Date(Date.UTC(y, month - 1, 1)).getUTCDay();
  const date = 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
  return day(y, month, date);
}

/** Domingo de Pascua (calendario gregoriano, algoritmo de Meeus/Jones/Butcher). */
export function easterSunday(y: number): string {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const dayOfMonth = ((h + l - 7 * m + 114) % 31) + 1;
  return day(y, month, dayOfMonth);
}
