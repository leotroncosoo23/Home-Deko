import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { requireEnv } from "@/lib/env";
import { NAVE_AUDIENCE, NAVE_PATHS, naveConfig, type NaveConfig } from "./config";
import type { PreferenceItem } from "./mp-preference";

/**
 * NARANJA X (NAVE) — pagos online con su API REST directa (sin SDK).
 *
 *   - getAccessToken(): token (client_id + client_secret + audience),
 *     cacheado en memoria.
 *   - createPaymentRequest(): crea el pago y devuelve la página de Nave
 *     (checkout_url) a la que va el cliente.
 *   - resolvePayment(): consulta en la API el estado REAL de un pago (el
 *     webhook de Nave no viene firmado: nunca se confía en lo que trae).
 *   - naveWebhookKey() / verifyWebhookKey(): la clave secreta de cada pedido
 *     que va en la URL del aviso.
 *
 * SIN DOC OFICIAL PÚBLICA: los endpoints, campos y estados salen del plugin
 * oficial "Nave for WooCommerce" (ver src/lib/payments/config.ts). Lo que el
 * plugin no deja claro está marcado "A CONFIRMAR".
 *
 * Seguridad: el client_secret y el token NUNCA salen del servidor ni van a
 * los logs. Tampoco nombre, email ni teléfono del cliente.
 */

/** Error de la API. `transient` = vale la pena reintentar (Nave caído, límite, red). */
export class NaveError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly transient: boolean,
  ) {
    super(message);
    this.name = "NaveError";
  }
}

function requireConfig(config: NaveConfig | null): NaveConfig {
  if (!config) throw new NaveError("Naranja X no está configurado (faltan variables NAVE_*).", null, false);
  return config;
}

async function naveFetch(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new NaveError("No se pudo conectar con Naranja X.", null, true);
  }
}

function failed(res: Response, what: string): NaveError {
  const transient = res.status >= 500 || res.status === 429;
  return new NaveError(`${what}: Naranja X respondió ${res.status}.`, res.status, transient);
}

const errorBody = z
  .object({
    message: z.string().optional(),
    error: z.string().optional(),
    error_description: z.string().optional(),
    code: z.union([z.string(), z.number()]).optional(),
  })
  .loose();

/**
 * Escribe POR QUÉ Nave rechazó un pedido: status y mensaje de error. Nunca
 * el cuerpo completo (podría repetir datos del cliente), ni headers ni token.
 */
async function logNaveError(context: string, res: Response): Promise<void> {
  const raw = await res.text().catch(() => "");
  let detail = "";
  try {
    const body = errorBody.parse(JSON.parse(raw));
    detail = [body.code, body.error, body.error_description, body.message].filter(Boolean).join(" | ").slice(0, 300);
  } catch {
    // No vino JSON: no se loguea el texto (puede traer cualquier cosa).
  }
  console.error(`[nave] ${context}: status ${res.status}${detail ? ` — ${detail}` : ""}`);
}

// ---------------------------------------------------------------------------
// Token (TokenManager.php del plugin)
// ---------------------------------------------------------------------------

const tokenSchema = z.object({
  access_token: z.string().min(1),
  // El plugin usa 3600 si no viene.
  expires_in: z.coerce.number().positive().optional(),
});

const TOKEN_MARGIN_S = 60;

let cachedToken: { key: string; token: string; expiresAt: number } | null = null;
let inflight: { key: string; promise: Promise<string> } | null = null;

/** Solo para tests. */
export function resetNaveTokenCache(): void {
  cachedToken = null;
  inflight = null;
}

async function requestToken(config: NaveConfig): Promise<{ token: string; expiresIn: number }> {
  // JSON con client_id, client_secret y audience (sin grant_type: el plugin
  // no lo manda). A CONFIRMAR con Nave.
  const res = await naveFetch(config.authUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ client_id: config.clientId, client_secret: config.clientSecret, audience: NAVE_AUDIENCE }),
  });
  if (!res.ok) {
    await logNaveError("token rechazado", res);
    throw failed(res, "No se pudo obtener el token");
  }
  const parsed = tokenSchema.safeParse(await res.json().catch(() => null));
  if (!parsed.success) throw new NaveError("Respuesta inesperada de Naranja X (token).", res.status, false);
  return { token: parsed.data.access_token, expiresIn: parsed.data.expires_in ?? 3600 };
}

/** Token vigente: se pide una vez y se reusa hasta 1 minuto antes de que venza. */
export async function getAccessToken(config: NaveConfig | null = naveConfig()): Promise<string> {
  const cfg = requireConfig(config);
  const key = `${cfg.env}:${cfg.clientId}`;
  if (cachedToken && cachedToken.key === key && Date.now() < cachedToken.expiresAt) return cachedToken.token;
  if (inflight && inflight.key === key) return inflight.promise;

  const promise = requestToken(cfg)
    .then(({ token, expiresIn }) => {
      cachedToken = { key, token, expiresAt: Date.now() + Math.max(expiresIn - TOKEN_MARGIN_S, 30) * 1000 };
      return token;
    })
    .finally(() => {
      if (inflight?.promise === promise) inflight = null;
    });
  inflight = { key, promise };
  return promise;
}

/** "Probar conexión" (tarjeta Pagos): pide un token NUEVO. No crea pagos ni cobra nada. */
export async function testNaveConnection(): Promise<{ ok: true } | { ok: false; error: string }> {
  const config = naveConfig();
  if (!config) return { ok: false, error: "Faltan credenciales de Naranja X." };
  try {
    await requestToken(config);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof NaveError ? e.message : "Error inesperado al conectar con Naranja X." };
  }
}

/** GET/POST con el token. Si el token venció antes de tiempo (401), se pide uno nuevo UNA vez. */
async function authorizedFetch(cfg: NaveConfig, url: string, init: RequestInit): Promise<Response> {
  const call = async (token: string) =>
    naveFetch(url, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${token}`, Accept: "application/json" },
    });
  const res = await call(await getAccessToken(cfg));
  if (res.status !== 401) return res;
  cachedToken = null;
  return call(await getAccessToken(cfg));
}

// ---------------------------------------------------------------------------
// Montos: Nave usa texto decimal con 2 decimales ("46400.00"), NO centavos
// (NaveApiClient.php: number_format(total, 2, '.', '')).
// ---------------------------------------------------------------------------

export function toNaveAmount(amount: number): string {
  return (Math.round(amount * 100) / 100).toFixed(2);
}

/** "46400.00" | 46400 → 46400. Lo que no es un número → null. */
export function fromNaveAmount(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : Number.NaN;
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

// ---------------------------------------------------------------------------
// Crear el pago (payment request)
// ---------------------------------------------------------------------------

export type PaymentRequestInput = {
  /** id del pedido (uuid): vuelve como external_payment_id. */
  orderId: string;
  /** Total GUARDADO del pedido (create_order), en pesos. */
  total: number;
  /** Los ítems del pedido (preferenceItems(): suman exactamente el total). */
  items: PreferenceItem[];
  customer: { name: string; email: string; phone: string };
  /** A dónde vuelve el cliente (la página del pedido). */
  callbackUrl: string;
  /** El webhook, con la clave secreta del pedido. */
  notificationUrl: string;
  /** Cuánto vale el link de pago, en segundos. */
  durationS: number;
};

/** "2945123456" → "+542945123456" (el plugin agrega +54 si no hay "+"). */
export function navePhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return phone.trim().startsWith("+") ? `+${digits}` : `+54${digits}`;
}

/** Arma el cuerpo del pago (separado para poder probarlo sin red). */
export function buildPaymentRequestBody(input: PaymentRequestInput, posId: string) {
  return {
    // Conciliación: vuelve en el aviso y en la consulta del pago.
    external_payment_id: input.orderId,
    seller: { pos_id: posId },
    transactions: [
      {
        amount: { currency: "ARS", value: toNaveAmount(input.total) },
        products: input.items.map((i) => ({
          name: i.title.slice(0, 120),
          description: (i.description || i.title).slice(0, 250),
          quantity: i.quantity,
          unit_price: { currency: "ARS", value: toNaveAmount(i.unit_price) },
        })),
      },
    ],
    // A CONFIRMAR qué datos del comprador son obligatorios. El plugin manda
    // además session_id y la dirección de facturación; el DNI va vacío.
    buyer: {
      user_id: input.customer.email,
      name: input.customer.name.trim(),
      user_email: input.customer.email,
      doc_type: "DNI",
      doc_number: "",
      phone: navePhone(input.customer.phone),
    },
    additional_info: {
      callback_url: input.callbackUrl,
      notification_url: input.notificationUrl,
    },
    duration_time: input.durationS,
  };
}

const paymentRequestResponse = z
  .object({
    id: z.union([z.string(), z.number()]).transform(String).pipe(z.string().min(1)),
    checkout_url: z.url(),
  })
  .loose();

export type PaymentRequest = { id: string; checkoutUrl: string };

export async function createPaymentRequest(
  input: PaymentRequestInput,
  config: NaveConfig | null = naveConfig(),
): Promise<PaymentRequest> {
  const cfg = requireConfig(config);
  const body = buildPaymentRequestBody(input, cfg.posId);

  if (process.env.NODE_ENV !== "production") {
    // Para revisar el formato del monto (A CONFIRMAR). Sin datos personales.
    console.info(`[nave] payment request amount=${body.transactions[0].amount.value} order=${input.orderId}`);
  }

  const res = await authorizedFetch(cfg, `${cfg.apiBase}${NAVE_PATHS.paymentRequest}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    await logNaveError("payment request rechazado", res);
    throw failed(res, "No se pudo crear el pago");
  }
  const parsed = paymentRequestResponse.safeParse(await res.json().catch(() => null));
  if (!parsed.success) throw new NaveError("Respuesta inesperada de Naranja X (payment request).", res.status, false);
  return { id: parsed.data.id, checkoutUrl: parsed.data.checkout_url };
}

// ---------------------------------------------------------------------------
// Consultar el estado (OrderStateResolver.php del plugin)
// ---------------------------------------------------------------------------

/** Estado que entiende apply_order_payment (o null = no hacer nada). */
export type NaveApplyStatus = "approved" | "pending" | "rejected" | "refunded" | "charged_back" | "in_mediation";

/**
 * Estado de un PAGO de Nave (status.name) → apply_order_payment.
 * CANCELLED se toma como rechazo (no es final: el cliente puede volver a
 * intentar con el mismo link mientras no venza). PARTIALLY_REFUNDED no
 * cambia nada solo (lo resuelven los dueños). A CONFIRMAR la lista completa.
 */
export function normalizePaymentStatus(status: string): NaveApplyStatus | null {
  switch (status.trim().toUpperCase()) {
    case "APPROVED":
      return "approved";
    case "PENDING":
      return "pending";
    case "REJECTED":
    case "CANCELLED":
      return "rejected";
    case "REFUNDED":
    case "PURCHASE_REVERSED":
      return "refunded";
    case "CHARGED_BACK":
      return "charged_back";
    case "CHARGEBACK_REVIEW":
      return "in_mediation";
    default:
      return null;
  }
}

/**
 * Estado de la SOLICITUD de pago (payment request), para cuando todavía no
 * hay un pago con su detalle. SUCCESS_PROCESSED = se pagó.
 */
export function normalizeRequestStatus(status: string): NaveApplyStatus | null {
  switch (status.trim().toUpperCase()) {
    case "SUCCESS_PROCESSED":
      return "approved";
    case "PENDING":
    case "PROCESSED":
      return "pending";
    case "FAILURE_PROCESSED":
      return "rejected";
    default:
      // EXPIRED, DISABLED, BLOCKED: el link no se puede usar. No cambia nada.
      return null;
  }
}

const statusSchema = z.object({ name: z.string().max(50) }).loose();
const idSchema = z.union([z.string(), z.number()]).transform(String);

const paymentRequestDetail = z
  .object({
    id: idSchema.optional(),
    external_payment_id: z.string().max(200).nullish(),
    status: statusSchema,
    transactions: z.array(z.unknown()).optional(),
    payment_attempts: z.unknown().optional(),
  })
  .loose();

const paymentDetail = z
  .object({
    payment_id: idSchema.optional(),
    id: idSchema.optional(),
    payment_code: idSchema.nullish(),
    status: statusSchema,
  })
  .loose();

/** Los payment_id de los intentos de pago (acepta { payments: [...] } o una lista). */
export function paymentIdsOf(attempts: unknown): string[] {
  const list = Array.isArray(attempts)
    ? attempts.flatMap((a) => (a && typeof a === "object" && "payments" in a ? (a as { payments: unknown }).payments : [a]))
    : attempts && typeof attempts === "object" && "payments" in attempts
      ? (attempts as { payments: unknown }).payments
      : [];
  if (!Array.isArray(list)) return [];
  return list
    .map((p) => (p && typeof p === "object" ? ((p as Record<string, unknown>).payment_id ?? (p as Record<string, unknown>).id) : null))
    .filter((id): id is string | number => typeof id === "string" || typeof id === "number")
    .map(String);
}

/**
 * Monto y moneda de una respuesta de Nave. A CONFIRMAR dónde viene en el
 * detalle del PAGO: se prueba amount, transaction.amount y
 * transactions[0].amount (con { value, currency } o un número suelto).
 */
export function amountOf(obj: unknown): { amount: number | null; currency: string | null } {
  if (!obj || typeof obj !== "object") return { amount: null, currency: null };
  const o = obj as Record<string, unknown>;
  const candidates = [
    o.amount,
    (o.transaction as Record<string, unknown> | undefined)?.amount,
    Array.isArray(o.transactions) ? (o.transactions[0] as Record<string, unknown> | undefined)?.amount : undefined,
  ];
  for (const c of candidates) {
    if (c && typeof c === "object") {
      const amount = fromNaveAmount((c as Record<string, unknown>).value);
      const currency = (c as Record<string, unknown>).currency;
      if (amount !== null) return { amount, currency: typeof currency === "string" ? currency : null };
    } else {
      const amount = fromNaveAmount(c);
      if (amount !== null) return { amount, currency: null };
    }
  }
  return { amount: null, currency: null };
}

export type NavePaymentState = {
  /** null = no se hace nada (estado desconocido o link vencido). */
  status: NaveApplyStatus | null;
  /** El estado tal cual lo informa Nave (para el detalle del pedido). */
  rawStatus: string;
  /** N.º de operación (payment_code) o el id del pago; si no hay pago, el de la solicitud. */
  paymentId: string;
  amount: number | null;
  currency: string | null;
  /** external_payment_id = el id del pedido (si Nave lo devuelve). */
  externalId: string | null;
};

async function getJson<T>(cfg: NaveConfig, url: string, schema: z.ZodType<T>, what: string): Promise<T> {
  const res = await authorizedFetch(cfg, url, { method: "GET" });
  if (!res.ok) {
    await logNaveError(`${what} rechazada`, res);
    throw failed(res, `No se pudo consultar ${what}`);
  }
  const parsed = schema.safeParse(await res.json().catch(() => null));
  if (!parsed.success) throw new NaveError(`Respuesta inesperada de Naranja X (${what}).`, res.status, false);
  return parsed.data;
}

/**
 * El estado REAL de un pago, consultado a Nave con nuestras credenciales.
 *
 *   1. La solicitud de pago (la que creamos: su id está en el pedido).
 *   2. Si tiene intentos de pago, el detalle del pago: el que indica el
 *      aviso (solo si es uno de ESTA solicitud) o el último.
 *   3. Monto y moneda: los del pago; si no vienen, los de la solicitud.
 */
export async function resolvePayment(
  requestId: string,
  hintPaymentId?: string | null,
  config: NaveConfig | null = naveConfig(),
): Promise<NavePaymentState> {
  const cfg = requireConfig(config);
  const request = await getJson(cfg, `${cfg.apiBase}${NAVE_PATHS.paymentRequestById(requestId)}`, paymentRequestDetail, "la solicitud de pago");
  const ids = paymentIdsOf(request.payment_attempts);
  const fromRequest = amountOf(request);
  const externalId = request.external_payment_id ?? null;

  // El id que trae el aviso NO es confiable por sí solo: se usa si es de esta solicitud.
  const paymentId = hintPaymentId && (ids.length === 0 || ids.includes(hintPaymentId)) ? hintPaymentId : ids.at(-1);

  if (!paymentId) {
    return {
      status: normalizeRequestStatus(request.status.name),
      rawStatus: request.status.name,
      paymentId: request.id ?? requestId,
      ...fromRequest,
      externalId,
    };
  }

  // A CONFIRMAR: el plugin consulta "/{payment_id}/internal" en payments-ms.
  const payment = await getJson(
    cfg,
    `${cfg.paymentsBase}/${encodeURIComponent(paymentId)}/internal`,
    paymentDetail,
    "el pago",
  );
  const fromPayment = amountOf(payment);
  return {
    status: normalizePaymentStatus(payment.status.name),
    rawStatus: payment.status.name,
    paymentId: payment.payment_code ?? paymentId,
    amount: fromPayment.amount ?? fromRequest.amount,
    currency: fromPayment.currency ?? fromRequest.currency,
    externalId,
  };
}

// ---------------------------------------------------------------------------
// Webhook: clave secreta por pedido
//
// El aviso de Nave NO viene firmado (el plugin solo controla un secreto en
// la URL). La clave se DERIVA del id del pedido con ORDER_LINK_SECRET (como
// el link del pedido, con otro prefijo), así no hay que guardarla.
// ---------------------------------------------------------------------------

export function naveWebhookKey(orderId: string): string {
  return createHmac("sha256", requireEnv("ORDER_LINK_SECRET")).update(`nave-webhook:${orderId}`).digest("base64url");
}

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/** Compara la clave en tiempo constante (hash del mismo largo siempre). */
export function verifyWebhookKey(orderId: string, key: string | null): boolean {
  if (!key || !process.env.ORDER_LINK_SECRET) return false;
  return timingSafeEqual(sha256(key), sha256(naveWebhookKey(orderId)));
}

/** URL del aviso para un pedido: /api/nave/webhook?pedido=<id>&clave=<clave>. */
export function naveNotificationUrl(base: string, orderId: string): string {
  const params = new URLSearchParams({ pedido: orderId, clave: naveWebhookKey(orderId) });
  return `${base}/api/nave/webhook?${params.toString()}`;
}
