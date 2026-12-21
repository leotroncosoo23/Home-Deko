import { beforeEach, describe, expect, it, vi } from "vitest";
import { consoleText } from "@/test/getnet-fixtures";
import {
  NAVE_CUSTOMER,
  NAVE_TEST_ENV,
  naveTokenResponse,
  ORDER_ID,
  paymentDetail,
  paymentRequestCreated,
  paymentRequestDetail,
  stubNaveEnv,
} from "@/test/nave-fixtures";
import {
  missingNaveVars,
  NAVE_AUDIENCE,
  NAVE_HOSTS,
  naveConfig,
  naveConfigured,
  paymentAvailability,
  processorNames,
} from "./config";
import {
  amountOf,
  buildPaymentRequestBody,
  createPaymentRequest,
  fromNaveAmount,
  getAccessToken,
  NaveError,
  naveNotificationUrl,
  naveWebhookKey,
  normalizePaymentStatus,
  normalizeRequestStatus,
  paymentIdsOf,
  resetNaveTokenCache,
  resolvePayment,
  testNaveConnection,
  toNaveAmount,
  verifyWebhookKey,
} from "./nave";
import { preferenceItems } from "./mp-preference";
import type { PaymentAvailability } from "./routing";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let fetchMock: ReturnType<typeof vi.fn>;
let logs: ReturnType<typeof vi.spyOn>[];

beforeEach(() => {
  resetNaveTokenCache();
  stubNaveEnv(vi.stubEnv);
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  logs = [
    vi.spyOn(console, "info").mockImplementation(() => {}),
    vi.spyOn(console, "warn").mockImplementation(() => {}),
    vi.spyOn(console, "error").mockImplementation(() => {}),
  ];
});

/** Pedido de ejemplo: 15.200 + 2 × 5.600 + envío 20.000 = 46.400. */
const INPUT = {
  orderId: ORDER_ID,
  total: 46400,
  items: preferenceItems(
    { orderNumber: 2001, total: 46400, shippingCost: 20000, discountTotal: 0, couponCode: null },
    [
      { id: "i1", productName: "Pava silvadora", variantLabel: null, unitPrice: 15200, quantity: 1 },
      { id: "i2", productName: "Afilador", variantLabel: "Negro", unitPrice: 5600, quantity: 2 },
    ],
  ),
  customer: NAVE_CUSTOMER,
  callbackUrl: "https://www.homedekotrevelin.com/pedido/x?t=y",
  notificationUrl: "https://www.homedekotrevelin.com/api/nave/webhook?pedido=x&clave=y",
  durationS: 7200,
};

describe("config", () => {
  it("con las 4 variables, arma la config del ambiente", () => {
    expect(naveConfigured()).toBe(true);
    expect(naveConfig()).toMatchObject({
      env: "sandbox",
      apiBase: NAVE_HOSTS.sandbox.api,
      authUrl: NAVE_HOSTS.sandbox.auth,
      posId: NAVE_TEST_ENV.NAVE_POS_ID,
    });
    vi.stubEnv("NAVE_ENV", "production");
    expect(naveConfig()?.apiBase).toBe("https://api.ranty.io/api");
  });

  it("dice qué falta (solo nombres) y un ambiente inválido no cuenta", () => {
    vi.stubEnv("NAVE_POS_ID", "");
    expect(naveConfigured()).toBe(false);
    expect(missingNaveVars()).toEqual(["NAVE_POS_ID"]);
    vi.stubEnv("NAVE_POS_ID", "x");
    vi.stubEnv("NAVE_ENV", "prod");
    expect(missingNaveVars()).toEqual(["NAVE_ENV (sandbox | production)"]);
  });

  it("NAVE_PREVIEW prende los interruptores solo fuera de producción", () => {
    const s = { installmentsEnabled: true, installmentsMpFallback: false, naveSingleEnabled: false, naveInstallmentsEnabled: false, transferEnabled: false };
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NAVE_PREVIEW", "single");
    expect(paymentAvailability(s)).toMatchObject({ naveSingle: true, naveInstallments: false });
    vi.stubEnv("NODE_ENV", "production");
    expect(paymentAvailability(s)).toMatchObject({ naveSingle: false, naveInstallments: false });
  });

  it("los textos legales nombran a Naranja X solo si se ofrece", () => {
    const a: PaymentAvailability = {
      mercadopago: true,
      getnet: true,
      nave: true,
      mpForInstallments: false,
      naveSingle: false,
      naveInstallments: false,
      installmentsEnabled: true,
    };
    expect(processorNames(a)).toBe("Mercado Pago o Getnet");
    expect(processorNames({ ...a, naveSingle: true })).toBe("Mercado Pago, Getnet o Naranja X");
    expect(processorNames({ ...a, mercadopago: false, getnet: false })).toBe("Mercado Pago o Getnet");
  });
});

describe("montos (texto con 2 decimales, no centavos)", () => {
  it("toNaveAmount / fromNaveAmount", () => {
    expect(toNaveAmount(46400)).toBe("46400.00");
    expect(toNaveAmount(3926.67)).toBe("3926.67");
    expect(toNaveAmount(0.1 + 0.2)).toBe("0.30");
    expect(fromNaveAmount("46400.00")).toBe(46400);
    expect(fromNaveAmount(3926.67)).toBe(3926.67);
    expect(fromNaveAmount("abc")).toBeNull();
    expect(fromNaveAmount(undefined)).toBeNull();
  });

  it("amountOf: amount, transaction.amount o transactions[0].amount", () => {
    expect(amountOf({ amount: { value: "10.50", currency: "ARS" } })).toEqual({ amount: 10.5, currency: "ARS" });
    expect(amountOf({ transactions: [{ amount: { value: "99.00", currency: "ARS" } }] })).toEqual({
      amount: 99,
      currency: "ARS",
    });
    expect(amountOf({ amount: 12 })).toEqual({ amount: 12, currency: null });
    expect(amountOf({})).toEqual({ amount: null, currency: null });
  });
});

describe("cuerpo del pago", () => {
  it("monto = total guardado; productos que suman exacto; referencia = id del pedido", () => {
    const body = buildPaymentRequestBody(INPUT, "prueba-pos-1");
    expect(body.external_payment_id).toBe(ORDER_ID);
    expect(body.seller).toEqual({ pos_id: "prueba-pos-1" });
    expect(body.transactions[0].amount).toEqual({ currency: "ARS", value: "46400.00" });
    const sum = body.transactions[0].products.reduce(
      (s, p) => s + Math.round(Number(p.unit_price.value) * 100) * p.quantity,
      0,
    );
    expect(sum / 100).toBe(46400);
    expect(body.transactions[0].products.at(-1)).toMatchObject({ name: "Envío a domicilio", quantity: 1 });
    expect(body.additional_info).toEqual({
      callback_url: INPUT.callbackUrl,
      notification_url: INPUT.notificationUrl,
    });
    expect(body.duration_time).toBe(7200);
    expect(body.buyer.phone).toBe("+542945123456");
  });

  it("con cupón va un solo producto por el total (igual que en Mercado Pago)", () => {
    const items = preferenceItems(
      { orderNumber: 2001, total: 41760, shippingCost: 0, discountTotal: 4640, couponCode: "HOLA10" },
      [{ id: "i1", productName: "Pava", variantLabel: null, unitPrice: 46400, quantity: 1 }],
    );
    const body = buildPaymentRequestBody({ ...INPUT, total: 41760, items }, "p");
    expect(body.transactions[0].products).toHaveLength(1);
    expect(body.transactions[0].products[0].unit_price.value).toBe("41760.00");
    expect(body.transactions[0].amount.value).toBe("41760.00");
  });
});

describe("token", () => {
  it("manda client_id, client_secret y audience en JSON, y lo reusa", async () => {
    fetchMock.mockResolvedValueOnce(json(naveTokenResponse("t-1")));
    expect(await getAccessToken()).toBe("t-1");
    expect(await getAccessToken()).toBe("t-1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(NAVE_HOSTS.sandbox.auth);
    expect(JSON.parse(init.body as string)).toEqual({
      client_id: NAVE_TEST_ENV.NAVE_CLIENT_ID,
      client_secret: NAVE_TEST_ENV.NAVE_CLIENT_SECRET,
      audience: NAVE_AUDIENCE,
    });
  });

  it("Probar conexión: OK o el motivo, sin mostrar el secreto", async () => {
    fetchMock.mockResolvedValueOnce(json(naveTokenResponse()));
    expect(await testNaveConnection()).toEqual({ ok: true });
    fetchMock.mockResolvedValueOnce(json({ error: "access_denied", error_description: "Unauthorized" }, 401));
    const result = await testNaveConnection();
    expect(result.ok).toBe(false);
    expect(consoleText(logs)).not.toContain(NAVE_TEST_ENV.NAVE_CLIENT_SECRET);
  });
});

describe("crear el pago", () => {
  it("POST /payment_request/ecommerce con Bearer → id y checkout_url", async () => {
    fetchMock.mockResolvedValueOnce(json(naveTokenResponse("t-1"))).mockResolvedValueOnce(json(paymentRequestCreated));
    const request = await createPaymentRequest(INPUT);
    expect(request).toEqual({ id: "prueba-request-0001", checkoutUrl: paymentRequestCreated.checkout_url });
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe(`${NAVE_HOSTS.sandbox.api}/payment_request/ecommerce`);
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer t-1");
  });

  it("si el token venció antes de tiempo (401), pide otro UNA vez", async () => {
    fetchMock
      .mockResolvedValueOnce(json(naveTokenResponse("viejo")))
      .mockResolvedValueOnce(json({}, 401))
      .mockResolvedValueOnce(json(naveTokenResponse("nuevo")))
      .mockResolvedValueOnce(json(paymentRequestCreated));
    await createPaymentRequest(INPUT);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(((fetchMock.mock.calls[3] as [string, RequestInit])[1].headers as Record<string, string>).Authorization).toBe(
      "Bearer nuevo",
    );
  });

  it("rechazo: error sin datos del cliente en el log; 5xx es pasajero", async () => {
    fetchMock
      .mockResolvedValueOnce(json(naveTokenResponse()))
      .mockResolvedValueOnce(json({ message: "invalid buyer", buyer: { user_email: NAVE_CUSTOMER.email } }, 400));
    await expect(createPaymentRequest(INPUT)).rejects.toMatchObject({ transient: false });
    const text = consoleText(logs);
    expect(text).not.toContain(NAVE_CUSTOMER.email);
    expect(text).not.toContain(NAVE_CUSTOMER.name);

    fetchMock.mockResolvedValueOnce(json({}, 503));
    await expect(createPaymentRequest(INPUT)).rejects.toMatchObject({ transient: true });
  });

  it("sin configurar: error claro y no llama a nadie", async () => {
    vi.stubEnv("NAVE_CLIENT_ID", "");
    await expect(createPaymentRequest(INPUT)).rejects.toBeInstanceOf(NaveError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("estados", () => {
  it("pago de Nave → apply_order_payment", () => {
    expect(normalizePaymentStatus("APPROVED")).toBe("approved");
    expect(normalizePaymentStatus("pending")).toBe("pending");
    expect(normalizePaymentStatus("REJECTED")).toBe("rejected");
    // Cancelado = rechazo (no final: puede volver a intentar)
    expect(normalizePaymentStatus("CANCELLED")).toBe("rejected");
    expect(normalizePaymentStatus("REFUNDED")).toBe("refunded");
    expect(normalizePaymentStatus("PURCHASE_REVERSED")).toBe("refunded");
    expect(normalizePaymentStatus("CHARGED_BACK")).toBe("charged_back");
    expect(normalizePaymentStatus("CHARGEBACK_REVIEW")).toBe("in_mediation");
    expect(normalizePaymentStatus("PARTIALLY_REFUNDED")).toBeNull();
    expect(normalizePaymentStatus("OTRO")).toBeNull();
  });

  it("solicitud de pago → apply_order_payment (vencida o bloqueada: nada)", () => {
    expect(normalizeRequestStatus("SUCCESS_PROCESSED")).toBe("approved");
    expect(normalizeRequestStatus("PENDING")).toBe("pending");
    expect(normalizeRequestStatus("FAILURE_PROCESSED")).toBe("rejected");
    expect(normalizeRequestStatus("EXPIRED")).toBeNull();
    expect(normalizeRequestStatus("BLOCKED")).toBeNull();
  });

  it("paymentIdsOf acepta { payments: [...] } o una lista", () => {
    expect(paymentIdsOf({ payments: [{ payment_id: "a" }, { payment_id: 2 }] })).toEqual(["a", "2"]);
    expect(paymentIdsOf([{ payments: [{ payment_id: "a" }] }, { payment_id: "b" }])).toEqual(["a", "b"]);
    expect(paymentIdsOf(null)).toEqual([]);
  });
});

describe("consultar el pago (resolvePayment)", () => {
  it("aprobado: estado, n.º de operación y monto del PAGO", async () => {
    fetchMock
      .mockResolvedValueOnce(json(naveTokenResponse()))
      .mockResolvedValueOnce(json(paymentRequestDetail()))
      .mockResolvedValueOnce(json(paymentDetail({ amount: "46400.00" })));
    const state = await resolvePayment("prueba-request-0001");
    expect(state).toEqual({
      status: "approved",
      rawStatus: "APPROVED",
      paymentId: "prueba-operacion-123",
      amount: 46400,
      currency: "ARS",
      externalId: ORDER_ID,
    });
    expect((fetchMock.mock.calls[1] as [string])[0]).toBe(`${NAVE_HOSTS.sandbox.api}/payment_requests/prueba-request-0001`);
    expect((fetchMock.mock.calls[2] as [string])[0]).toBe(`${NAVE_HOSTS.sandbox.payments}/prueba-pago-1/internal`);
  });

  it("si el pago no trae monto, usa el de la solicitud", async () => {
    fetchMock
      .mockResolvedValueOnce(json(naveTokenResponse()))
      .mockResolvedValueOnce(json(paymentRequestDetail({ amount: "46400.00" })))
      .mockResolvedValueOnce(json(paymentDetail({ amount: null })));
    expect(await resolvePayment("prueba-request-0001")).toMatchObject({ amount: 46400, currency: "ARS" });
  });

  it("la pista del aviso se usa solo si el pago es de ESTA solicitud", async () => {
    fetchMock
      .mockResolvedValueOnce(json(naveTokenResponse()))
      .mockResolvedValueOnce(json(paymentRequestDetail({ payments: ["p-1", "p-2"] })))
      .mockResolvedValueOnce(json(paymentDetail()));
    await resolvePayment("prueba-request-0001", "pago-de-otro");
    // Ignora la pista ajena y consulta el último intento de la solicitud.
    expect((fetchMock.mock.calls[2] as [string])[0]).toContain("/p-2/internal");

    fetchMock
      .mockResolvedValueOnce(json(paymentRequestDetail({ payments: ["p-1", "p-2"] })))
      .mockResolvedValueOnce(json(paymentDetail()));
    await resolvePayment("prueba-request-0001", "p-1");
    expect((fetchMock.mock.calls[4] as [string])[0]).toContain("/p-1/internal");
  });

  it("sin intentos de pago: el estado de la solicitud (vencida → nada)", async () => {
    fetchMock
      .mockResolvedValueOnce(json(naveTokenResponse()))
      .mockResolvedValueOnce(json(paymentRequestDetail({ status: "EXPIRED", payments: [] })));
    expect(await resolvePayment("prueba-request-0001")).toMatchObject({ status: null, rawStatus: "EXPIRED" });
  });

  it("los datos personales de la respuesta no van al log", async () => {
    fetchMock
      .mockResolvedValueOnce(json(naveTokenResponse()))
      .mockResolvedValueOnce(json(paymentRequestDetail()))
      .mockResolvedValueOnce(json(paymentDetail()));
    await resolvePayment("prueba-request-0001");
    expect(consoleText(logs)).not.toContain(NAVE_CUSTOMER.email);
  });
});

describe("clave del webhook", () => {
  it("se deriva del pedido: la correcta pasa; otra, vacía o de otro pedido, no", () => {
    const key = naveWebhookKey(ORDER_ID);
    expect(verifyWebhookKey(ORDER_ID, key)).toBe(true);
    expect(verifyWebhookKey(ORDER_ID, `${key}x`)).toBe(false);
    expect(verifyWebhookKey(ORDER_ID, null)).toBe(false);
    expect(verifyWebhookKey("00000000-0000-4000-8000-000000009999", key)).toBe(false);
  });

  it("no es el mismo token que el link del pedido (otro prefijo)", async () => {
    const { orderToken } = await import("@/lib/order-token");
    expect(naveWebhookKey(ORDER_ID)).not.toBe(orderToken(ORDER_ID));
  });

  it("URL del aviso con el pedido y la clave", () => {
    const url = new URL(naveNotificationUrl("https://www.homedekotrevelin.com", ORDER_ID));
    expect(url.pathname).toBe("/api/nave/webhook");
    expect(url.searchParams.get("pedido")).toBe(ORDER_ID);
    expect(verifyWebhookKey(ORDER_ID, url.searchParams.get("clave"))).toBe(true);
  });

  it("sin ORDER_LINK_SECRET no valida nada", () => {
    const key = naveWebhookKey(ORDER_ID);
    vi.stubEnv("ORDER_LINK_SECRET", "");
    expect(verifyWebhookKey(ORDER_ID, key)).toBe(false);
  });
});
