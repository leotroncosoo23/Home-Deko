"use client";

import { useSyncExternalStore } from "react";
import { ACTIVE_COUPON_STORAGE_KEY, parseActiveCouponCode } from "@/lib/theme-coupon";

/**
 * El cupón ACTIVADO desde el cartel de la fecha especial, guardado en el
 * navegador (localStorage "hd_cupon": solo el código). Lo leen el cartel, el
 * carrito y el checkout con useActiveCoupon(); como el carrito, se entera de
 * los cambios en otras pestañas (evento "storage").
 *
 * Es solo una comodidad: el descuento lo calcula siempre el servidor y al
 * pagar se vuelve a validar todo (create_order).
 */

const listeners = new Set<() => void>();
let current: string | null | undefined;

function load(): string | null {
  try {
    return parseActiveCouponCode(window.localStorage.getItem(ACTIVE_COUPON_STORAGE_KEY));
  } catch {
    return null;
  }
}

function emit() {
  listeners.forEach((l) => l());
}

function onStorage(e: StorageEvent) {
  if (e.key !== ACTIVE_COUPON_STORAGE_KEY && e.key !== null) return;
  current = load();
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

export function getActiveCoupon(): string | null {
  if (current === undefined) current = load();
  return current;
}

/** Activa (código) o desactiva (null) el cupón. */
export function setActiveCoupon(code: string | null): void {
  current = code ? parseActiveCouponCode(code) : null;
  try {
    if (current) window.localStorage.setItem(ACTIVE_COUPON_STORAGE_KEY, current);
    else window.localStorage.removeItem(ACTIVE_COUPON_STORAGE_KEY);
  } catch {
    // Sin almacenamiento: queda activado mientras dure la visita.
  }
  emit();
}

/** El código activado, o null (en el servidor y en el primer dibujo, null). */
export function useActiveCoupon(): string | null {
  return useSyncExternalStore(subscribe, getActiveCoupon, () => null);
}
