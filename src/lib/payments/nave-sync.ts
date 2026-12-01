import "server-only";
import { after } from "next/server";
import { revalidateTag } from "next/cache";
import { sendOrderEmails } from "@/lib/email/order-emails";
import { STORE_PRODUCTS_TAG } from "@/lib/store-cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { NaveError, resolvePayment } from "./nave";

export type NaveSyncResult =
  /** result: lo que devolvió apply_order_payment ('approved', 'updated', 'review'…) o 'ignored'. */
  | { ok: true; result: string; rawStatus: string | null; orderNumber: number }
  /** transient = vale la pena reintentar (Nave caído, error de la base). */
  | { ok: false; transient: boolean; reason: "not_found" | "not_nave" | "nave_error" | "db_error" };

/**
 * Trae de Nave el estado REAL del pago de un pedido y lo aplica (lo usan el
 * webhook /api/nave/webhook y "Verificar pago" del panel).
 *
 *   1. El pedido tiene que ser de Naranja X y tener su solicitud de pago
 *      (payment_intent_id = id de la payment request).
 *   2. resolvePayment() consulta la API de Nave (nunca se usa lo que trae el
 *      aviso, que no viene firmado; el payment_id del aviso solo sirve de
 *      pista si es de esa solicitud).
 *   3. Si Nave devuelve otro external_payment_id → p_mismatch (un "aprobado"
 *      queda para revisar, no se aprueba).
 *   4. apply_order_payment (en la base): monto exacto y ARS, stock UNA sola
 *      vez, idempotente. Un aviso repetido no descuenta ni manda mails de nuevo.
 *   5. Caché del catálogo si cambió el stock, y mails después de responder.
 *
 * Logs: nunca datos del cliente; solo n.º de pedido y estados.
 */
export async function syncNavePayment(orderId: string, hintPaymentId?: string | null): Promise<NaveSyncResult> {
  const supabase = createAdminClient();
  const { data: order, error: findError } = await supabase
    .from("orders")
    .select("id, order_number, payment_provider, payment_intent_id")
    .eq("id", orderId)
    .maybeSingle();
  if (findError) {
    console.error("[nave-sync] buscar pedido", findError.code);
    return { ok: false, transient: true, reason: "db_error" };
  }
  if (!order) return { ok: false, transient: false, reason: "not_found" };
  if (order.payment_provider !== "nave" || !order.payment_intent_id) {
    return { ok: false, transient: false, reason: "not_nave" };
  }

  let state: Awaited<ReturnType<typeof resolvePayment>>;
  try {
    state = await resolvePayment(order.payment_intent_id, hintPaymentId);
  } catch (e) {
    console.error("[nave-sync] consultar el pago", { order: order.order_number, error: e instanceof Error ? e.message : "?" });
    return { ok: false, transient: e instanceof NaveError ? e.transient : true, reason: "nave_error" };
  }

  if (!state.status) {
    console.info("[nave-sync] estado sin cambios", { order: order.order_number, status: state.rawStatus });
    return { ok: true, result: "ignored", rawStatus: state.rawStatus, orderNumber: order.order_number };
  }

  const mismatch = state.externalId !== null && state.externalId !== order.id;
  if (mismatch) console.warn("[nave-sync] la referencia no coincide", { order: order.order_number });

  const { data, error } = await supabase.rpc("apply_order_payment", {
    p_order_id: order.id,
    p_payment_id: state.paymentId,
    p_status: state.status,
    p_status_detail: state.rawStatus.slice(0, 300),
    // Sin monto, apply_order_payment no aprueba: queda "Para revisar".
    p_amount: state.amount as number,
    p_currency: state.currency ?? "",
    p_provider: "nave",
    p_mismatch: mismatch,
  });
  if (error) {
    console.error("[nave-sync] apply_order_payment", error.code, error.message);
    return { ok: false, transient: true, reason: "db_error" };
  }

  const result = data?.[0];
  console.info("[nave-sync]", { order: order.order_number, status: state.rawStatus, result: result?.result });

  if (result?.stock_changed) revalidateTag(STORE_PRODUCTS_TAG, { expire: 0 });
  // apply_order_payment devuelve "approved" una sola vez por pedido: no hay mails repetidos.
  if (result?.result === "approved") after(() => sendOrderEmails(order.id, "approved"));
  if (result?.result === "review") after(() => sendOrderEmails(order.id, "review"));

  return { ok: true, result: result?.result ?? "ignored", rawStatus: state.rawStatus, orderNumber: order.order_number };
}
