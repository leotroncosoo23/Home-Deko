/**
 * QUÉ PROVEEDOR COBRA CADA FORMA DE PAGO (pedido de los dueños).
 *
 *   1 pago (precio contado)  → Mercado Pago, limitado a 1 cuota (así nadie
 *                               paga en cuotas al precio de contado).
 *   Cuotas (precio de lista) → Getnet, con la cantidad elegida.
 *   Respaldo de cuotas       → Mercado Pago (con el máximo = las cuotas
 *                               elegidas), SOLO si el desarrollador prendió
 *                               "Usar Mercado Pago para cuotas si Getnet no
 *                               está disponible" (Configuración → Pagos).
 *                               Se usa si Getnet no está configurado o si no
 *                               responde al crear el pago.
 *
 * Lo que no se puede cobrar no se ofrece: sin Mercado Pago no hay "1 pago";
 * sin Getnet (ni respaldo) no hay cuotas. Sin ninguna opción, el checkout
 * muestra el mensaje de WhatsApp (nunca un error).
 *
 * Funciones puras (sin variables de entorno): las prueba
 * src/lib/payments/routing.test.ts. El servidor arma `PaymentAvailability`
 * con paymentAvailability() de ./config.
 */

export type PaymentProvider = "getnet" | "mercadopago";
export type PaymentPlan = "single" | "installments";

export type PaymentAvailability = {
  /** Credenciales de Mercado Pago cargadas. */
  mercadopago: boolean;
  /** Credenciales de Getnet cargadas. */
  getnet: boolean;
  /** Interruptor del desarrollador: cuotas por Mercado Pago si Getnet no está. */
  mpFallbackForInstallments: boolean;
  /** Cuotas prendidas en Configuración → Precios. */
  installmentsEnabled: boolean;
};

/** Proveedor que cobra esa forma de pago, o null si no se puede ofrecer. */
export function providerFor(plan: PaymentPlan, a: PaymentAvailability): PaymentProvider | null {
  if (plan === "single") return a.mercadopago ? "mercadopago" : null;
  if (!a.installmentsEnabled) return null;
  if (a.getnet) return "getnet";
  return installmentsFallback(a);
}

/**
 * Si Getnet falla al crear el pago de unas cuotas: ¿se puede cobrar con
 * Mercado Pago? Solo con el interruptor prendido y Mercado Pago configurado.
 */
export function installmentsFallback(a: PaymentAvailability): PaymentProvider | null {
  return a.mpFallbackForInstallments && a.mercadopago ? "mercadopago" : null;
}

/** Formas de pago que el checkout puede ofrecer (vacío = WhatsApp). */
export function availablePlans(a: PaymentAvailability): PaymentPlan[] {
  return (["single", "installments"] as const).filter((plan) => providerFor(plan, a) !== null);
}

/**
 * Cuotas máximas que se le permiten al cliente en la página de Mercado Pago
 * (payment_methods.installments de la preferencia): 1 en "1 pago"; en
 * cuotas, las que eligió.
 */
export function mpMaxInstallments(plan: PaymentPlan, installments: number | null): number {
  return plan === "installments" && installments ? installments : 1;
}
