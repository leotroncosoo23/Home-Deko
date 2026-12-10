import type { SeasonalThemeKey } from "@/lib/seasonal-themes";

/**
 * Lo que cuelga debajo de la franja, sobre el borde de arriba del banner:
 *   Navidad → guirnalda de pino con bolitas del árbol
 *   fechas de festejo → banderines con los colores de cada una
 * Es un dibujo (SVG) que se repite a lo ancho: no tapa el clic
 * (pointer-events-none) y no ocupa lugar (va encima, con position absolute).
 */

/** Banderines: 4 colores por tramo (se repiten). */
const BUNTING: Partial<Record<SeasonalThemeKey, [string, string, string, string]>> = {
  "fiestas-patrias": ["#74acdf", "#ffffff", "#74acdf", "#ffffff"],
  "dia-del-amigo": ["#14b8a6", "#facc15", "#8b5cf6", "#f97316"],
  "dia-del-nino": ["#ef4444", "#facc15", "#22c55e", "#3b82f6"],
  pascuas: ["#fde68a", "#f9a8d4", "#93c5fd", "#86efac"],
  aniversario: ["#c92728", "#ffffff", "#2b2b2b", "#ffffff"],
  "san-valentin": ["#f43f5e", "#fecdd3", "#e11d48", "#ffe4e6"],
};

export function ThemeHanging({ themeKey }: { themeKey: string }) {
  let svg: string | null = null;
  let className = "h-10 md:h-12";
  if (themeKey === "navidad") {
    svg = garlandSvg();
    className = "h-12 md:h-14";
  } else if (themeKey in BUNTING) {
    svg = buntingSvg(BUNTING[themeKey as SeasonalThemeKey]!);
  }
  if (!svg) return null;

  return (
    <div
      aria-hidden
      className={`pointer-events-none absolute inset-x-0 top-0 ${className} bg-repeat-x drop-shadow-[0_3px_3px_rgb(0_0_0/0.18)]`}
      style={{ backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`, backgroundSize: "auto 100%" }}
    />
  );
}

/** Tramo de 128 × 36: dos curvas de piolín con 2 banderines cada una. */
function buntingSvg([a, b, c, d]: [string, string, string, string]): string {
  const flag = (points: string, fill: string) =>
    `<path d="${points}" fill="${fill}" stroke="rgba(0,0,0,0.12)" stroke-width="0.6"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 36">
<path d="M0 2Q32 10 64 2Q96 10 128 2" stroke="#7c6f64" stroke-width="1.2" fill="none"/>
${flag("M6 3.4L30 6L18 30Z", a)}${flag("M34 6L58 3.4L46 30Z", b)}
${flag("M70 3.4L94 6L82 30Z", c)}${flag("M98 6L122 3.4L110 30Z", d)}
</svg>`;
}

/** Tramo de 120 × 52: guirnalda de pino con 3 bolitas (roja, dorada y plateada). */
function garlandSvg(): string {
  const ball = (x: number, top: number, cy: number, r: number, fill: string, shine: string) =>
    `<path d="M${x} ${top}V${cy - r - 2}" stroke="#a3a3a3" stroke-width="0.8"/>
<rect x="${x - 2.2}" y="${cy - r - 3}" width="4.4" height="3.2" rx="0.8" fill="#d4af37"/>
<circle cx="${x}" cy="${cy}" r="${r}" fill="${fill}"/>
<circle cx="${x - r * 0.35}" cy="${cy - r * 0.35}" r="${r * 0.32}" fill="${shine}" opacity="0.75"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 52">
${ball(30, 12, 32, 7, "#dc2626", "#fecaca")}
${ball(90, 12, 38, 7, "#eab308", "#fef9c3")}
${ball(60, 15, 26, 5, "#cbd5e1", "#ffffff")}
<path d="M0 4Q60 26 120 4" stroke="#14532d" stroke-width="9" fill="none" stroke-linecap="round"/>
<path d="M0 4Q60 26 120 4" stroke="#22803f" stroke-width="5" fill="none" stroke-dasharray="2 3" stroke-linecap="round"/>
<circle cx="18" cy="9" r="1.6" fill="#fde047"/><circle cx="45" cy="14.5" r="1.6" fill="#f87171"/>
<circle cx="75" cy="14.5" r="1.6" fill="#93c5fd"/><circle cx="102" cy="9" r="1.6" fill="#fde047"/>
</svg>`;
}
