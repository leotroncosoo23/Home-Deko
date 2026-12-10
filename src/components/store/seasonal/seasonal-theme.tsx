"use client";

import dynamic from "next/dynamic";
import { useReducedMotion, useSeasonalTheme } from "./theme-context";
import { ThemeHanging } from "./theme-hanging";

/**
 * FECHA ESPECIAL arriba de una página de la tienda (la franja con el mensaje
 * va en toda la tienda, debajo del menú: store-strip.tsx):
 *
 *   [guirnalda/banderines] ← cuelgan sobre el banner (solo en el inicio)
 *   [animaciones]          ← nieve, cohetes, corazones… en un <canvas> (theme-motion.tsx)
 *
 * variant:
 *   "home"    → inicio: todo (con el desfile de la fecha: Papá Noel, la avioneta…).
 *   "catalog" → todos los productos, categorías y búsqueda: menos
 *               partículas y sin guirnalda (el desfile, sí).
 *
 * La fecha sale del contexto (theme-context.tsx): la del día o la de la
 * vista previa. La página que lo usa marca su contenido con data-tema-page
 * (así el CSS decora sus tarjetas y, en los temas oscuros, la pone de noche).
 *
 * Las animaciones bajan su código recién si hay una fecha; no corren con
 * "reducir movimiento" ni con las animaciones pausadas.
 */

const ThemeMotion = dynamic(() => import("./theme-motion").then((m) => m.ThemeMotion), { ssr: false });

export function SeasonalTheme({ variant = "home" }: { variant?: "home" | "catalog" }) {
  const { key } = useSeasonalTheme();
  const reduced = useReducedMotion();
  if (!key) return null;

  return (
    <div data-tema-deco className="relative z-20">
      {/* Guirnalda o banderines colgando sobre el banner (solo en el inicio) */}
      {variant === "home" && (
        <div className="absolute inset-x-0 top-0">
          <ThemeHanging themeKey={key} />
        </div>
      )}
      {!reduced && (
        <ThemeMotion themeKey={key} intensity={variant === "home" ? 1 : 0.4} />
      )}
    </div>
  );
}
