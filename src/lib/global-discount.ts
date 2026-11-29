/**
 * DESCUENTO GENERAL (Black Friday, aniversario…): un % para TODOS los
 * productos, solo sobre el precio en 1 pago (contado).
 *
 * La regla que cobra vive en la base (supabase/migrations/
 * 20261211000001_pagos_y_descuento_general.sql): global_discount_percent()
 * y las vistas store_products / store_variants ya devuelven final_price con
 * el descuento aplicado, y create_order / coupon_quote cobran ese número.
 * Este archivo repite la MISMA regla para:
 *   - saber si está vigente y cuándo cambia (caché de la tienda);
 *   - la etiqueta "-20% BLACK FRIDAY";
 *   - la vista previa en local (DISCOUNT_PREVIEW) y los tests.
 *
 * Regla:
 *   - Vigente si está prendido, el % está entre 1 y 90 y HOY (día de
 *     Argentina) está entre "desde" y "hasta" (inclusive; sin fecha = sin límite).
 *   - precio con descuento general = precio cargado × (1 − %/100), a centavos.
 *   - Con oferta del producto: se cobra el MENOR de los dos (gana el mayor
 *     descuento; nunca se suman).
 *   - El precio de lista (cuotas) no cambia: se calcula sobre el precio cargado.
 */

export const GLOBAL_DISCOUNT_MIN = 1;
export const GLOBAL_DISCOUNT_MAX = 90;
export const GLOBAL_DISCOUNT_LABEL_MAX = 20;

export type GlobalDiscountSettings = {
  enabled: boolean;
  /** 1 a 90. */
  percent: number;
  /** Opcional ("BLACK FRIDAY"); "" = sin etiqueta. */
  label: string;
  /** Días de Argentina "AAAA-MM-DD", o null (sin límite). */
  startsOn: string | null;
  endsOn: string | null;
  /** "Permitir cupones durante el descuento general" (apagado por defecto). */
  couponsAllowed: boolean;
};

export const DEFAULT_GLOBAL_DISCOUNT: GlobalDiscountSettings = {
  enabled: false,
  percent: 10,
  label: "",
  startsOn: null,
  endsOn: null,
  couponsAllowed: false,
};

/** Lo que la tienda necesita saber de un descuento general vigente. */
export type ActiveGlobalDiscount = {
  percent: number;
  /** null = sin etiqueta. */
  label: string | null;
  couponsAllowed: boolean;
};

const AR_TZ = "America/Argentina/Buenos_Aires";
/** Argentina es UTC−3 todo el año (sin horario de verano). */
const AR_OFFSET_MS = 3 * 60 * 60 * 1000;

/** "AAAA-MM-DD" del día de hoy en Argentina. */
export function argentinaDay(now: Date = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: AR_TZ });
}

/** El descuento general vigente ese día (de Argentina), o null. */
export function activeGlobalDiscount(
  s: GlobalDiscountSettings,
  today: string = argentinaDay(),
): ActiveGlobalDiscount | null {
  if (!s.enabled) return null;
  if (!(s.percent >= GLOBAL_DISCOUNT_MIN && s.percent <= GLOBAL_DISCOUNT_MAX)) return null;
  if (s.startsOn && s.startsOn > today) return null;
  if (s.endsOn && s.endsOn < today) return null;
  return { percent: s.percent, label: s.label.trim() || null, couponsAllowed: s.couponsAllowed };
}

// Centavos con BigInt: mismo redondeo que round(x, 2) de Postgres (mitad hacia arriba).
const toCents = (n: number): bigint => BigInt(Math.round(n * 100));
const fromCents = (c: bigint): number => Number(c) / 100;
const HUNDRED = BigInt(100);
const TWO = BigInt(2);

/** Precio cargado con el descuento general. Ej.: 38.000 con 20 % → 30.400. */
export function globalDiscountPrice(price: number, percent: number): number {
  const keep = BigInt(100 - Math.round(percent)); // % entero (la base solo acepta enteros)
  return fromCents((TWO * toCents(price) * keep + HUNDRED) / (TWO * HUNDRED));
}

export type DiscountSource = "product" | "global";

/**
 * Precio a cobrar en 1 pago: el menor entre el precio con la oferta del
 * producto (finalPrice) y el precio con el descuento general. Igual que
 * final_price de store_variants. Sin descuento general → no cambia nada.
 */
export function withGlobalDiscount(
  p: { price: number; finalPrice: number },
  percent: number,
): { finalPrice: number; source: DiscountSource | null } {
  const offer = p.finalPrice;
  if (percent > 0) {
    const general = globalDiscountPrice(p.price, percent);
    if (general < offer) return { finalPrice: general, source: "global" };
  }
  return { finalPrice: offer, source: offer < p.price ? "product" : null };
}

/**
 * "-20% OFF", o "-20% BLACK FRIDAY" con etiqueta. short = la versión corta
 * del recuadro en la tarjeta del celular: "-20%" (con o sin etiqueta).
 */
export function percentOffLabel(percent: number, label?: string | null, short = false): string {
  if (short) return `-${percent}%`;
  return label ? `-${percent}% ${label}` : `-${percent}% OFF`;
}

/**
 * Segundos hasta la próxima medianoche de Argentina en la que el descuento
 * EMPIEZA o TERMINA (el día después del "hasta"), o null si no va a cambiar
 * solo. Con esto la caché de la tienda vence justo a tiempo.
 */
export function secondsUntilGlobalDiscountChange(s: GlobalDiscountSettings, now: Date = new Date()): number | null {
  if (!s.enabled) return null;
  const boundaries: number[] = [];
  if (s.startsOn) boundaries.push(argentinaMidnight(s.startsOn));
  if (s.endsOn) boundaries.push(argentinaMidnight(s.endsOn) + 24 * 60 * 60 * 1000);
  const next = boundaries.filter((t) => t > now.getTime()).sort((a, b) => a - b)[0];
  return next === undefined ? null : Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}

/** 00:00 de ese día en Argentina, en milisegundos. */
function argentinaMidnight(day: string): number {
  return Date.parse(`${day}T00:00:00Z`) + AR_OFFSET_MS;
}

/**
 * Lee "20,BLACK FRIDAY" (DISCOUNT_PREVIEW, solo en desarrollo) → 20 % con
 * esa etiqueta. "20" = sin etiqueta. Inválido → null.
 */
export function parseDiscountPreview(text: string | undefined): ActiveGlobalDiscount | null {
  if (!text?.trim()) return null;
  const [pct, ...rest] = text.split(",");
  const percent = Number(pct.trim());
  if (!Number.isInteger(percent) || percent < GLOBAL_DISCOUNT_MIN || percent > GLOBAL_DISCOUNT_MAX) return null;
  const label = rest.join(",").trim().slice(0, GLOBAL_DISCOUNT_LABEL_MAX) || null;
  return { percent, label, couponsAllowed: false };
}
