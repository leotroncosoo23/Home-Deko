import Image from "next/image";
import { cn } from "@/lib/utils";
import apiladoBlanco from "../../../public/brand/logo-apilado-blanco.png";
import apiladoNegro from "../../../public/brand/logo-apilado-negro.png";
import horizontalBlanco from "../../../public/brand/logo-horizontal-blanco.png";
import horizontalNegro from "../../../public/brand/logo-horizontal-negro.png";
import sinFraseBlanco from "../../../public/brand/logo-horizontal-sin-frase-blanco.png";
import sinFraseNegro from "../../../public/brand/logo-horizontal-sin-frase-negro.png";

type LogoProps = {
  /**
   * "horizontal": barra lateral del panel. "stacked" (apilado): login y páginas legales.
   * "wordmark": "Home ♥ Deko" SIN la frase "Artículos del hogar" (a tamaño de
   * encabezado la frase quedaba ilegible): encabezado y pie de la tienda.
   */
  variant?: "horizontal" | "stacked" | "wordmark";
  /** "dark": logo negro (fondos claros). "light": logo blanco (fondos rojos). */
  tone?: "dark" | "light";
  /** Ajustá el tamaño con el alto o el ancho, ej.: "h-10 w-auto" o "w-50 h-auto". */
  className?: string;
  /** Precargar la imagen: usarlo solo donde el logo se ve apenas abre la página. */
  preload?: boolean;
  /** true si al lado ya está escrito "Home Deko" (así el lector de pantalla no lo repite). */
  decorative?: boolean;
  /** Para mostrarlo más grande que el ancho de SIZES (ej.: "(min-width: 640px) 288px, 208px"). */
  sizes?: string;
};

const FILES = {
  horizontal: { dark: horizontalNegro, light: horizontalBlanco },
  stacked: { dark: apiladoNegro, light: apiladoBlanco },
  wordmark: { dark: sinFraseNegro, light: sinFraseBlanco },
} as const;

/**
 * Ancho máximo con el que se muestra cada variante (en px CSS). El navegador
 * lo multiplica por la densidad de la pantalla (2x, 3x) y baja la versión
 * justa, así se ve nítido en celular sin descargar el archivo original.
 * Si un lugar muestra el logo más grande, subir este valor.
 */
const SIZES = {
  horizontal: "133px",
  stacked: "200px",
  wordmark: "260px",
} as const;

/** Logo de Home Deko (archivos reales en public/brand/). */
export function Logo({ variant = "horizontal", tone = "dark", className, preload, decorative, sizes }: LogoProps) {
  return (
    <Image
      // width/height salen del archivo importado: proporción exacta, sin
      // deformarse ni avisos de Next. El tamaño en pantalla lo da className.
      src={FILES[variant][tone]}
      alt={decorative ? "" : "Home Deko"}
      sizes={sizes ?? SIZES[variant]}
      // Los trazos finos del logo se notan con la compresión por defecto (75)
      quality={90}
      preload={preload}
      className={cn(variant === "stacked" ? "h-auto w-50" : "h-10 w-auto", className)}
    />
  );
}
