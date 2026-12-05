/**
 * ENVÍO GRATIS DESDE UN MONTO (Configuración → Envío).
 *
 * La regla que COBRA está en la base: shipping_cost_for() en
 * supabase/migrations/20261214000001_envio_gratis.sql (la usan create_order y
 * coupon_quote). Esta es la misma regla para MOSTRAR (carrito, checkout,
 * textos): si cambia una, cambiar la otra.
 *
 *   - Retiro en el local → $ 0.
 *   - Envío con el interruptor prendido y los productos (a precio de 1 pago,
 *     con ofertas, ANTES del cupón) >= al monto → $ 0.
 *   - Si no → el costo de Configuración.
 *
 * Funciones puras: src/lib/shipping.test.ts.
 */

export type ShippingSettings = {
  /** Costo del envío a domicilio. */
  cost: number;
  /** Envío gratis desde un monto: prendido, o null si está apagado. */
  freeFrom: number | null;
};

/** Costo del envío para ese subtotal de productos (contado, antes del cupón). */
export function shippingCostFor(delivery: "shipping" | "pickup", itemsSubtotal: number, s: ShippingSettings): number {
  if (delivery !== "shipping") return 0;
  if (s.freeFrom !== null && itemsSubtotal >= s.freeFrom) return 0;
  return s.cost;
}

/**
 * Para el aviso del carrito: cuánto falta para el envío gratis y qué parte del
 * camino ya se hizo (0 a 1). null si no hay envío gratis o si el envío ya es $ 0.
 */
export function freeShippingProgress(
  itemsSubtotal: number,
  s: ShippingSettings,
): { reached: boolean; missing: number; ratio: number } | null {
  if (s.freeFrom === null || s.cost <= 0) return null;
  const missing = Math.max(0, Math.round((s.freeFrom - itemsSubtotal) * 100) / 100);
  return {
    reached: missing === 0,
    missing,
    ratio: Math.min(1, Math.max(0, itemsSubtotal / s.freeFrom)),
  };
}
