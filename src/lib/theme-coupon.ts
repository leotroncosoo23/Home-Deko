import { formatDay, shortARS, type CouponKind } from "@/lib/coupons";
import type { SeasonalThemeKey } from "@/lib/seasonal-themes";

/**
 * CARTEL DE CUPÓN de las fechas especiales (rama cartel-cupon-fecha).
 *
 * En una fecha especial, el inicio muestra un cartel con el cupón que eligió
 * el desarrollador en Apariencia (seasonal_themes.coupon_id). El cliente toca
 * "Activar cupón": el código queda en su navegador (hd_cupon), el carrito
 * muestra lo que descuenta y el checkout lo trae aplicado.
 *
 * Acá: el tipo, los textos y las reglas puras (con tests). Las cuentas del
 * descuento las hace SIEMPRE la base (coupon_quote), igual que al cobrar.
 */

/** El cupón que ofrece el cartel hoy (lo arma getThemeCoupon en store-data.ts). */
export type ThemeCoupon = {
  themeKey: SeasonalThemeKey;
  code: string;
  kind: CouponKind;
  value: number | null;
  minPurchase: number | null;
  /** Último día (de Argentina) en que vale, o null. */
  endsOn: string | null;
};

/** localStorage: el código del cupón activado. */
export const ACTIVE_COUPON_STORAGE_KEY = "hd_cupon";

/**
 * localStorage: "ya vio el cartel" de esta fecha y este cupón. Si cambian el
 * cupón de la fecha, el cartel nuevo se vuelve a mostrar una vez.
 */
export function popupSeenStorageKey(c: Pick<ThemeCoupon, "themeKey" | "code">): string {
  return `hd_cartel_${c.themeKey}_${c.code}`;
}

/** Título del cartel: "10% OFF en tu compra", "$ 5.000 OFF en tu compra", "Envío gratis en tu compra". */
export function themeCouponHeadline(c: Pick<ThemeCoupon, "kind" | "value">): string {
  if (c.kind === "percent") return `${c.value ?? 0}% OFF en tu compra`;
  if (c.kind === "fixed") return `${shortARS(c.value ?? 0)} OFF en tu compra`;
  return "Envío gratis en tu compra";
}

/** Corto, para la pastilla y el carrito: "10% OFF", "$ 5.000 OFF", "Envío gratis". */
export function themeCouponShort(c: Pick<ThemeCoupon, "kind" | "value">): string {
  if (c.kind === "percent") return `${c.value ?? 0}% OFF`;
  if (c.kind === "fixed") return `${shortARS(c.value ?? 0)} OFF`;
  return "Envío gratis";
}

/**
 * Las condiciones, en renglones cortos y con las mismas reglas que cobra la
 * base: los cupones valen solo en 1 pago; el de envío gratis, solo con envío.
 */
export function themeCouponConditions(c: Pick<ThemeCoupon, "kind" | "minPurchase" | "endsOn">): string[] {
  const lines = [c.kind === "free_shipping" ? "Con envío a domicilio, pagando en 1 pago" : "Pagando en 1 pago"];
  if (c.minPurchase) lines.push(`En compras desde ${shortARS(c.minPurchase)}`);
  if (c.endsOn) lines.push(`Válido hasta el ${formatDay(c.endsOn).slice(0, 5)}`);
  return lines;
}

/**
 * Qué se muestra en el inicio:
 *   "popup" → el cartel (la primera vez de esta fecha y este cupón)
 *   "pill"  → la pastillita "Activar cupón" (lo cerró sin activarlo)
 *   null    → nada (no hay cupón, la tienda se ve con otra fecha, o ya lo activó)
 */
export function themeCouponDisplay(input: {
  coupon: Pick<ThemeCoupon, "themeKey" | "code"> | null;
  /** La fecha con la que se ve la tienda en este navegador (useSeasonalTheme). */
  visibleThemeKey: SeasonalThemeKey | null;
  activeCode: string | null;
  seen: boolean;
}): "popup" | "pill" | null {
  const { coupon, visibleThemeKey, activeCode, seen } = input;
  if (!coupon || visibleThemeKey !== coupon.themeKey) return null;
  if (activeCode === coupon.code) return null;
  return seen ? "pill" : "popup";
}

/**
 * Páginas donde el cartel y la pastilla NO van: finalizar compra (el cupón
 * ya viene aplicado ahí) y la página del pedido (la compra ya está hecha).
 */
const OFFER_HIDDEN_PREFIXES = ["/finalizar-compra", "/pedido"];

export function themeCouponHiddenOn(pathname: string | null): boolean {
  if (!pathname) return false;
  return OFFER_HIDDEN_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Lo guardado en el navegador → código válido o null. */
export function parseActiveCouponCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const code = raw.trim().toUpperCase();
  return /^[A-Z0-9-]{3,30}$/.test(code) ? code : null;
}

/** Respuesta de quoteActiveCoupon (carrito): lo que descuenta el cupón activado. */
export type ActiveCouponQuote =
  /** Vale: el descuento de los productos (envío gratis: lo que se ahorra con envío a domicilio). */
  | { status: "ok"; code: string; kind: CouponKind; discount: number }
  /** Le falta para el mínimo. */
  | { status: "minimum"; code: string; missing: number; minPurchase: number }
  /** Vale, pero no cambia nada (ofertas mejores, o el envío ya es gratis). */
  | { status: "no_effect"; code: string; kind: CouponKind }
  /** Ya no se ofrece (terminó la fecha, se pausó, venció o se agotó): se desactiva. */
  | { status: "gone"; code: string }
  /** No se pudo consultar ahora (no se toca nada). */
  | { status: "error" };
