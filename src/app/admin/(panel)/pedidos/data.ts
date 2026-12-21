import "server-only";
import { cache } from "react";
import { trackingFor, type Tracking } from "@/lib/carriers";
import { getCurrentUser, requireAdmin } from "@/lib/auth";
import { titleCase } from "@/lib/format";
import { paymentCopy } from "@/lib/payments/config";
import { parseProvider } from "@/lib/payments/routing";
import { paymentPlanLabel } from "@/lib/pricing";
import { createAdminClient } from "@/lib/supabase/admin";

/** "Mercado Pago" / "Getnet" / "Naranja X" (lo guardado en orders.payment_provider). */
function providerLabel(provider: string): string {
  return paymentCopy(parseProvider(provider)).name;
}
import { createClient } from "@/lib/supabase/server";
import { RECEIPTS_BUCKET, type TransferStatus } from "@/lib/transfer";
import { cleanSearch, PAGE_SIZE, searchNumber, type ListParams } from "./list-params";
import type { DeliveryMethod, FulfillmentStatus, OrderEventKind, PaymentStatus } from "./status";

/**
 * Lecturas de Pedidos (con la sesión del admin: el RLS deja ver todos los
 * pedidos solo a los admins).
 */

/**
 * "Requiere atención" (contador del menú) = cobrados que todavía no se
 * empezaron a preparar (incluye los "pagados sin stock") + los "para revisar"
 * + las transferencias con comprobante, para confirmar.
 */
const ATTENTION_FILTER =
  "and(payment_status.eq.approved,fulfillment_status.eq.paid),needs_review.eq.true," +
  "and(payment_provider.eq.transferencia,payment_status.eq.pending,provider_status.eq.pending,fulfillment_status.eq.awaiting_payment)";

/**
 * Transferencias sin confirmar. provider_status: "pending" = llegó el
 * comprobante (hay que mirarlo) · null = el cliente todavía no transfirió.
 */
const TRANSFER_OPEN = {
  payment_provider: "transferencia",
  payment_status: "pending",
  fulfillment_status: "awaiting_payment",
} as const;

async function countTransfers(kind: "receipt" | "waiting"): Promise<number> {
  const supabase = await createClient();
  const query = supabase.from("orders").select("id", { count: "exact", head: true }).match(TRANSFER_OPEN);
  const { count, error } = await (kind === "receipt"
    ? query.eq("provider_status", "pending")
    : query.is("provider_status", null));
  if (error) throw new Error("No se pudieron contar las transferencias.");
  return count ?? 0;
}

/** Comprobantes esperando que los dueños confirmen (aviso rojo del Inicio). */
export async function getTransfersToConfirm(): Promise<number> {
  await requireAdmin();
  return countTransfers("receipt");
}

export type OrderRow = {
  id: string;
  number: number;
  createdAt: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  delivery: DeliveryMethod;
  place: string | null;
  total: number;
  /** "1 pago" o "6 cuotas". */
  paymentPlan: string;
  /** Quién cobra: "Mercado Pago", "Getnet" o "Naranja X". */
  provider: string;
  units: number;
  paymentStatus: PaymentStatus;
  fulfillmentStatus: FulfillmentStatus;
  stockIssue: boolean;
  needsReview: boolean;
  reviewReason: string | null;
  tracking: Tracking | null;
};

export type OrdersPage = { items: OrderRow[]; total: number; page: number; pageCount: number };

const LIST_COLUMNS =
  "id, order_number, created_at, customer_name, customer_email, customer_phone, delivery_method, ship_city, ship_province, total, payment_provider, payment_plan, installments, payment_status, fulfillment_status, stock_issue, needs_review, review_reason, carrier, carrier_name, tracking_code, tracking_url, order_items(quantity)";

export async function getOrders(params: ListParams): Promise<OrdersPage> {
  await requireAdmin();
  const supabase = await createClient();
  let query = supabase.from("orders").select(LIST_COLUMNS, { count: "exact" });
  // Condiciones "o" de la pestaña y de la búsqueda: se juntan en UN solo
  // filtro al final (dos filtros "or" sueltos no se combinan de forma segura).
  let tabOr: string | null = null;

  switch (params.estado) {
    case "transferencias":
      query = query.match(TRANSFER_OPEN).eq("provider_status", "pending");
      break;
    case "esperando":
      query = query.match(TRANSFER_OPEN).is("provider_status", null);
      break;
    case "preparar":
      query = query.eq("payment_status", "approved").eq("fulfillment_status", "paid");
      break;
    case "preparando":
      query = query.eq("payment_status", "approved").eq("fulfillment_status", "preparing");
      break;
    case "enviados":
      query = query.eq("payment_status", "approved").eq("fulfillment_status", "shipped");
      break;
    case "retirar":
      query = query.eq("payment_status", "approved").eq("fulfillment_status", "ready_for_pickup");
      break;
    case "listos":
      query = query.in("fulfillment_status", ["delivered", "picked_up"]);
      break;
    case "atencion":
      tabOr = "and(stock_issue.eq.true,fulfillment_status.neq.cancelled),needs_review.eq.true";
      break;
    case "getnet": {
      // Igual que el aviso del inicio (admin_home_attention): pago de Getnet o
      // Naranja X iniciado hace más de 2 h y menos de 72 h, sin ningún aviso recibido.
      const now = Date.now();
      query = query
        .in("payment_provider", ["getnet", "nave"])
        .not("payment_intent_id", "is", null)
        .is("payment_notified_at", null)
        .eq("payment_status", "pending")
        .eq("fulfillment_status", "awaiting_payment")
        .lt("created_at", new Date(now - 2 * 60 * 60 * 1000).toISOString())
        .gt("created_at", new Date(now - 72 * 60 * 60 * 1000).toISOString());
      break;
    }
    case "todos":
      // Sin "sin pagar": los cobrados, los cancelados y los para revisar (los
      // intentos que quedaron sin pagar son la mayoría y no requieren nada).
      if (!params.sinPagar) tabOr = "payment_status.eq.approved,needs_review.eq.true,fulfillment_status.eq.cancelled";
      break;
  }

  if (params.entrega === "envio") query = query.eq("delivery_method", "shipping");
  if (params.entrega === "retiro") query = query.eq("delivery_method", "pickup");

  const number = searchNumber(params.q);
  const text = cleanSearch(params.q);
  // Comillas: el texto puede tener espacios ("juan perez")
  const searchOr = number === null && text ? `customer_name.ilike."%${text}%",customer_email.ilike."%${text}%"` : null;
  if (number !== null) query = query.eq("order_number", number);

  const orFilter = tabOr && searchOr ? `and(or(${tabOr}),or(${searchOr}))` : (tabOr ?? searchOr);
  if (orFilter) query = query.or(orFilter);

  // Lo que falta despachar, del más viejo al más nuevo (primero el que
  // espera hace más tiempo). Lo demás, del más nuevo al más viejo.
  const oldestFirst = ["transferencias", "preparar", "preparando", "retirar"].includes(params.estado);
  const from = (params.pagina - 1) * PAGE_SIZE;
  const { data, count, error } = await query
    .order("created_at", { ascending: oldestFirst })
    .range(from, from + PAGE_SIZE - 1);
  if (error) throw new Error("No se pudieron leer los pedidos.");

  const total = count ?? data.length;
  return {
    total,
    page: params.pagina,
    pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    items: data.map((o) => ({
      id: o.id,
      number: o.order_number,
      createdAt: o.created_at,
      // Mayúscula inicial solo para mostrar (lo guardado no cambia)
      customerName: titleCase(o.customer_name),
      customerEmail: o.customer_email,
      customerPhone: o.customer_phone,
      delivery: o.delivery_method,
      place: o.ship_city ? `${titleCase(o.ship_city)}, ${titleCase(o.ship_province)}` : null,
      total: Number(o.total),
      paymentPlan: paymentPlanLabel(o.payment_plan, o.installments),
      provider: providerLabel(o.payment_provider),
      units: o.order_items.reduce((sum, i) => sum + i.quantity, 0),
      paymentStatus: o.payment_status,
      fulfillmentStatus: o.fulfillment_status,
      stockIssue: o.stock_issue,
      needsReview: o.needs_review,
      reviewReason: o.review_reason,
      tracking: trackingFor(o),
    })),
  };
}

export type OrderCounts = {
  /** Transferencias con comprobante, para confirmar. */
  transferencias: number;
  /** Transferencias sin comprobante todavía. */
  esperando: number;
  preparar: number;
  preparando: number;
  enviados: number;
  retirar: number;
  listos: number;
  todos: number;
  stockIssue: number;
  needsReview: number;
};

export async function getOrderCounts(): Promise<OrderCounts> {
  await requireAdmin();
  const supabase = await createClient();
  const [{ data, error }, transferencias, esperando] = await Promise.all([
    supabase.rpc("admin_order_counts").single(),
    countTransfers("receipt"),
    countTransfers("waiting"),
  ]);
  if (error || !data) throw new Error("No se pudieron contar los pedidos.");
  return {
    transferencias,
    esperando,
    preparar: Number(data.to_prepare),
    preparando: Number(data.preparing),
    enviados: Number(data.shipped),
    retirar: Number(data.to_pickup),
    listos: Number(data.done),
    todos: Number(data.all_orders),
    stockIssue: Number(data.stock_issue),
    needsReview: Number(data.needs_review),
  };
}

/** Contador del menú (0 si no es admin, como los demás contadores). */
export const getOrdersAttentionCount = cache(async (): Promise<number> => {
  const user = await getCurrentUser();
  if (!user?.isAdmin) return 0;
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("orders")
    .select("id", { count: "exact", head: true })
    .or(ATTENTION_FILTER);
  return error ? 0 : (count ?? 0);
});

// ---------------------------------------------------------------------------
// Detalle
// ---------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type OrderEvent = {
  id: string;
  kind: OrderEventKind;
  from: FulfillmentStatus | null;
  to: FulfillmentStatus | null;
  note: string | null;
  actor: string | null;
  createdAt: string;
};

export async function getOrderDetail(id: string) {
  await requireAdmin();
  if (!UUID.test(id)) return null;
  const supabase = await createClient();
  const [{ data: order, error }, { data: items }, { data: events }] = await Promise.all([
    supabase
      .from("orders")
      .select(
        "id, order_number, created_at, payment_status, fulfillment_status, delivery_method, customer_name, customer_email, customer_phone, ship_address, ship_apartment, ship_city, ship_province, ship_postal_code, ship_notes, pickup_address, pickup_hours, subtotal, shipping_cost, discount_total, coupon_code, total, payment_plan, installments, mp_payment_id, mp_status, mp_status_detail, payment_provider, payment_intent_id, payment_id, provider_status, payment_status_detail, payment_notified_at, payment_expires_at, paid_at, stock_applied_at, stock_issue, needs_review, review_reason, carrier, carrier_name, tracking_code, tracking_url, shipped_at, cancelled_at, cancel_reason, stock_returned_at",
      )
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("order_items")
      .select("id, product_id, product_name, variant_label, image_path, unit_price, unit_price_before, quantity, line_total")
      .eq("order_id", id)
      .order("product_name"),
    supabase
      .from("order_events")
      .select("id, kind, from_status, to_status, note, actor_name, created_at")
      .eq("order_id", id)
      .order("created_at", { ascending: false }),
  ]);
  if (error) throw new Error("No se pudo leer el pedido.");
  if (!order) return null;

  // DNI y dirección de facturación: datos personales SIN grant para
  // authenticated. Se leen con la clave secreta, recién después de
  // requireAdmin() (arriba) y solo para este pedido.
  const { data: billing } = await createAdminClient()
    .from("orders")
    .select("customer_dni, billing_street, billing_number, billing_postal_code")
    .eq("id", id)
    .maybeSingle();

  const transfer = order.payment_provider === "transferencia" ? await getOrderTransfer(id) : null;

  return {
    ...order,
    transfer,
    billing: billing ?? null,
    // Mayúscula inicial solo para mostrar (lo guardado no cambia)
    customer_name: titleCase(order.customer_name),
    ship_city: order.ship_city && titleCase(order.ship_city),
    ship_province: order.ship_province && titleCase(order.ship_province),
    tracking: trackingFor(order),
    items: items ?? [],
    events: (events ?? []).map(
      (e): OrderEvent => ({
        id: e.id,
        kind: e.kind,
        from: e.from_status,
        to: e.to_status,
        note: e.note,
        actor: e.actor_name,
        createdAt: e.created_at,
      }),
    ),
  };
}

/** El pago por transferencia de un pedido, con los avisos de comprobantes repetidos. */
async function getOrderTransfer(orderId: string) {
  const supabase = await createClient();
  const { data: t, error } = await supabase
    .from("order_transfers")
    .select(
      "status, discount_percent, discount_amount, holder, bank, alias, cbu, receipt_path, receipt_hash, receipt_at, payer_name, paid_at, operation_number, reject_reason",
    )
    .eq("order_id", orderId)
    .maybeSingle();
  if (error) throw new Error("No se pudo leer la transferencia.");
  if (!t) return null;

  // El mismo archivo o el mismo n.º de operación en OTRO pedido: hay que avisarlo.
  const other = () => supabase.from("order_transfers").select("orders(order_number)").neq("order_id", orderId).limit(5);
  const [sameFile, sameOperation] = await Promise.all([
    t.receipt_hash ? other().eq("receipt_hash", t.receipt_hash) : null,
    t.operation_number ? other().eq("operation_number", t.operation_number) : null,
  ]);
  if (sameFile?.error || sameOperation?.error) throw new Error("No se pudieron controlar los comprobantes repetidos.");
  const numbers = (rows: { orders: { order_number: number } | null }[] | null | undefined) =>
    (rows ?? []).flatMap((r) => (r.orders ? [r.orders.order_number] : []));

  return {
    status: t.status as TransferStatus,
    percent: t.discount_percent,
    amount: Number(t.discount_amount),
    account: [t.holder, t.bank, t.alias || t.cbu].filter(Boolean).join(" · "),
    receipt: t.receipt_path ? { isPdf: t.receipt_path.endsWith(".pdf") } : null,
    receiptAt: t.receipt_at,
    payerName: t.payer_name,
    paidAt: t.paid_at,
    operation: t.operation_number,
    rejectReason: t.reject_reason,
    sameFile: numbers(sameFile?.data),
    sameOperation: numbers(sameOperation?.data),
  };
}

/** Link al comprobante, válido 2 minutos (el bucket es privado). null si no hay. */
export async function getReceiptUrl(orderId: string): Promise<string | null> {
  await requireAdmin();
  if (!UUID.test(orderId)) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("order_transfers").select("receipt_path").eq("order_id", orderId).maybeSingle();
  if (!data?.receipt_path) return null;
  const { data: signed } = await supabase.storage.from(RECEIPTS_BUCKET).createSignedUrl(data.receipt_path, 120);
  return signed?.signedUrl ?? null;
}

export type OrderDetail = NonNullable<Awaited<ReturnType<typeof getOrderDetail>>>;
