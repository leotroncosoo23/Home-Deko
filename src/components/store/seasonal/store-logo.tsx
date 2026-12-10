"use client";

import { cn } from "cn";
import { Logo } from "@/components/brand/logo";
import { useSeasonalTheme } from "./theme-context";

/**
 * Logo "Home ♥ Deko" de la tienda (encabezado, menú del celular y pie).
 * Durante una fecha especial con logo propio (panel → Apariencia → Fechas
 * especiales) muestra ese; si no, el de siempre.
 *
 * El logo especial es un <img> común: sale de Storage con su propio tamaño
 * (cualquier proporción) y ya llega optimizado (se comprime al subirlo).
 * Como lleva adornos arriba y abajo de las letras (gorro, luces, flores…),
 * va MÁS ALTO que el de siempre (themedClassName), así las letras se ven
 * del mismo tamaño. Cada lugar elige su alto sin agrandar el encabezado.
 */
export function StoreLogo({
  className,
  themedClassName,
  preload,
  decorative,
}: {
  /** Alto del logo de siempre. */
  className?: string;
  /** Alto del logo de la fecha (si no se pasa, el mismo que el de siempre). */
  themedClassName?: string;
  preload?: boolean;
  decorative?: boolean;
}) {
  const { logoUrl } = useSeasonalTheme();
  if (logoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- logo subido en el panel, ya optimizado y de proporción libre
      <img
        src={logoUrl}
        alt={decorative ? "" : "Home Deko"}
        fetchPriority={preload ? "high" : undefined}
        className={cn("h-10 w-auto max-w-full object-contain", themedClassName ?? className)}
      />
    );
  }
  return <Logo variant="wordmark" preload={preload} decorative={decorative} className={className} />;
}
