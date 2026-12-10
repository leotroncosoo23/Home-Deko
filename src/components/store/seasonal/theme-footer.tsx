"use client";

import { ThemeHanging } from "./theme-hanging";
import { useSeasonalTheme } from "./theme-context";

/**
 * Detalle de la fecha especial arriba del pie de página (en toda la tienda):
 * la guirnalda o los banderines de la fecha cuelgan sobre el pie; las fechas
 * sin banderines llevan una línea con sus colores.
 */
const LINES: Record<string, string> = {
  "black-friday": "linear-gradient(90deg, #0a0a0a, #d4af37, #fff3c4, #d4af37, #0a0a0a)",
  cyber: "linear-gradient(90deg, #22d3ee, #818cf8, #e879f9, #22d3ee)",
  "ano-nuevo": "linear-gradient(90deg, #1e1b4b, #f5d37a, #fff3c4, #f5d37a, #1e1b4b)",
  "hot-sale": "linear-gradient(90deg, #c2410c, #f97316, #facc15, #f97316, #c2410c)",
  "dia-del-padre": "linear-gradient(90deg, #1e3a8a, #3b82f6, #93c5fd, #3b82f6, #1e3a8a)",
  primavera: "linear-gradient(90deg, #f9a8d4, #fde68a, #86efac, #c4b5fd, #f9a8d4)",
  "dia-de-la-madre": "linear-gradient(90deg, #9d174d, #f472b6, #fbcfe8, #f472b6, #9d174d)",
};

export function ThemeFooter() {
  const { key } = useSeasonalTheme();
  if (!key) return null;
  const line = LINES[key];
  return (
    <div aria-hidden className="relative z-10 h-0">
      {line ? (
        <div className="absolute inset-x-0 top-0 h-1" style={{ backgroundImage: line }} />
      ) : (
        <ThemeHanging themeKey={key} />
      )}
    </div>
  );
}
