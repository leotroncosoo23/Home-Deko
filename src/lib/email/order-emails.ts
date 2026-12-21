import "server-only";
import { trackingFor } from "@/lib/carriers";
import { formatArgentinaDateTime } from "@/lib/dates";
import { formatPrice, titleCase } from "@/lib/format";
import { installmentValue } from "@/lib/pricing";
import { customerOrderUrl } from "@/lib/order-token";
import { siteUrl } from "@/lib/site-url";
import { getStoreSettings, ownersEmail, whatsappLink, type StoreSettings } from "@/lib/store-settings";
import { publicImageUrl } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/admin";
import { reserveText } from "@/lib/transfer";
import { sendEmail, type EmailMessage } from "./send";
import {
  newOrderOwnersEmail,
  paymentConfirmedEmail,
  readyForPickupEmail,
  reviewOwnersEmail,
  shippedEmail,
  transferCancelledEmail,
  transferOwnersEmail,
  transferPendingEmail,
  transferReceivedEmail,
  transferRejectedEmail,
  type EmailLinks,
  type EmailOrder,
  type RenderedEmail,
} from "./templates";

/**
 * Mails de un pedido según lo que pasó:
 *   "approved" → al cliente "Pago confirmado" + a los dueños "Pedido nuevo"
 *   "review"   → a los dueños "Pedido para revisar"
 *   "shipped"  → al cliente "Enviado" (con el seguimiento)
 *   "ready"    → al cliente "Listo para retirar"
 * Transferencia:
 *   "transfer_created"   → al cliente los datos de la cuenta
 *   "transfer_receipt"   → a los dueños "PRIORIDAD: confirmá…" + al cliente "Recibimos tu comprobante"
 *   "transfer_rejected"  → al cliente "Necesitamos otro comprobante"
 *   "transfer_cancelled" → al cliente "Cancelamos tu pedido"
 *   (al confirmarla va "approved", como cualquier pago)
 *
 * Se llama con after() (después de responder), así un mail lento nunca
 * demora el webhook ni un botón del panel. NUNCA tira error: cualquier
 * problema queda en la consola y en la línea de tiempo del pedido.
 *
 * Lee con la clave secreta: corre sin la sesión del usuario (webhook).
 */
export type OrderEmailEvent =
  | "approved"
  | "review"
  | "shipped"
  | "ready"
  | "transfer_created"
  | "transfer_receipt"
  | "transfer_rejected"
  | "transfer_cancelled";

export async function sendOrderEmails(orderId: string, event: OrderEmailEvent): Promise<void> {
  try {
    const supabase = createAdminClient();
    const [{ data: row }, { data: items }, { data: transfer }, settings] = await Promise.all([
      supabase
        .from("orders")
        .select(
          "id, order_number, customer_name, customer_email, customer_phone, delivery_method, ship_address, ship_apartment, ship_city, ship_province, ship_postal_code, ship_notes, pickup_address, pickup_hours, subtotal, shipping_cost, discount_total, coupon_code, total, payment_plan, installments, stock_issue, review_reason, carrier, carrier_name, tracking_code, tracking_url",
        )
        .eq("id", orderId)
        .maybeSingle(),
      supabase
        .from("order_items")
        .select("product_name, variant_label, quantity, line_total, image_path")
        .eq("order_id", orderId)
        .order("product_name"),
      supabase
        .from("order_transfers")
        .select(
          "holder, holder_tax_id, bank, alias, cbu, discount_percent, discount_amount, reserve_minutes, payer_name, paid_at, receipt_at, operation_number, reject_reason",
        )
        .eq("order_id", orderId)
        .maybeSingle(),
      getStoreSettings(),
    ]);
    if (!row) {
      console.warn("[email] pedido inexistente", orderId);
      return;
    }

    const order: EmailOrder = {
      id: row.id,
      number: row.order_number,
      // Mayúscula inicial solo para mostrar (lo guardado no cambia)
      customerName: titleCase(row.customer_name),
      customerEmail: row.customer_email,
      customerPhone: row.customer_phone,
      pickup: row.delivery_method === "pickup",
      shipTo:
        row.delivery_method === "shipping"
          ? `${row.ship_address}, ${titleCase(row.ship_city)}, ${titleCase(row.ship_province)} (CP ${row.ship_postal_code})`
          : null,
      shipApartment: row.ship_apartment,
      shipNotes: row.ship_notes,
      pickupAddress: row.pickup_address,
      pickupHours: row.pickup_hours,
      items: (items ?? []).map((i) => ({
        name: i.product_name,
        variant: i.variant_label,
        quantity: i.quantity,
        lineTotal: Number(i.line_total),
        // La foto guardada al comprar (si después la cambian, el mail no cambia).
        imageUrl: i.image_path ? publicImageUrl(i.image_path) : null,
      })),
      subtotal: Number(row.subtotal),
      shippingCost: Number(row.shipping_cost),
      discount: Number(row.discount_total),
      couponCode: row.coupon_code,
      total: Number(row.total),
      paymentPlan:
        row.payment_plan === "installments" && row.installments
          ? // Sin "sin interés": con recargo, el total en cuotas es más alto que en 1 pago
            // (y el mail no sabe el recargo del momento de la compra).
            `${row.installments} cuotas de ${formatPrice(installmentValue(Number(row.total), row.installments))}`
          : transfer
            ? "Transferencia"
            : "1 pago",
      transfer: transfer && {
        holder: transfer.holder,
        taxId: transfer.holder_tax_id,
        bank: transfer.bank,
        alias: transfer.alias,
        cbu: transfer.cbu,
        percent: transfer.discount_percent,
        amount: Number(transfer.discount_amount),
        reserve: reserveText(transfer.reserve_minutes),
        payerName: transfer.payer_name,
        paidAt: transfer.paid_at && formatArgentinaDateTime(transfer.paid_at),
        receiptAt: transfer.receipt_at && formatArgentinaDateTime(transfer.receipt_at),
        operation: transfer.operation_number,
        rejectReason: transfer.reject_reason,
      },
      stockIssue: row.stock_issue,
      reviewReason: row.review_reason,
      tracking: trackingFor(row),
      dispatchTime: settings.dispatchTime.trim() || null,
    };

    const base = siteUrl();
    const links: EmailLinks = {
      ...emailBrandLinks(settings),
      orderUrl: customerOrderUrl(order.id),
      panelUrl: base ? `${base}/admin/pedidos/${order.id}` : null,
      whatsappUrl: whatsappLink(settings, `Hola Home Deko, te escribo por mi pedido #${order.number}.`),
    };
    const owners = ownersEmail(settings);
    const replyTo = owners;

    const toCustomer = (label: string, mail: RenderedEmail, key: string) =>
      deliver(orderId, `Mail al cliente: ${label}`, {
        to: order.customerEmail,
        ...mail,
        replyTo,
        idempotencyKey: `pedido-${orderId}-${key}`,
      });

    const toOwners = async (label: string, mail: RenderedEmail, key: string, priority = false) => {
      if (!owners) {
        console.warn(`[email] sin email del negocio en Configuración: no se avisó el pedido #${order.number}.`);
        await logEvent(orderId, false, `Aviso a los dueños no enviado (${label}): falta el email del negocio en Configuración.`);
        return;
      }
      await deliver(orderId, `Aviso a los dueños: ${label}`, {
        to: owners,
        ...mail,
        priority,
        idempotencyKey: `pedido-${orderId}-${key}`,
      });
    };

    // Los avisos de transferencia solo tienen sentido si el pedido es por transferencia.
    if (event.startsWith("transfer_") && !order.transfer) return;
    // Un segundo comprobante manda mails nuevos; un reintento del mismo, no.
    const receiptKey = transfer?.receipt_at ? Date.parse(transfer.receipt_at) : "";

    switch (event) {
      case "transfer_created":
        await toCustomer("Datos para transferir", transferPendingEmail(order, links), "transferencia");
        break;
      case "transfer_receipt":
        await Promise.all([
          toOwners("PRIORIDAD, confirmar transferencia", transferOwnersEmail(order, links), `comprobante-duenos-${receiptKey}`, true),
          toCustomer("Recibimos tu comprobante", transferReceivedEmail(order, links), `comprobante-${receiptKey}`),
        ]);
        break;
      case "transfer_rejected":
        await toCustomer("Necesitamos otro comprobante", transferRejectedEmail(order, links), `otro-comprobante-${receiptKey}`);
        break;
      case "transfer_cancelled":
        await toCustomer("Pedido cancelado", transferCancelledEmail(order, links), "transferencia-cancelada");
        break;
      case "approved":
        await Promise.all([
          toCustomer("Pago confirmado", paymentConfirmedEmail(order, links), "pago"),
          toOwners("Pedido nuevo", newOrderOwnersEmail(order, links), "nuevo"),
        ]);
        break;
      case "review":
        await toOwners("Pedido para revisar", reviewOwnersEmail(order, links), "revisar");
        break;
      case "shipped":
        // La clave incluye el código: si lo corrigen, el mail nuevo sí sale.
        await toCustomer("Enviado", shippedEmail(order, links), `enviado-${order.tracking?.code ?? ""}`);
        break;
      case "ready":
        await toCustomer("Listo para retirar", readyForPickupEmail(order, links), "listo");
        break;
    }
  } catch (e) {
    console.error("[email] error armando los mails del pedido", orderId, e instanceof Error ? e.message : e);
  }
}

async function deliver(orderId: string, label: string, message: EmailMessage): Promise<void> {
  const result = await sendEmail(message);
  if (result.ok) {
    await logEvent(orderId, true, `${label} (${message.to})`);
  } else {
    await logEvent(
      orderId,
      false,
      result.skipped ? `${label}: no se envió porque falta configurar el servicio de mails.` : `${label}: no se pudo enviar.`,
    );
  }
}

/**
 * Lo de la marca que va en todos los mails: logo BLANCO (sobre el encabezado
 * rojo), la web, Instagram y la dirección del local para el pie.
 * (También lo usan los mails de arrepentimiento.)
 */
export function emailBrandLinks(
  settings: StoreSettings,
): Pick<EmailLinks, "logoUrl" | "siteUrl" | "instagramUrl" | "storeAddress"> {
  const base = siteUrl();
  return {
    logoUrl: base ? `${base}/brand/logo-horizontal-sin-frase-blanco.png` : null,
    siteUrl: base,
    instagramUrl: settings.instagram ? `https://www.instagram.com/${settings.instagram}/` : null,
    storeAddress: settings.storeAddress.trim() || null,
  };
}

/** Anota el mail en la línea de tiempo del pedido (si falla, solo consola). */
async function logEvent(orderId: string, ok: boolean, note: string): Promise<void> {
  const { error } = await createAdminClient()
    .from("order_events")
    .insert({ order_id: orderId, kind: ok ? "email_sent" : "email_failed", note: note.slice(0, 500) });
  if (error) console.error("[email] no se pudo anotar en la línea de tiempo", error.message);
}
