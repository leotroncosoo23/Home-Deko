import "server-only";
import { hashOrderToken, isOrderTokenShape } from "@/lib/order-token";
import { createAdminClient } from "@/lib/supabase/admin";
import { LATE_RECEIPT_DAYS, reserveText, type TransferStatus } from "@/lib/transfer";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * El pedido de un invitado, SOLO si el link secreto (token) coincide.
 *
 * Se lee con la clave secreta (el invitado no tiene sesión para pasar el
 * RLS), por eso el filtro por el hash del token es obligatorio: sin él,
 * cualquiera vería cualquier pedido cambiando el id. Si no coincide,
 * devuelve null (la página muestra "no encontrado", igual que si no existiera).
 */
export async function getGuestOrder(id: string, token: unknown) {
  if (!UUID.test(id) || !isOrderTokenShape(token)) return null;

  const supabase = createAdminClient();
  const { data: order, error } = await supabase
    .from("orders")
    .select(
      "id, order_number, payment_status, fulfillment_status, delivery_method, customer_name, customer_email, ship_address, ship_apartment, ship_city, ship_province, ship_postal_code, ship_notes, pickup_address, pickup_hours, subtotal, shipping_cost, discount_total, coupon_code, total, mp_status, mp_expires_at, payment_provider, provider_status, payment_expires_at, payment_redirect_url, stock_issue, needs_review, created_at, carrier, carrier_name, tracking_code, tracking_url, cancelled_at",
    )
    .eq("id", id)
    .eq("access_token_hash", hashOrderToken(token))
    .maybeSingle();
  if (error) throw new Error("No se pudo leer el pedido.");
  if (!order) return null;

  const { data: items, error: itemsError } = await supabase
    .from("order_items")
    .select("id, product_name, variant_label, image_path, unit_price, unit_price_before, quantity, line_total")
    .eq("order_id", id)
    .order("product_name");
  if (itemsError) throw new Error("No se pudo leer el pedido.");

  // Pago por transferencia: la cuenta (la copia de este pedido) y cómo viene.
  const { data: t, error: transferError } =
    order.payment_provider === "transferencia"
      ? await supabase
          .from("order_transfers")
          .select("status, discount_percent, discount_amount, reserve_minutes, holder, holder_tax_id, bank, alias, cbu, reject_reason")
          .eq("order_id", id)
          .maybeSingle()
      : { data: null, error: null };
  if (transferError) throw new Error("No se pudo leer el pedido.");
  const transfer = t && {
    status: t.status as TransferStatus,
    percent: t.discount_percent,
    amount: Number(t.discount_amount),
    reserve: reserveText(t.reserve_minutes),
    holder: t.holder,
    taxId: t.holder_tax_id,
    bank: t.bank,
    alias: t.alias,
    cbu: t.cbu,
    rejectReason: t.reject_reason,
    /** Pasó el tiempo de la reserva (esté o no liberada todavía). */
    late:
      t.status === "expired" ||
      ((t.status === "waiting" || t.status === "rejected") &&
        !!order.payment_expires_at &&
        Date.parse(order.payment_expires_at) <= Date.now()),
    /** ¿Todavía se acepta un comprobante? */
    canSend:
      (t.status === "waiting" || t.status === "rejected" || t.status === "expired") &&
      Date.now() - Date.parse(order.created_at) < LATE_RECEIPT_DAYS * 86_400_000,
  };

  // La página segura de Getnet o Naranja X NO se manda entera al navegador:
  // solo como link de "Probar con otra tarjeta", y solo si el pago se rechazó
  // y el link todavía no venció. A CONFIRMAR que Getnet y Nave dejen reabrir
  // el mismo pago después de un rechazo (si no, el plan B es crear uno nuevo).
  const { payment_redirect_url: redirectUrl, ...rest } = order;
  const canRetrySameIntent =
    (rest.payment_provider === "getnet" || rest.payment_provider === "nave") &&
    rest.payment_status === "rejected" &&
    !!redirectUrl &&
    !!rest.payment_expires_at &&
    new Date(rest.payment_expires_at).getTime() > Date.now();

  return { ...rest, retryPaymentUrl: canRetrySameIntent ? redirectUrl : null, transfer, items: items ?? [] };
}

export type GuestOrder = NonNullable<Awaited<ReturnType<typeof getGuestOrder>>>;
