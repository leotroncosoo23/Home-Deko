import "server-only";
import { parsePricingPreview } from "@/lib/pricing";
import { activeProviders, type PaymentAvailability, type PaymentProvider } from "./routing";

/**
 * MEDIOS DE PAGO DE LA TIENDA — configuración (credenciales y textos).
 *
 * Los tres proveedores pueden estar activos a la vez. Cuál cobra cada forma
 * de pago lo decide src/lib/payments/routing.ts:
 *   1 pago → Mercado Pago (1 cuota) · cuotas → Getnet, o Mercado Pago con el
 *   interruptor "Cobrar las cuotas con Mercado Pago" del desarrollador · Naranja X →
 *   otra opción que elige el cliente (con sus interruptores, por plan).
 *
 * Getnet Web Checkout (Argentina). Fuente: docs.globalgetnet.com/es/products/
 * online-payments/web-checkout (authentication-wbc, quickstart-create-a-payment-wbc,
 * receive-webhook-payment-data-wbc). Lo marcado "A CONFIRMAR" no está claro
 * en la doc oficial y hay que validarlo con Getnet antes de la primera venta.
 *
 * Naranja X (Nave): ver más abajo y src/lib/payments/nave.ts.
 */

export type { PaymentProvider } from "./routing";

/** ¿Están las credenciales de Mercado Pago (token + clave del webhook)? */
export function mercadoPagoConfigured(): boolean {
  return missingMercadoPagoVars().length === 0;
}

/** Qué variables de Mercado Pago faltan (solo nombres, nunca valores). */
export function missingMercadoPagoVars(): string[] {
  return ["MERCADOPAGO_ACCESS_TOKEN", "MERCADOPAGO_WEBHOOK_SECRET"].filter((name) => !process.env[name]?.trim());
}

/** ¿Están las credenciales de Getnet? */
export function getnetConfigured(): boolean {
  return getnetConfig() !== null;
}

/** ¿Están las credenciales de Naranja X (Nave)? */
export function naveConfigured(): boolean {
  return naveConfig() !== null;
}

/**
 * Lo que el ruteo necesita saber: credenciales cargadas (del servidor) y los
 * datos de Configuración (cuotas prendidas, cuotas por Mercado Pago y Naranja X por plan).
 */
export function paymentAvailability(s: {
  installmentsEnabled: boolean;
  installmentsMpFallback: boolean;
  naveSingleEnabled: boolean;
  naveInstallmentsEnabled: boolean;
  transferEnabled: boolean;
}): PaymentAvailability {
  const preview = navePreview();
  // PRICING_PREVIEW (solo en local) también decide si hay cuotas, para que la
  // vista previa de precios y las formas de pago coincidan.
  const pricing = process.env.NODE_ENV === "production" ? null : parsePricingPreview(process.env.PRICING_PREVIEW);
  return {
    mercadopago: mercadoPagoConfigured(),
    getnet: getnetConfigured(),
    nave: naveConfigured(),
    mpForInstallments: s.installmentsMpFallback,
    transfer: s.transferEnabled,
    naveSingle: preview ? preview.includes("single") : s.naveSingleEnabled,
    naveInstallments: preview ? preview.includes("installments") : s.naveInstallmentsEnabled,
    installmentsEnabled: pricing ? pricing.installmentsEnabled : s.installmentsEnabled,
  };
}

/**
 * Solo fuera de producción: NAVE_PREVIEW="single,installments" (o uno solo)
 * pisa los interruptores de Naranja X para ver el checkout en local sin tocar
 * la configuración real. En producción se ignora siempre.
 */
export function navePreview(): string[] | null {
  if (process.env.NODE_ENV === "production") return null;
  const value = process.env.NAVE_PREVIEW?.trim();
  return value ? value.split(",").map((v) => v.trim()) : null;
}

// ---------------------------------------------------------------------------
// Getnet: ambientes
// ---------------------------------------------------------------------------

export type GetnetEnv = "sandbox" | "production";

/**
 * Hosts de la API según la doc (authentication-wbc):
 *   homologación → https://api.pre.globalgetnet.com
 *   producción   → https://api.globalgetnet.com
 */
export const GETNET_HOSTS: Record<GetnetEnv, string> = {
  sandbox: "https://api.pre.globalgetnet.com",
  production: "https://api.globalgetnet.com",
};

export const GETNET_PATHS = {
  /** POST, form-urlencoded: grant_type=client_credentials, client_id, client_secret. */
  token: "/authentication/oauth2/access_token",
  /**
   * POST con Bearer. A CONFIRMAR: la doc (quickstart-create-a-payment-wbc)
   * dice solo "POST /payment-intent", sin el prefijo. Otras páginas usan
   * "/dpy/web-checkout/v1/…" (configuración) y "/digital-checkout/v1/…"
   * (ejemplos del webhook). Si Getnet confirma otro prefijo, se cambia SOLO acá.
   */
  paymentIntent: "/payment-intent",
} as const;

/** El intent vence a las 2 h (como la preferencia de Mercado Pago). Formato de la doc: "15m", "2h", "7d". */
export const GETNET_INTENT_EXPIRES = "2h";
export const GETNET_INTENT_TTL_MS = 2 * 60 * 60 * 1000;

export type GetnetConfig = {
  env: GetnetEnv;
  apiBase: string;
  clientId: string;
  clientSecret: string;
  webhookUser: string;
  webhookPassword: string;
};

const GETNET_VARS = [
  "GETNET_CLIENT_ID",
  "GETNET_CLIENT_SECRET",
  "GETNET_ENV",
  "GETNET_WEBHOOK_USER",
  "GETNET_WEBHOOK_PASSWORD",
] as const;

/** Qué variables de Getnet faltan (solo nombres, nunca valores). */
export function missingGetnetVars(): string[] {
  const missing: string[] = GETNET_VARS.filter((name) => !process.env[name]?.trim());
  const env = process.env.GETNET_ENV?.trim();
  if (env && env !== "sandbox" && env !== "production") missing.push("GETNET_ENV (sandbox | production)");
  return missing;
}

/** La configuración de Getnet, o null si falta alguna variable. */
export function getnetConfig(): GetnetConfig | null {
  if (missingGetnetVars().length > 0) return null;
  const env = process.env.GETNET_ENV!.trim() as GetnetEnv;
  return {
    env,
    apiBase: GETNET_HOSTS[env],
    clientId: process.env.GETNET_CLIENT_ID!.trim(),
    clientSecret: process.env.GETNET_CLIENT_SECRET!.trim(),
    webhookUser: process.env.GETNET_WEBHOOK_USER!,
    webhookPassword: process.env.GETNET_WEBHOOK_PASSWORD!,
  };
}

// ---------------------------------------------------------------------------
// Naranja X (Nave): ambientes y credenciales
//
// SIN DOC OFICIAL PÚBLICA. Todo sale del código del plugin oficial de Nave
// para WooCommerce ("Nave for WooCommerce", plugins.svn.wordpress.org/
// nave-for-woocommerce/trunk: src/Api/NaveApiClient.php y TokenManager.php).
// Lo marcado "A CONFIRMAR" hay que validarlo con Nave
// (integraciones@navenegocios.com) antes de la primera venta. Si algo cambia,
// se cambia SOLO acá.
// ---------------------------------------------------------------------------

export type NaveEnv = "sandbox" | "production";

export const NAVE_HOSTS: Record<NaveEnv, { api: string; payments: string; auth: string }> = {
  sandbox: {
    api: "https://api-sandbox.ranty.io/api",
    payments: "https://punku-sandbox.ranty.io/payments-ms/payments",
    auth: "https://homoservices.apinaranja.com/security-ms/api/security/auth0/b2b/m2ms",
  },
  production: {
    api: "https://api.ranty.io/api",
    payments: "https://punku.ranty.io/payments-ms/payments",
    auth: "https://services.apinaranja.com/security-ms/api/security/auth0/b2b/m2msPrivate",
  },
};

/** "audience" del token (el plugin lo manda fijo, igual en los dos ambientes). */
export const NAVE_AUDIENCE = "https://naranja.com/ranty/merchants/api";

export const NAVE_PATHS = {
  /** POST con Bearer: crea el pago y devuelve { id, checkout_url }. */
  paymentRequest: "/payment_request/ecommerce",
  /** GET con Bearer: estado del pago (status.name, payment_attempts.payments[]). */
  paymentRequestById: (id: string) => `/payment_requests/${encodeURIComponent(id)}`,
} as const;

/**
 * El pago vence a las 2 h (como Mercado Pago y Getnet). Nave lo pide en
 * segundos (duration_time). A CONFIRMAR el máximo que acepta: el plugin usa
 * 900 (15 min) por defecto.
 */
export const NAVE_REQUEST_DURATION_S = 2 * 60 * 60;
export const NAVE_REQUEST_TTL_MS = NAVE_REQUEST_DURATION_S * 1000;

export type NaveConfig = {
  env: NaveEnv;
  apiBase: string;
  paymentsBase: string;
  authUrl: string;
  clientId: string;
  clientSecret: string;
  posId: string;
};

const NAVE_VARS = ["NAVE_ENV", "NAVE_CLIENT_ID", "NAVE_CLIENT_SECRET", "NAVE_POS_ID"] as const;

/** Qué variables de Naranja X faltan (solo nombres, nunca valores). */
export function missingNaveVars(): string[] {
  const missing: string[] = NAVE_VARS.filter((name) => !process.env[name]?.trim());
  const env = process.env.NAVE_ENV?.trim();
  if (env && env !== "sandbox" && env !== "production") missing.push("NAVE_ENV (sandbox | production)");
  return missing;
}

/** La configuración de Naranja X, o null si falta alguna variable. */
export function naveConfig(): NaveConfig | null {
  if (missingNaveVars().length > 0) return null;
  const env = process.env.NAVE_ENV!.trim() as NaveEnv;
  return {
    env,
    apiBase: NAVE_HOSTS[env].api,
    paymentsBase: NAVE_HOSTS[env].payments,
    authUrl: NAVE_HOSTS[env].auth,
    clientId: process.env.NAVE_CLIENT_ID!.trim(),
    clientSecret: process.env.NAVE_CLIENT_SECRET!.trim(),
    posId: process.env.NAVE_POS_ID!.trim(),
  };
}

// ---------------------------------------------------------------------------
// Textos según el medio de pago (tienda y panel)
// ---------------------------------------------------------------------------

export type PaymentCopy = {
  provider: PaymentProvider;
  /** Nombre para el panel y los legales ("Getnet", "Mercado Pago"). */
  name: string;
  /** Botón del checkout. */
  payButton: string;
  /** Mientras redirige. */
  redirecting: string;
  /** Debajo del botón. */
  secureNote: string;
  /** Debajo de la forma de pago del checkout ("Pagás en la página de Mercado Pago"). */
  where: string;
  /** "¿Con qué pagás?" del checkout: qué se puede usar ("Tarjeta de crédito o débito"). */
  methodNote: string;
  /** ¿El checkout pide DNI y dirección de facturación? (Getnet los exige). */
  requiresBilling: boolean;
  /** Panel: cómo devolver el dinero (completa la frase "hacé la devolución …"). */
  refundHow: string;
};

export function paymentCopy(provider: PaymentProvider): PaymentCopy {
  if (provider === "mercadopago") {
    return {
      provider,
      name: "Mercado Pago",
      payButton: "Pagar con Mercado Pago",
      redirecting: "Te llevamos a Mercado Pago…",
      secureNote: "Pagás en la página de Mercado Pago, de forma segura, con tarjeta de crédito, débito o dinero en tu cuenta.",
      where: "Pagás en la página de Mercado Pago",
      methodNote: "Tarjeta de crédito, débito o dinero en tu cuenta",
      requiresBilling: false,
      refundHow: "desde tu cuenta de Mercado Pago (Actividad → el pago → Devolver dinero)",
    };
  }
  if (provider === "transferencia") {
    return {
      provider,
      name: "Transferencia",
      payButton: "Confirmar pedido",
      redirecting: "Preparando tu pedido…",
      secureNote: "Al confirmar te mostramos los datos de la cuenta y dónde subir el comprobante.",
      where: "Transferís desde tu banco o billetera virtual",
      methodNote: "Desde tu banco o billetera virtual",
      requiresBilling: false,
      refundHow: "con una transferencia a la cuenta de quien pagó",
    };
  }
  if (provider === "nave") {
    return {
      provider,
      name: "Naranja X",
      payButton: "Pagar con Naranja X",
      redirecting: "Te llevamos a Naranja X…",
      secureNote: "Pagás en la página de Naranja X (Nave), de forma segura, con tu tarjeta de crédito o débito.",
      where: "Pagás en la página de Naranja X",
      methodNote: "Tarjeta de crédito o débito, en la página de Naranja X",
      requiresBilling: false,
      refundHow: "desde el panel de Nave (navenegocios.ar), buscando el pago por su n.º de operación",
    };
  }
  return {
    provider,
    name: "Getnet",
    payButton: "Pagar con Getnet",
    redirecting: "Te llevamos a Getnet…",
    secureNote: "Pagás en la página de Getnet, de forma segura, con tu tarjeta de crédito.",
    where: "Pagás en la página de Getnet",
    methodNote: "Tarjeta de crédito",
    requiresBilling: true,
    refundHow: "desde el portal de Getnet (buscá la operación por su n.º)",
  };
}

/** ["Mercado Pago", "Getnet", "Naranja X"] → "Mercado Pago, Getnet o Naranja X". */
export function joinOr(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} o ${names.at(-1)}`;
}

/**
 * Nombre de quien procesa los pagos para las páginas de ayuda y los legales:
 * los proveedores que la tienda usa hoy ("Mercado Pago", "Mercado Pago o
 * Getnet", "Mercado Pago, Getnet o Naranja X"…). Sin ninguno, se nombran
 * Mercado Pago y Getnet (los de siempre).
 */
export function processorNames(a: PaymentAvailability): string {
  const names = activeProviders(a).map((p) => paymentCopy(p).name);
  return names.length > 0 ? joinOr(names) : "Mercado Pago o Getnet";
}

/** Frase de las páginas de ayuda sobre cómo se paga (1 pago y cuotas). */
export function paymentMethodsSentence(): string {
  return "Pagá con tarjeta de crédito o débito: en 1 pago al precio de contado, o en cuotas al precio de lista si están disponibles.";
}
