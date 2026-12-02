"use server";

import { hashOrderToken, isOrderTokenShape } from "@/lib/order-token";
import { syncMercadoPagoPayment } from "@/lib/payments/mp-sync";
import { syncNavePayment } from "@/lib/payments/nave-sync";
import { createAdminClient } from "@/lib/supabase/admin";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Se consulta al proveedor solo los primeros 3 días (después ya no tiene sentido). */
const SYNC_WINDOW_MS = 72 * 60 * 60 * 1000;

/**
 * "Estamos confirmando tu pago": mientras el pedido espera el pago, la página
 * del pedido le PREGUNTA al proveedor (con nuestras credenciales) si ya está
 * pagado, en vez de esperar solo el aviso (webhook). Así se confirma enseguida
 * aunque el aviso se demore o no llegue.
 *
 *   - Solo con el link secreto del pedido (id + token, como getGuestOrder).
 *   - Nunca usa lo que diga la URL: el payment_id de la URL de regreso es solo
 *     una pista para Mercado Pago, que se consulta y se controla.
 *   - Mercado Pago y Naranja X (tienen consulta de estado). Getnet no: espera
 *     el aviso.
 *
 * Devuelve changed = true si el pedido cambió (la página se refresca).
 */
export async function syncOrderPayment(orderId: unknown, token: unknown, paymentId?: unknown): Promise<{ changed: boolean }> {
  if (typeof orderId !== "string" || !UUID.test(orderId) || !isOrderTokenShape(token)) return { changed: false };

  const supabase = createAdminClient();
  const { data: order } = await supabase
    .from("orders")
    .select("id, payment_provider, payment_status, fulfillment_status, created_at")
    .eq("id", orderId)
    .eq("access_token_hash", hashOrderToken(token))
    .maybeSingle();
  if (!order) return { changed: false };

  const waiting =
    (order.payment_status === "pending" || order.payment_status === "rejected") &&
    order.fulfillment_status === "awaiting_payment" &&
    Date.now() - new Date(order.created_at).getTime() < SYNC_WINDOW_MS;
  if (!waiting) return { changed: false };

  const hint = typeof paymentId === "string" ? paymentId : null;
  const result =
    order.payment_provider === "mercadopago"
      ? await syncMercadoPagoPayment(order.id, hint)
      : order.payment_provider === "nave"
        ? await syncNavePayment(order.id)
        : null;

  return { changed: Boolean(result?.ok && result.result !== "ignored" && result.result !== "already_processed") };
}
