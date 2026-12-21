"use server";

import { createHash, randomUUID } from "node:crypto";
import { updateTag } from "next/cache";
import { after } from "next/server";
import { sendOrderEmails } from "@/lib/email/order-emails";
import { hashOrderToken, isOrderTokenShape } from "@/lib/order-token";
import { syncMercadoPagoPayment } from "@/lib/payments/mp-sync";
import { syncNavePayment } from "@/lib/payments/nave-sync";
import { STORE_PRODUCTS_TAG } from "@/lib/store-cache";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  LATE_RECEIPT_DAYS,
  RECEIPT_FILE_ERROR,
  RECEIPT_MAX_BYTES,
  RECEIPT_SIZE_ERROR,
  RECEIPT_TYPES,
  RECEIPTS_BUCKET,
  receiptSchema,
  receiptTypeOf,
  type ReceiptField,
} from "@/lib/transfer";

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

// ---------------------------------------------------------------------------
// PAGO POR TRANSFERENCIA
// ---------------------------------------------------------------------------

const RECEIPT_GENERIC = "No pudimos recibir el comprobante. Probá de nuevo o mandánoslo por WhatsApp.";
const RECEIPT_CLOSED = "Este pedido ya no recibe comprobantes. Escribinos por WhatsApp y lo vemos.";
/** Archivos que puede subir cada pedido (evita que alguien llene el espacio con un link). */
const MAX_RECEIPT_FILES = 12;

/** El pedido por transferencia, SOLO con su link secreto y si todavía acepta un comprobante. */
async function openTransfer(orderId: unknown, token: unknown): Promise<string | null> {
  if (typeof orderId !== "string" || !UUID.test(orderId) || !isOrderTokenShape(token)) return null;
  const { data } = await createAdminClient()
    .from("orders")
    .select("id, created_at, order_transfers(status)")
    .eq("id", orderId)
    .eq("access_token_hash", hashOrderToken(token))
    .eq("payment_provider", "transferencia")
    .maybeSingle();
  const status = data?.order_transfers?.status;
  if (!data || !status || !["waiting", "rejected", "expired"].includes(status)) return null;
  if (Date.now() - Date.parse(data.created_at) > LATE_RECEIPT_DAYS * 86_400_000) return null;
  return data.id;
}

export type ReceiptUpload = { ok: true; path: string; uploadToken: string } | { ok: false; error: string };

/**
 * Paso 1 del comprobante: un permiso de UN solo uso para subir UN archivo al
 * bucket privado. El archivo va directo del navegador al depósito (no pasa por
 * el servidor, que tiene un límite de tamaño más chico).
 */
export async function createReceiptUpload(orderId: unknown, token: unknown, file: unknown): Promise<ReceiptUpload> {
  const { type, size } = (file ?? {}) as { type?: unknown; size?: unknown };
  if (typeof type !== "string" || !Object.hasOwn(RECEIPT_TYPES, type)) return { ok: false, error: RECEIPT_FILE_ERROR };
  if (typeof size !== "number" || size <= 0 || size > RECEIPT_MAX_BYTES) return { ok: false, error: RECEIPT_SIZE_ERROR };

  const id = await openTransfer(orderId, token);
  if (!id) return { ok: false, error: RECEIPT_CLOSED };

  const bucket = createAdminClient().storage.from(RECEIPTS_BUCKET);
  const { data: existing } = await bucket.list(id, { limit: MAX_RECEIPT_FILES });
  if ((existing?.length ?? 0) >= MAX_RECEIPT_FILES) return { ok: false, error: RECEIPT_GENERIC };

  const { data, error } = await bucket.createSignedUploadUrl(`${id}/${randomUUID()}.${RECEIPT_TYPES[type]}`);
  if (error) {
    console.error("[transferencia] permiso de subida", error.message);
    return { ok: false, error: RECEIPT_GENERIC };
  }
  return { ok: true, path: data.path, uploadToken: data.token };
}

export type ReceiptResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Partial<Record<ReceiptField, string>> };

/**
 * Paso 2: con el archivo ya subido, se guardan los datos de quién pagó. Se
 * vuelve a mirar todo acá: que el archivo sea de ESTE pedido, que de verdad sea
 * una foto o un PDF, y se guarda su huella (para avisar si se usó en otro pedido).
 */
export async function sendTransferReceipt(orderId: unknown, token: unknown, input: unknown): Promise<ReceiptResult> {
  const parsed = receiptSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Partial<Record<ReceiptField, string>> = {};
    for (const issue of parsed.error.issues) fieldErrors[issue.path[0] as ReceiptField] ??= issue.message;
    return { ok: false, error: "Revisá los datos marcados.", fieldErrors };
  }
  const id = await openTransfer(orderId, token);
  if (!id) return { ok: false, error: RECEIPT_CLOSED };

  const path = (input as { path?: unknown }).path;
  if (typeof path !== "string" || !path.startsWith(`${id}/`) || !/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/.test(path)) {
    return { ok: false, error: RECEIPT_GENERIC };
  }

  const supabase = createAdminClient();
  const bucket = supabase.storage.from(RECEIPTS_BUCKET);
  const { data: file, error: fileError } = await bucket.download(path);
  if (fileError || !file) return { ok: false, error: RECEIPT_GENERIC };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = receiptTypeOf(bytes);
  if (!type || !path.endsWith(`.${RECEIPT_TYPES[type]}`)) {
    await bucket.remove([path]);
    return { ok: false, error: RECEIPT_FILE_ERROR };
  }

  const { error } = await supabase.rpc("submit_transfer_receipt", {
    p_order_id: id,
    p_path: path,
    p_hash: createHash("sha256").update(bytes).digest("hex"),
    p_payer_name: parsed.data.payerName,
    p_paid_at: parsed.data.paidAt,
    p_operation: parsed.data.operation || undefined,
  });
  if (error) {
    if (error.message === "ya_enviado") return { ok: true };
    if (error.message === "cerrado" || error.message === "no_existe") return { ok: false, error: RECEIPT_CLOSED };
    console.error("[transferencia] comprobante", error.code, error.message);
    return { ok: false, error: RECEIPT_GENERIC };
  }
  // Si la reserva había vencido, se volvió a descontar el stock.
  updateTag(STORE_PRODUCTS_TAG);
  after(() => sendOrderEmails(id, "transfer_receipt"));
  return { ok: true };
}

/** El reloj llegó a cero: devuelve al stock lo reservado (la base controla la hora de verdad). */
export async function releaseExpiredTransfers(orderId: unknown, token: unknown): Promise<void> {
  if (!(await openTransfer(orderId, token))) return;
  const { data } = await createAdminClient().rpc("release_expired_transfers");
  if (data) updateTag(STORE_PRODUCTS_TAG);
}
