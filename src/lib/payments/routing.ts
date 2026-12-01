/**
 * QUÉ PROVEEDORES PUEDEN COBRAR CADA FORMA DE PAGO (pedido de los dueños).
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
 *   Naranja X (Nave)         → OTRA opción, que el cliente elige ("¿Con qué
 *                               pagás?"), en 1 pago y/o en cuotas según los
 *                               interruptores "Naranja X para 1 pago" y
 *                               "Naranja X para cuotas" (solo desarrollador).
 *                               Va siempre DESPUÉS del medio principal.
 *
 * Lo que no se puede cobrar no se ofrece: un plan sin ningún proveedor no
 * aparece; sin ninguna forma de pago, el checkout muestra el mensaje de
 * WhatsApp (nunca un error). Si Naranja X es el único medio de un plan, se
 * usa directo (sin preguntar).
 *
 * Funciones puras (sin variables de entorno): las prueba
 * src/lib/payments/routing.test.ts. El servidor arma `PaymentAvailability`
 * con paymentAvailability() de ./config.
 */

export const PAYMENT_PROVIDERS = ["mercadopago", "getnet", "nave"] as const;
export type PaymentProvider = (typeof PAYMENT_PROVIDERS)[number];
export type PaymentPlan = "single" | "installments";

export type PaymentAvailability = {
  /** Credenciales de Mercado Pago cargadas. */
  mercadopago: boolean;
  /** Credenciales de Getnet cargadas. */
  getnet: boolean;
  /** Credenciales de Naranja X (Nave) cargadas. */
  nave: boolean;
  /** Interruptor del desarrollador: cuotas por Mercado Pago si Getnet no está. */
  mpFallbackForInstallments: boolean;
  /** Interruptores del desarrollador: Naranja X para 1 pago / para cuotas. */
  naveSingle: boolean;
  naveInstallments: boolean;
  /** Cuotas prendidas en Configuración → Precios. */
  installmentsEnabled: boolean;
};

/** Lo guardado en orders.payment_provider → proveedor (lo desconocido = Mercado Pago, como los pedidos viejos). */
export function parseProvider(value: string | null | undefined): PaymentProvider {
  return (PAYMENT_PROVIDERS as readonly string[]).includes(value ?? "") ? (value as PaymentProvider) : "mercadopago";
}

/** Medio PRINCIPAL del plan (sin Naranja X), o null. */
function primaryFor(plan: PaymentPlan, a: PaymentAvailability): PaymentProvider | null {
  if (plan === "single") return a.mercadopago ? "mercadopago" : null;
  if (a.getnet) return "getnet";
  return installmentsFallback(a);
}

/**
 * Proveedores que pueden cobrar ese plan, en el orden en que se ofrecen (el
 * primero es el elegido por defecto). Vacío = el plan no se ofrece.
 */
export function providersFor(plan: PaymentPlan, a: PaymentAvailability): PaymentProvider[] {
  if (plan === "installments" && !a.installmentsEnabled) return [];
  const list: PaymentProvider[] = [];
  const primary = primaryFor(plan, a);
  if (primary) list.push(primary);
  const naveOn = plan === "single" ? a.naveSingle : a.naveInstallments;
  if (a.nave && naveOn) list.push("nave");
  return list;
}

/**
 * Proveedor que cobra ese plan, o null si no se puede ofrecer.
 * Con `chosen` (lo que eligió el cliente): ese, si sigue disponible para
 * el plan; si no, null (el checkout le pide que elija de nuevo).
 */
export function providerFor(
  plan: PaymentPlan,
  a: PaymentAvailability,
  chosen?: PaymentProvider | null,
): PaymentProvider | null {
  const list = providersFor(plan, a);
  if (chosen) return list.includes(chosen) ? chosen : null;
  return list[0] ?? null;
}

/**
 * Si Getnet falla al crear el pago de unas cuotas: ¿se puede cobrar con
 * Mercado Pago? Solo con el interruptor prendido y Mercado Pago configurado.
 * (Naranja X no tiene respaldo: si falla, el cliente puede elegir otro medio.)
 */
export function installmentsFallback(a: PaymentAvailability): PaymentProvider | null {
  return a.mpFallbackForInstallments && a.mercadopago ? "mercadopago" : null;
}

/** Formas de pago que el checkout puede ofrecer (vacío = WhatsApp). */
export function availablePlans(a: PaymentAvailability): PaymentPlan[] {
  return (["single", "installments"] as const).filter((plan) => providersFor(plan, a).length > 0);
}

/** Todos los proveedores que la tienda usa hoy (para los textos legales y de ayuda). */
export function activeProviders(a: PaymentAvailability): PaymentProvider[] {
  const used = new Set([...providersFor("single", a), ...providersFor("installments", a)]);
  return PAYMENT_PROVIDERS.filter((p) => used.has(p));
}

/**
 * Cuotas máximas que se le permiten al cliente en la página de Mercado Pago
 * (payment_methods.installments de la preferencia): 1 en "1 pago"; en
 * cuotas, las que eligió.
 */
export function mpMaxInstallments(plan: PaymentPlan, installments: number | null): number {
  return plan === "installments" && installments ? installments : 1;
}
