"use server";

import { z } from "zod";
import { getCurrentUser } from "@/lib/auth";
import {
  billingFrom,
  checkoutSchemaFor,
  COUPON_SINGLE_ONLY_MESSAGE,
  couponCodeSchema,
  fieldErrorsFrom,
  INSTALLMENTS_UNAVAILABLE_MESSAGE,
  itemsSchema,
  PAYMENTS_UNAVAILABLE_MESSAGE,
  PROVIDER_UNAVAILABLE_MESSAGE,
  type CheckoutResult,
  type CouponCheckResult,
} from "@/lib/checkout-schema";
import { allowCouponAttempt } from "@/lib/coupon-rate-limit";
import { COUPON_RATE_LIMIT_MESSAGE, couponErrorMessage, type CouponQuote, type CouponQuoteError } from "@/lib/coupons";
import { createPreference, isTestCredentials, mpDate, type PreferenceInput } from "@/lib/mercadopago";
import { createOrderToken, orderPath } from "@/lib/order-token";
import {
  GETNET_INTENT_EXPIRES,
  GETNET_INTENT_TTL_MS,
  NAVE_REQUEST_DURATION_S,
  NAVE_REQUEST_TTL_MS,
  paymentAvailability,
} from "@/lib/payments/config";
import { createPaymentIntent, getnetOrderReference } from "@/lib/payments/getnet";
import { preferenceItems, preferencePaymentMethods } from "@/lib/payments/mp-preference";
import { createPaymentRequest, naveNotificationUrl } from "@/lib/payments/nave";
import {
  availablePlans,
  installmentsFallback,
  PAYMENT_PROVIDERS,
  providerFor,
  providersFor,
  type PaymentPlan,
  type PaymentProvider,
} from "@/lib/payments/routing";
import { notificationBaseUrl, siteUrl } from "@/lib/site-url";
import { getStoreSettings } from "@/lib/store-settings";
import { createAdminClient } from "@/lib/supabase/admin";

/** La preferencia (link de pago) vence a las 2 horas: nadie paga después un precio viejo. */
const PREFERENCE_TTL_MS = 2 * 60 * 60 * 1000;

const GENERIC_ERROR = "No pudimos iniciar el pago. Probá de nuevo en unos minutos o escribinos por WhatsApp.";

type CheckoutData = z.output<ReturnType<typeof checkoutSchemaFor>>;
type AdminClient = ReturnType<typeof createAdminClient>;

/** Solo la forma de pago y el medio elegido, para saber quién cobra ANTES de validar el resto. */
const planPeek = z
  .object({
    paymentPlan: z.enum(["single", "installments"]).optional(),
    paymentProvider: z.enum(PAYMENT_PROVIDERS).optional(),
  })
  .loose();

/**
 * "Ir a pagar".
 *
 * 1. Elige el proveedor según la forma de pago (src/lib/payments/routing.ts):
 *    1 pago → Mercado Pago; cuotas → Getnet (o Mercado Pago de respaldo); o
 *    Naranja X si el cliente la eligió en "¿Con qué pagás?" y está
 *    disponible para ese plan.
 * 2. Valida los datos (zod). Si cobra Getnet, también DNI y facturación.
 * 3. create_order (en la base): precios de store_variants (con el mayor
 *    descuento vigente), envío de Configuración, forma de pago, verifica
 *    stock. El total lo calcula la base.
 * 4. Crea el pago con lo GUARDADO en el pedido: payment intent de Getnet,
 *    preferencia de Mercado Pago (1 pago: máximo 1 cuota; cuotas: las
 *    elegidas) o payment request de Naranja X.
 *    Si Getnet no responde y el respaldo está prendido, el MISMO pedido pasa a
 *    Mercado Pago (se cambia payment_provider antes de crear la preferencia).
 * 5. Devuelve el link de pago; el navegador redirige.
 *
 * El pago NO se confirma acá ni al volver: solo el webhook del proveedor
 * (src/app/api/{getnet,mercadopago,nave}/webhook) lo confirma y descuenta
 * stock, y cada uno solo los pedidos de su proveedor.
 */
export async function startCheckout(input: unknown): Promise<CheckoutResult> {
  const settings = await getStoreSettings();
  const availability = paymentAvailability(settings);
  // Sin ninguna forma de pago disponible: no se crea ningún pedido; se ofrece WhatsApp.
  if (availablePlans(availability).length === 0) {
    console.warn("[checkout] pagos online no disponibles: no hay ningún medio de pago configurado");
    return { ok: false, error: PAYMENTS_UNAVAILABLE_MESSAGE, paymentsUnavailable: true };
  }

  const peek = planPeek.safeParse(input).data;
  const plan: PaymentPlan = peek?.paymentPlan ?? "single";
  const chosen = peek?.paymentProvider ?? null;
  const provider = providerFor(plan, availability, chosen);
  if (!provider) {
    if (chosen && providersFor(plan, availability).length > 0) {
      // El plan sigue, pero el medio elegido no (por ejemplo, se apagó Naranja X).
      return { ok: false, providerChanged: true, error: PROVIDER_UNAVAILABLE_MESSAGE };
    }
    // Esa forma de pago ya no está (por ejemplo, se apagaron las cuotas).
    return { ok: false, planChanged: true, error: INSTALLMENTS_UNAVAILABLE_MESSAGE };
  }

  const requireBilling = provider === "getnet";
  const parsed = checkoutSchemaFor(requireBilling).safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Revisá los datos marcados.", fieldErrors: fieldErrorsFrom(parsed.error) };
  }
  const data = parsed.data;
  const billing = requireBilling ? billingFrom(data) : null;
  if (requireBilling && !billing) {
    return { ok: false, error: "Revisá los datos marcados.", fieldErrors: { dni: "Revisá tu DNI y la dirección." } };
  }

  const base = siteUrl();
  const notifyBase = notificationBaseUrl();
  if (!base || !notifyBase) {
    // Para Leo: falta NEXT_PUBLIC_SITE_URL.
    console.error("[checkout] falta NEXT_PUBLIC_SITE_URL");
    return { ok: false, error: GENERIC_ERROR };
  }

  const user = await getCurrentUser();
  // El id lo arma el servidor ANTES de crear el pedido: el link secreto se
  // deriva de él (ver src/lib/order-token.ts).
  const newOrderId = crypto.randomUUID();
  let token: string;
  let hash: string;
  try {
    ({ token, hash } = createOrderToken(newOrderId));
  } catch (e) {
    // Para Leo: falta ORDER_LINK_SECRET (el mensaje dice cuál).
    console.error("[checkout]", e instanceof Error ? e.message : e);
    return { ok: false, error: GENERIC_ERROR };
  }
  const supabase = createAdminClient();
  const couponCode = data.couponCode || null;

  // Con cupón, el pago también cuenta como intento: si no, se podrían
  // probar códigos al azar directo desde "Pagar".
  if (couponCode && !(await allowCouponAttempt(supabase))) {
    return { ok: false, error: COUPON_RATE_LIMIT_MESSAGE, couponError: COUPON_RATE_LIMIT_MESSAGE };
  }

  // ---- 1. Pedido en la base -------------------------------------------
  const { data: created, error } = await supabase.rpc("create_order", {
    p: {
      id: newOrderId,
      access_token_hash: hash,
      created_by: user?.id ?? null,
      // Dueño del pedido ("Mis pedidos"): SIEMPRE el de la sesión verificada,
      // nunca algo que venga del formulario.
      customer_id: user?.id ?? null,
      customer_name: data.name,
      customer_email: data.email,
      customer_phone: data.phone,
      delivery_method: data.delivery,
      ship_address: data.address ?? null,
      ship_apartment: data.apartment || null,
      ship_notes: data.notes || null,
      ship_city: data.city ?? null,
      ship_province: data.province ?? null,
      ship_postal_code: data.postalCode ?? null,
      items: data.items.map((i) => ({ variant_id: i.variantId, qty: i.qty })),
      // Solo el código: la base vuelve a validar el cupón y calcula el descuento.
      coupon_code: couponCode,
      // Forma de pago: la base valida contra Configuración y calcula el total
      // (1 pago = precio contado, cuotas = precio de lista). Nunca un monto del navegador.
      payment_plan: plan,
      installments: plan === "installments" ? (data.installments ?? null) : null,
      payment_provider: provider,
      customer_dni: billing?.dni ?? null,
      billing_street: billing?.street ?? null,
      billing_number: billing?.number ?? null,
      billing_postal_code: billing?.postalCode ?? null,
    },
  });

  if (error || !created?.[0]) {
    if (error?.message === "cupon") {
      // El cupón dejó de valer entre "Aplicar" y "Pagar" (venció, se agotó…).
      // No se cobra un precio distinto del que vio el cliente: se le avisa.
      const message = couponErrorMessage(parseQuoteError(error.details));
      return { ok: false, error: message, couponError: message };
    }
    if (error?.message === "sin_stock" || error?.message === "no_disponible") {
      return {
        ok: false,
        cartChanged: true,
        error:
          error.message === "sin_stock"
            ? "Mientras completabas tus datos, se vendieron unidades de un producto. Actualizamos tu carrito: revisalo y volvé a intentar."
            : "Un producto de tu carrito ya no está disponible. Actualizamos tu carrito: revisalo y volvé a intentar.",
      };
    }
    if (error?.message === "cupon_solo_1_pago") {
      return { ok: false, error: COUPON_SINGLE_ONLY_MESSAGE, fieldErrors: { installments: COUPON_SINGLE_ONLY_MESSAGE } };
    }
    if (
      error?.message === "cuotas_no_disponibles" ||
      error?.message === "cuotas_invalidas" ||
      error?.message === "plan_invalido"
    ) {
      // La configuración cambió mientras completaba los datos (o un pedido armado a mano).
      return { ok: false, planChanged: true, error: INSTALLMENTS_UNAVAILABLE_MESSAGE };
    }
    if (error?.message === "carrito_vacio") return { ok: false, cartChanged: true, error: "Tu carrito está vacío." };
    if (error?.message === "datos_pago") {
      return { ok: false, error: "Revisá los datos marcados.", fieldErrors: { dni: "Revisá tu DNI y la dirección." } };
    }
    // Sin datos del cliente en el log (solo código y mensaje de la base).
    console.error("[checkout] create_order", error?.code, error?.message);
    return { ok: false, error: GENERIC_ERROR };
  }

  const { order_id: orderId, order_number: orderNumber } = created[0];

  // Con sesión y "Guardar estos datos en mi cuenta": actualiza "Mis datos".
  // Si falla, la compra sigue igual (no es parte del pago).
  if (user && data.saveToAccount) await saveCheckoutToAccount(supabase, user.id, data);

  const returnUrl = `${base}${orderPath(orderId, token)}`;
  const orderUrl = orderPath(orderId, token);
  const start = { supabase, orderId, orderNumber, orderUrl, returnUrl, data };

  // Naranja X: sin respaldo (si falla, el cliente puede elegir otro medio y volver a intentar).
  if (provider === "nave") return startNavePayment({ ...start, notifyBase });

  if (provider === "getnet") {
    const getnet = await startGetnetPayment({ ...start, billing: billing! });
    if (getnet.ok || !("getnetFailed" in getnet)) return getnet;

    // Getnet no respondió: con el respaldo prendido, las cuotas van por Mercado Pago.
    const fallback = installmentsFallback(availability);
    if (!fallback) return { ok: false, error: GENERIC_ERROR };
    if (!(await switchProvider(supabase, orderId, fallback))) return { ok: false, error: GENERIC_ERROR };
    console.warn(`[checkout] Getnet no respondió: pedido #${orderNumber} pasa a Mercado Pago (respaldo de cuotas)`);
  }
  return startMercadoPagoPayment({ ...start, notifyBase });
}

/**
 * Cambia el proveedor de un pedido que todavía no se pagó (respaldo de
 * cuotas). El webhook de cada proveedor solo confirma los pedidos que son
 * suyos, así que esto tiene que pasar ANTES de crear la preferencia.
 */
async function switchProvider(supabase: AdminClient, orderId: string, provider: PaymentProvider): Promise<boolean> {
  const { data, error } = await supabase
    .from("orders")
    .update({ payment_provider: provider, payment_method: provider })
    .eq("id", orderId)
    .eq("payment_status", "pending")
    .select("id");
  if (error || !data?.length) {
    console.error("[checkout] no se pudo pasar el pedido a", provider, orderId, error?.code);
    return false;
  }
  return true;
}

type PaymentStart = {
  supabase: AdminClient;
  orderId: string;
  orderNumber: number;
  /** /pedido/{id}?t=… (relativo, para el navegador). */
  orderUrl: string;
  /** Lo mismo, con el dominio (para el proveedor). */
  returnUrl: string;
  data: CheckoutData;
};

// ---------------------------------------------------------------------------
// Getnet (Web Checkout, modo redirect)
// ---------------------------------------------------------------------------

async function startGetnetPayment({
  supabase,
  orderId,
  orderNumber,
  orderUrl,
  returnUrl,
  data,
  billing,
}: PaymentStart & { billing: NonNullable<ReturnType<typeof billingFrom>> }): Promise<
  CheckoutResult | { ok: false; error: string; getnetFailed: true }
> {
  // El total que se cobra es el GUARDADO en el pedido (lo calculó la base):
  // en cuotas ya es el precio de lista. La CANTIDAD de cuotas va con
  // installmentsForIntent() (src/lib/payments/getnet.ts), que todavía no manda
  // nada: el formato está A CONFIRMAR con Getnet.
  const { data: order } = await supabase
    .from("orders")
    .select("total, payment_plan, installments")
    .eq("id", orderId)
    .single();
  if (!order) {
    console.error("[checkout] no se pudo releer el pedido", orderId);
    return { ok: false, error: GENERIC_ERROR };
  }

  // Sin https (local), no se mandan las URLs de regreso: Getnet usa las de
  // su configuración técnica. A CONFIRMAR si acepta URLs locales.
  const canReturn = returnUrl.startsWith("https://");
  const expiresAt = new Date(Date.now() + GETNET_INTENT_TTL_MS);

  try {
    const intent = await createPaymentIntent({
      orderReference: getnetOrderReference(orderNumber),
      total: Number(order.total),
      customer: { name: data.name, email: data.email, dni: billing.dni, phone: data.phone },
      billing: { street: billing.street, number: billing.number, postalCode: billing.postalCode },
      ...(canReturn ? { successUrl: returnUrl, errorUrl: returnUrl } : {}),
      expiresIn: GETNET_INTENT_EXPIRES,
      plan: {
        paymentPlan: order.payment_plan === "installments" ? "installments" : "single",
        installments: order.installments,
      },
    });

    const { error } = await supabase
      .from("orders")
      .update({
        payment_intent_id: intent.paymentIntentId,
        payment_redirect_url: intent.redirectUrl,
        payment_expires_at: expiresAt.toISOString(),
      })
      .eq("id", orderId);
    if (error) {
      // Sin el intent guardado, el webhook no encontraría el pedido: mejor
      // no mandar a pagar.
      console.error("[checkout] no se pudo guardar el intent", orderId, error.code);
      return { ok: false, error: GENERIC_ERROR };
    }
    return { ok: true, redirectUrl: intent.redirectUrl, orderUrl };
  } catch (e) {
    // Getnet no respondió o rechazó el intent: startCheckout decide si va el respaldo.
    console.error("[checkout] getnet", e instanceof Error ? e.message : "error");
    return { ok: false, error: GENERIC_ERROR, getnetFailed: true };
  }
}

// ---------------------------------------------------------------------------
// Naranja X (Nave): payment request, modo redirect
// ---------------------------------------------------------------------------

async function startNavePayment({
  supabase,
  orderId,
  orderNumber,
  orderUrl,
  returnUrl,
  notifyBase,
  data,
}: PaymentStart & { notifyBase: string }): Promise<CheckoutResult> {
  // Lo GUARDADO en el pedido (lo calculó la base): en cuotas ya es el precio
  // de lista. Los ítems salen de preferenceItems(), que suman exacto el total.
  // A CONFIRMAR con Nave: no hay un campo para fijar o limitar las cuotas
  // (el cliente las elegiría en la página de Nave).
  const [{ data: order }, { data: items }] = await Promise.all([
    supabase.from("orders").select("shipping_cost, discount_total, coupon_code, total").eq("id", orderId).single(),
    supabase
      .from("order_items")
      .select("id, product_name, variant_label, unit_price, quantity")
      .eq("order_id", orderId)
      .order("product_name"),
  ]);
  if (!order || !items?.length) {
    console.error("[checkout] no se pudo releer el pedido", orderId);
    return { ok: false, error: GENERIC_ERROR };
  }

  const total = Number(order.total);
  const expiresAt = new Date(Date.now() + NAVE_REQUEST_TTL_MS);
  let notificationUrl: string;
  try {
    notificationUrl = naveNotificationUrl(notifyBase, orderId);
  } catch (e) {
    // Para Leo: falta ORDER_LINK_SECRET (la clave del aviso se deriva de ella).
    console.error("[checkout]", e instanceof Error ? e.message : e);
    return { ok: false, error: GENERIC_ERROR };
  }

  try {
    const request = await createPaymentRequest({
      orderId,
      total,
      items: preferenceItems(
        {
          orderNumber,
          total,
          shippingCost: Number(order.shipping_cost),
          discountTotal: Number(order.discount_total),
          couponCode: order.coupon_code,
        },
        items.map((i) => ({
          id: i.id,
          productName: i.product_name,
          variantLabel: i.variant_label,
          unitPrice: Number(i.unit_price),
          quantity: i.quantity,
        })),
      ),
      customer: { name: data.name, email: data.email, phone: data.phone },
      callbackUrl: returnUrl,
      notificationUrl,
      durationS: NAVE_REQUEST_DURATION_S,
    });

    // Sin la solicitud guardada, el webhook no podría consultar el pago: mejor no mandar a pagar.
    const { error } = await supabase
      .from("orders")
      .update({
        payment_intent_id: request.id,
        payment_redirect_url: request.checkoutUrl,
        payment_expires_at: expiresAt.toISOString(),
      })
      .eq("id", orderId);
    if (error) {
      console.error("[checkout] no se pudo guardar el pago de Naranja X", orderId, error.code);
      return { ok: false, error: GENERIC_ERROR };
    }
    return { ok: true, redirectUrl: request.checkoutUrl, orderUrl };
  } catch (e) {
    console.error("[checkout] nave", e instanceof Error ? e.message : "error");
    return { ok: false, error: GENERIC_ERROR };
  }
}

// ---------------------------------------------------------------------------
// Mercado Pago (Checkout Pro): 1 pago (máximo 1 cuota) y respaldo de cuotas
// ---------------------------------------------------------------------------

async function startMercadoPagoPayment({
  supabase,
  orderId,
  orderNumber,
  orderUrl,
  returnUrl,
  notifyBase,
  data,
}: PaymentStart & { notifyBase: string }): Promise<CheckoutResult> {
  // ---- Lo guardado en el pedido (precios y envío "congelados") -----
  const [{ data: order }, { data: items }] = await Promise.all([
    supabase
      .from("orders")
      .select("shipping_cost, discount_total, coupon_code, total, payment_plan, installments")
      .eq("id", orderId)
      .single(),
    supabase
      .from("order_items")
      .select("id, product_name, variant_label, unit_price, quantity")
      .eq("order_id", orderId)
      .order("product_name"),
  ]);
  if (!order || !items?.length) {
    console.error("[checkout] no se pudo releer el pedido", orderId);
    return { ok: false, error: GENERIC_ERROR };
  }

  const notificationUrl = `${notifyBase}/api/mercadopago/webhook`;
  // MP rechaza URLs locales (localhost, 127.0.0.1) en back_urls. Solo se
  // mandan con https (producción, vista previa). En local (plan B), el
  // cliente vuelve con "Ver el estado de mi último pedido" en
  // /finalizar-compra (el link se guarda en el navegador antes de ir a MP).
  const canReturn = returnUrl.startsWith("https://");
  // Mismo criterio para el aviso: sin https (local sin túnel) no se manda, y
  // el pago igual avisa a la URL configurada en el panel de Webhooks de MP.
  const canNotify = notificationUrl.startsWith("https://");
  if (!canNotify) {
    console.warn("[checkout] notification_url omitida (no es https): se usa la URL configurada en el panel de MP.");
  }
  let testMode: boolean;
  try {
    testMode = await isTestCredentials();
  } catch (e) {
    // Ej.: falta MERCADOPAGO_ACCESS_TOKEN (el mensaje dice cuál).
    console.error("[checkout]", e instanceof Error ? e.message : e);
    return { ok: false, error: GENERIC_ERROR };
  }
  if (process.env.NODE_ENV !== "production") {
    console.info(`[checkout] Mercado Pago en modo ${testMode ? "PRUEBA (sin payer.email)" : "PRODUCCIÓN"}`);
  }
  const now = new Date();
  const expiresAt = new Date(now.getTime() + PREFERENCE_TTL_MS);

  // Ítems y cuotas con lo GUARDADO (src/lib/payments/mp-preference.ts): la
  // suma es exactamente orders.total, lo que controla el webhook.
  const plan: PaymentPlan = order.payment_plan === "installments" ? "installments" : "single";
  const items_ = preferenceItems(
    {
      orderNumber,
      total: Number(order.total),
      shippingCost: Number(order.shipping_cost),
      discountTotal: Number(order.discount_total),
      couponCode: order.coupon_code,
    },
    items.map((i) => ({
      id: i.id,
      productName: i.product_name,
      variantLabel: i.variant_label,
      unitPrice: Number(i.unit_price),
      quantity: i.quantity,
    })),
  );

  const preference: PreferenceInput = {
    items: items_,
    // Con credenciales de PRUEBA no se manda el email: si es el de una cuenta
    // real de MP, el pago falla con "Una de las partes con la que intentás
    // hacer el pago es de prueba". Sin email, el comprador de prueba se
    // identifica en Mercado Pago. En producción sí va (pre-completa el pago).
    // El email del cliente queda igual guardado en el pedido.
    payer: testMode ? { name: data.name } : { name: data.name, email: data.email },
    external_reference: orderId,
    ...(canReturn
      ? {
          back_urls: { success: returnUrl, pending: returnUrl, failure: returnUrl },
          // Al aprobarse, vuelve solo a la página del pedido.
          auto_return: "approved" as const,
        }
      : {}),
    ...(canNotify ? { notification_url: notificationUrl } : {}),
    statement_descriptor: "HOMEDEKO",
    expires: true,
    expiration_date_from: mpDate(now),
    expiration_date_to: mpDate(expiresAt),
    // Sin efectivo; 1 pago → máximo 1 cuota; cuotas → las elegidas.
    payment_methods: preferencePaymentMethods(plan, order.installments),
    metadata: { order_number: orderNumber },
  };

  try {
    // Clave de idempotencia = id del pedido: un reintento no crea dos preferencias.
    const pref = await createPreference(preference, orderId);
    await supabase
      .from("orders")
      .update({ mp_preference_id: pref.id, mp_expires_at: expiresAt.toISOString() })
      .eq("id", orderId);
    return { ok: true, redirectUrl: pref.init_point, orderUrl };
  } catch (e) {
    console.error("[checkout] preferencia", e);
    return { ok: false, error: GENERIC_ERROR };
  }
}

// ---------------------------------------------------------------------------
// "¿Tenés un cupón?" → Aplicar
// ---------------------------------------------------------------------------

const couponCheckSchema = z.object({
  code: couponCodeSchema,
  items: itemsSchema,
  delivery: z.enum(["shipping", "pickup"]).optional(),
  // Opcional: si todavía no lo escribió, "un uso por cliente" se controla al pagar.
  email: z.string().trim().max(254).optional(),
});

/**
 * Vista previa del cupón para el resumen del checkout. Usa la MISMA cuenta
 * que create_order (coupon_quote en la base): lo que se ve acá es lo que se
 * cobra. No guarda nada. Cada llamada cuenta para el límite de intentos.
 */
export async function checkCoupon(input: unknown): Promise<CouponCheckResult> {
  const parsed = couponCheckSchema.safeParse(input);
  if (!parsed.success || !parsed.data.code) {
    return { ok: false, error: "Revisá el código del cupón." };
  }
  const { code, items, delivery, email } = parsed.data;
  const supabase = createAdminClient();

  if (!(await allowCouponAttempt(supabase))) {
    return { ok: false, error: COUPON_RATE_LIMIT_MESSAGE };
  }

  const validEmail = email && z.email().safeParse(email).success ? email : null;
  const { data, error } = await supabase.rpc("coupon_quote", {
    p: {
      coupon_code: code,
      customer_email: validEmail,
      // Sin entrega elegida, se calcula como retiro (envío $ 0)
      delivery_method: delivery ?? "pickup",
      items: items.map((i) => ({ variant_id: i.variantId, qty: i.qty })),
    },
  });
  if (error || !data) {
    console.error("[cupones] coupon_quote", error?.message);
    return { ok: false, error: "No pudimos revisar el cupón. Probá de nuevo en unos minutos." };
  }

  const quote = data as CouponQuote;
  if (!quote.ok) {
    // Envío gratis sin la entrega elegida todavía: se acepta y se aplica al elegir envío.
    if (quote.error === "solo_envio" && !delivery) {
      return { ok: true, code, kind: "free_shipping", discount: 0 };
    }
    return { ok: false, error: couponErrorMessage(quote) };
  }
  return { ok: true, code: quote.code, kind: quote.kind, discount: Number(quote.discount) };
}

/** El detalle del error 'cupon' de create_order es el jsonb de coupon_quote. */
function parseQuoteError(details: string | null | undefined): CouponQuoteError {
  try {
    const q = JSON.parse(details ?? "") as CouponQuote;
    if (q && q.ok === false) return q;
  } catch {
    // sigue abajo
  }
  return { ok: false, error: "no_existe" };
}

/**
 * Guarda en el perfil los datos usados en la compra. La dirección, solo si
 * eligió envío (un retiro en el local no borra la dirección guardada).
 * El DNI y la facturación NO se guardan en el perfil.
 * Va con la clave secreta pero SIEMPRE filtrado por el id de la sesión.
 */
async function saveCheckoutToAccount(supabase: AdminClient, userId: string, data: CheckoutData) {
  const shipping =
    data.delivery === "shipping"
      ? {
          ship_address: data.address || null,
          ship_apartment: data.apartment || null,
          ship_city: data.city || null,
          ship_province: data.province || null,
          ship_postal_code: data.postalCode ? data.postalCode.toUpperCase() : null,
          ship_notes: data.notes || null,
        }
      : {};
  const { error } = await supabase
    .from("profiles")
    .update({ full_name: data.name, phone: data.phone, ...shipping })
    .eq("id", userId);
  if (error) console.error("[checkout] no se pudieron guardar los datos en la cuenta:", error.message);
}
