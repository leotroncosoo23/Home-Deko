/**
 * Respuestas SIMULADAS de Naranja X (Nave), con la forma que espera el
 * plugin oficial "Nave for WooCommerce" (no hay doc pública). Datos de
 * "prueba-": nada real.
 */

export const NAVE_TEST_ENV = {
  NAVE_ENV: "sandbox",
  NAVE_CLIENT_ID: "prueba-nave-client",
  NAVE_CLIENT_SECRET: "prueba-NAVE-SECRETO-no-loguear",
  NAVE_POS_ID: "prueba-pos-1",
  ORDER_LINK_SECRET: "prueba-order-link-secret-de-32-caracteres!!",
} as const;

export function stubNaveEnv(stub: (name: string, value: string) => void) {
  for (const [name, value] of Object.entries(NAVE_TEST_ENV)) stub(name, value);
}

export const naveTokenResponse = (accessToken = "prueba-nave-token-1", expiresIn = 3600) => ({
  access_token: accessToken,
  expires_in: expiresIn,
  token_type: "Bearer",
});

export const ORDER_ID = "00000000-0000-4000-8000-000000002001";

export const paymentRequestCreated = {
  id: "prueba-request-0001",
  external_payment_id: ORDER_ID,
  checkout_url: "https://checkout-sandbox.ranty.io/prueba-request-0001",
};

export const NAVE_CUSTOMER = {
  name: "Prueba Cliente Naranja",
  email: "prueba-naranja@example.com",
  phone: "2945123456",
};

/** GET /payment_requests/{id}. */
export function paymentRequestDetail({
  status = "SUCCESS_PROCESSED",
  externalId = ORDER_ID as string | null,
  amount = "46400.00",
  payments = ["prueba-pago-1"] as string[],
}: {
  status?: string;
  externalId?: string | null;
  amount?: string;
  payments?: string[];
} = {}) {
  return {
    id: "prueba-request-0001",
    ...(externalId === null ? {} : { external_payment_id: externalId }),
    status: { name: status },
    transactions: [{ amount: { currency: "ARS", value: amount } }],
    payment_attempts: { payments: payments.map((id) => ({ payment_id: id })) },
    // Datos personales: el código NO los usa ni los loguea (lo controla el test).
    buyer: { name: NAVE_CUSTOMER.name, user_email: NAVE_CUSTOMER.email },
  };
}

/** GET /payments-ms/payments/{id}/internal. */
export function paymentDetail({
  status = "APPROVED",
  code = "prueba-operacion-123",
  amount = "46400.00" as string | null,
}: { status?: string; code?: string; amount?: string | null } = {}) {
  return {
    payment_id: "prueba-pago-1",
    payment_code: code,
    status: { name: status },
    ...(amount === null ? {} : { amount: { currency: "ARS", value: amount } }),
  };
}
