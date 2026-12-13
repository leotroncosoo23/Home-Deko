import type { SeasonalThemeKey } from "@/lib/seasonal-themes";

/**
 * Diseño del CARTEL DE CUPÓN según la fecha especial: una sola plantilla
 * (theme-coupon-offer.tsx) que toma de acá los colores, el título chico y el
 * adorno. Los colores son los de la franja de cada fecha (theme-strip.tsx).
 *
 * Las clases van escritas completas (Tailwind solo genera las que ve en el
 * código). Los temas oscuros (Black Friday, Cyber, Año Nuevo) pintan todo el
 * cartel de noche, como el inicio.
 *
 * Textos sin marcas de la CACE: "Semana Hot" y "Semana Cyber".
 * Para sumar una fecha: su key en SEASONAL_THEME_KEYS y una entrada acá.
 */
export type CouponPopupStyle = {
  /** Título chico arriba del descuento ("Regalo de Navidad"). */
  eyebrow: string;
  /** Fondo y texto del encabezado. */
  header: string;
  /** Adorno que se repite, tenue, en el encabezado. */
  deco: string;
  /** Botón "Activar cupón", "Seguir comprando" y la pastillita. */
  button: string;
  /** El recuadro del código (borde punteado y fondo). */
  ticket: string;
  /** Color del código dentro del recuadro. */
  code: string;
  /** Cartel entero de noche. */
  dark?: boolean;
};

const BRAND_BUTTON = "bg-brand text-white hover:bg-brand-hover focus-visible:ring-brand/30";

export const COUPON_POPUP_STYLES: Record<SeasonalThemeKey, CouponPopupStyle> = {
  "san-valentin": {
    eyebrow: "Regalo de San Valentín",
    header: "bg-gradient-to-br from-[#9d174d] via-[#db2777] to-[#9d174d] text-white",
    deco: "♥",
    button: "bg-[#db2777] text-white hover:bg-[#be185d] focus-visible:ring-[#db2777]/30",
    ticket: "border-[#db2777]/50 bg-[#fdf2f8]",
    code: "text-[#be185d]",
  },
  pascuas: {
    eyebrow: "Sorpresa de Pascuas",
    header:
      "bg-[repeating-linear-gradient(135deg,#fef3c7_0_28px,#fce7f3_28px_56px,#dbeafe_56px_84px,#dcfce7_84px_112px)] text-[#5b3a1a]",
    deco: "🥚",
    button: BRAND_BUTTON,
    ticket: "border-[#d97706]/50 bg-[#fffbeb]",
    code: "text-[#92400e]",
  },
  "hot-sale": {
    eyebrow: "Semana Hot",
    header: "bg-gradient-to-br from-[#7c2d12] via-[#dc2626] to-[#7c2d12] text-[#fff7ed]",
    deco: "🔥",
    button: "bg-[#dc2626] text-white hover:bg-[#b91c1c] focus-visible:ring-[#dc2626]/30",
    ticket: "border-[#ea580c]/50 bg-[#fff7ed]",
    code: "text-[#c2410c]",
  },
  "dia-del-padre": {
    eyebrow: "Para papá",
    header: "bg-gradient-to-br from-[#172554] via-[#1d4ed8] to-[#172554] text-white",
    deco: "★",
    button: "bg-[#1d4ed8] text-white hover:bg-[#1e40af] focus-visible:ring-[#1d4ed8]/30",
    ticket: "border-[#1d4ed8]/50 bg-[#eff6ff]",
    code: "text-[#1e40af]",
  },
  "fiestas-patrias": {
    eyebrow: "Fiestas patrias",
    header: "bg-[linear-gradient(#74acdf_0_24%,#ffffff_24%_76%,#74acdf_76%)] text-[#1e3a5f]",
    deco: "☀️",
    button: "bg-[#1e3a5f] text-white hover:bg-[#172e4b] focus-visible:ring-[#1e3a5f]/30",
    ticket: "border-[#74acdf] bg-[#f0f7fd]",
    code: "text-[#1e3a5f]",
  },
  "dia-del-amigo": {
    eyebrow: "Para compartir con amigos",
    header: "bg-gradient-to-br from-[#0f766e] via-[#7c3aed] to-[#0f766e] text-white",
    deco: "✦",
    button: "bg-[#7c3aed] text-white hover:bg-[#6d28d9] focus-visible:ring-[#7c3aed]/30",
    ticket: "border-[#7c3aed]/50 bg-[#f5f3ff]",
    code: "text-[#6d28d9]",
  },
  "dia-del-nino": {
    eyebrow: "Día del Niño",
    header:
      "bg-[linear-gradient(135deg,#dc2626,#d97706,#ca8a04,#16a34a,#2563eb,#7c3aed)] text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.45)]",
    deco: "🎈",
    button: "bg-[#2563eb] text-white hover:bg-[#1d4ed8] focus-visible:ring-[#2563eb]/30",
    ticket: "border-[#2563eb]/50 bg-[#eff6ff]",
    code: "text-[#1d4ed8]",
  },
  primavera: {
    eyebrow: "Llegó la primavera",
    header: "bg-gradient-to-br from-[#fbcfe8] via-[#fef9c3] to-[#bbf7d0] text-[#831843]",
    deco: "🌸",
    button: "bg-[#db2777] text-white hover:bg-[#be185d] focus-visible:ring-[#db2777]/30",
    ticket: "border-[#db2777]/40 bg-[#fdf2f8]",
    code: "text-[#9d174d]",
  },
  "dia-de-la-madre": {
    eyebrow: "Para mamá",
    header: "bg-gradient-to-br from-[#831843] via-[#db2777] to-[#831843] text-white",
    deco: "💐",
    button: "bg-[#be185d] text-white hover:bg-[#9d174d] focus-visible:ring-[#be185d]/30",
    ticket: "border-[#db2777]/50 bg-[#fdf2f8]",
    code: "text-[#9d174d]",
  },
  cyber: {
    eyebrow: "Semana Cyber",
    header: "border-b border-[#22d3ee]/40 bg-[#070b1a] text-[#a5f3fc]",
    deco: "⚡",
    button: "bg-[#22d3ee] text-[#070b1a] hover:bg-[#67e8f9] focus-visible:ring-[#22d3ee]/40",
    ticket: "border-[#22d3ee]/60 bg-[#22d3ee]/10",
    code: "text-[#67e8f9]",
    dark: true,
  },
  "black-friday": {
    eyebrow: "Black Friday",
    header: "border-b border-[#d4af37]/50 bg-[#050505] text-[#f5d37a]",
    deco: "✦",
    button: "bg-[#d4af37] text-black hover:bg-[#f5d37a] focus-visible:ring-[#d4af37]/40",
    ticket: "border-[#d4af37]/60 bg-[#d4af37]/10",
    code: "text-[#f5d37a]",
    dark: true,
  },
  navidad: {
    eyebrow: "Regalo de Navidad",
    header: "bg-gradient-to-br from-[#14532d] via-[#9f1d1e] to-[#14532d] text-white",
    deco: "❄",
    button: BRAND_BUTTON,
    ticket: "border-[#14532d]/40 bg-[#f0fdf4]",
    code: "text-[#9f1d1e]",
  },
  "ano-nuevo": {
    eyebrow: "Brindemos por el año nuevo",
    header: "border-b border-[#f5d37a]/40 bg-gradient-to-br from-[#0b1026] via-[#1e1b4b] to-[#0b1026] text-[#f5d37a]",
    deco: "✦",
    button: "bg-[#f5d37a] text-[#0b1026] hover:bg-[#fde68a] focus-visible:ring-[#f5d37a]/40",
    ticket: "border-[#f5d37a]/60 bg-[#f5d37a]/10",
    code: "text-[#f5d37a]",
    dark: true,
  },
  aniversario: {
    eyebrow: "Cumple Home Deko",
    header: "bg-brand text-white",
    deco: "♥",
    button: BRAND_BUTTON,
    ticket: "border-brand/50 bg-brand-soft/60",
    code: "text-brand",
  },
};
