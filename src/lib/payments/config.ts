import "server-only";
import type { PaymentAvailability, PaymentProvider } from "./routing";

/**
 * MEDIOS DE PAGO DE LA TIENDA — configuración (credenciales y textos).
 *
 * Los dos proveedores están activos a la vez. Cuál cobra cada forma de pago
 * lo decide src/lib/payments/routing.ts:
 *   1 pago → Mercado Pago (1 cuota) · cuotas → Getnet · respaldo de cuotas → MP
 *   (este último solo con el interruptor del desarrollador).
 *
 * Getnet Web Checkout (Argentina). Fuente: docs.globalgetnet.com/es/products/
 * online-payments/web-checkout (authentication-wbc, quickstart-create-a-payment-wbc,
 * receive-webhook-payment-data-wbc). Lo marcado "A CONFIRMAR" no está claro
 * en la doc oficial y hay que validarlo con Getnet antes de la primera venta.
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

/**
 * Lo que el ruteo necesita saber: credenciales cargadas (del servidor) y dos
 * datos de Configuración (cuotas prendidas e interruptor de respaldo).
 */
export function paymentAvailability(s: {
  installmentsEnabled: boolean;
  installmentsMpFallback: boolean;
}): PaymentAvailability {
  return {
    mercadopago: mercadoPagoConfigured(),
    getnet: getnetConfigured(),
    mpFallbackForInstallments: s.installmentsMpFallback,
    installmentsEnabled: s.installmentsEnabled,
  };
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
      requiresBilling: false,
      refundHow: "desde tu cuenta de Mercado Pago (Actividad → el pago → Devolver dinero)",
    };
  }
  return {
    provider,
    name: "Getnet",
    payButton: "Pagar con Getnet",
    redirecting: "Te llevamos a Getnet…",
    secureNote: "Pagás en la página de Getnet, de forma segura, con tu tarjeta de crédito.",
    where: "Pagás en la página de Getnet",
    requiresBilling: true,
    refundHow: "desde el portal de Getnet (buscá la operación por su n.º)",
  };
}

/**
 * Nombre de quien procesa los pagos para las páginas de ayuda y los legales:
 * los proveedores con credenciales ("Mercado Pago", "Getnet" o "Mercado Pago
 * o Getnet"). Sin ninguno cargado, se nombran los dos.
 */
export function processorNames(): string {
  const names = [mercadoPagoConfigured() && "Mercado Pago", getnetConfigured() && "Getnet"].filter(Boolean);
  return names.length === 1 ? (names[0] as string) : "Mercado Pago o Getnet";
}

/** Frase de las páginas de ayuda sobre cómo se paga (1 pago y cuotas). */
export function paymentMethodsSentence(): string {
  return "Pagá con tarjeta de crédito o débito: en 1 pago al precio de contado, o en cuotas al precio de lista si están disponibles.";
}
