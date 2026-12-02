import "server-only";
import { after } from "next/server";
import { revalidateTag } from "next/cache";
import { sendOrderEmails } from "@/lib/email/order-emails";
import { getPayment, MercadoPagoError, searchPaymentsByReference, type MpPayment } from "@/lib/mercadopago";
import { STORE_PRODUCTS_TAG } from "@/lib/store-cache";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Aplica a un pedido un pago de Mercado Pago, tal como lo tiene MP (nunca lo
 * que diga un aviso o una URL). Lo usan:
 *   - el webhook /api/mercadopago/webhook (cuando llega el aviso);
 *   - syncMercadoPagoPayment(), que le PREGUNTA a MP por los pagos del pedido
 *     (página del pedido al volver de pagar y "Verificar pago" del panel), por
 *     si el aviso no llegó o se demora.
 *
 * apply_order_payment (en la base) controla monto y moneda, descuenta stock
 * UNA sola vez y devuelve "approved" una sola vez por pedido: aunque el aviso
 * y la consulta lleguen juntos, no hay stock ni mails repetidos.
 *
 * Lanza si la base falla (el webhook responde 500 para que MP reintente).
 */
export async function applyMercadoPagoPayment(
  payment: MpPayment,
): Promise<{ orderId: string | null; result: string | null; stockChanged: boolean }> {
  const orderId = payment.external_reference;
  if (!orderId || !/^[0-9a-f-]{36}$/i.test(orderId)) {
    console.warn("[mp] pago sin pedido", payment.id);
    return { orderId: null, result: null, stockChanged: false };
  }

  const supabase = createAdminClient();
  const { data, error } = await supabase.rpc("apply_order_payment", {
    p_order_id: orderId,
    p_payment_id: payment.id,
    p_status: payment.status,
    p_status_detail: payment.status_detail ?? "",
    p_amount: payment.transaction_amount,
    p_currency: payment.currency_id,
    // Solo confirma pedidos de Mercado Pago: un pago aprobado para un pedido
    // de otro proveedor queda "Para revisar" (sin aprobar ni descontar stock).
    p_provider: "mercadopago",
  });
  if (error) {
    console.error("[mp] apply_order_payment", error.code, error.message);
    throw new Error("apply_order_payment falló");
  }

  const result = data?.[0];
  console.info("[mp]", { orderId, payment: payment.id, status: payment.status, result: result?.result });

  // Bajó el stock: la tienda tiene que mostrarlo ya (vence la caché en el acto).
  if (result?.stock_changed) revalidateTag(STORE_PRODUCTS_TAG, { expire: 0 });
  // Mails DESPUÉS de responder.
  if (result?.result === "approved") after(() => sendOrderEmails(orderId, "approved"));
  if (result?.result === "review") after(() => sendOrderEmails(orderId, "review"));

  return { orderId, result: result?.result ?? null, stockChanged: Boolean(result?.stock_changed) };
}

/**
 * De los pagos de un pedido, cuál aplicar: un aprobado si hay alguno (el
 * cliente pudo probar con otra tarjeta después de un rechazo); si no, el más
 * nuevo. La lista viene del más nuevo al más viejo.
 */
export function pickPayment(payments: MpPayment[]): MpPayment | null {
  return payments.find((p) => p.status === "approved") ?? payments[0] ?? null;
}

export type MpSyncResult =
  /** result: lo que devolvió apply_order_payment, o "ignored" si MP todavía no tiene un pago para el pedido. */
  | { ok: true; result: string }
  | { ok: false; transient: boolean; reason: "not_found" | "not_mp" | "mp_error" | "db_error" };

/**
 * Le pregunta a Mercado Pago por el pago de un pedido y lo aplica.
 * hintPaymentId: el payment_id con el que vuelve el cliente (?payment_id= de
 * la URL de regreso). Solo es una pista: se consulta a MP y se usa solo si
 * ese pago es de ESTE pedido; si no, se buscan los pagos del pedido.
 */
export async function syncMercadoPagoPayment(orderId: string, hintPaymentId?: string | null): Promise<MpSyncResult> {
  const supabase = createAdminClient();
  const { data: order, error } = await supabase
    .from("orders")
    .select("id, payment_provider")
    .eq("id", orderId)
    .maybeSingle();
  if (error) return { ok: false, transient: true, reason: "db_error" };
  if (!order) return { ok: false, transient: false, reason: "not_found" };
  if (order.payment_provider !== "mercadopago") return { ok: false, transient: false, reason: "not_mp" };

  let payment: MpPayment | null = null;
  try {
    if (hintPaymentId && /^\d{1,20}$/.test(hintPaymentId)) {
      const hinted = await getPayment(hintPaymentId);
      if (hinted?.external_reference === orderId) payment = hinted;
    }
    payment ??= pickPayment(await searchPaymentsByReference(orderId));
  } catch (e) {
    console.error("[mp-sync] consultar a Mercado Pago", e instanceof Error ? e.message : "?");
    return { ok: false, transient: !(e instanceof MercadoPagoError) || e.transient, reason: "mp_error" };
  }
  if (!payment) return { ok: true, result: "ignored" };

  try {
    const applied = await applyMercadoPagoPayment(payment);
    return { ok: true, result: applied.result ?? "ignored" };
  } catch {
    return { ok: false, transient: true, reason: "db_error" };
  }
}
