import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Consulta directa a Mercado Pago (cuando el aviso no llega). La API de MP,
 * Supabase, los mails y la caché se simulan.
 */

const after = vi.fn((fn: () => unknown) => void fn());
const revalidateTag = vi.fn();
const sendOrderEmails = vi.fn();
const rpc = vi.fn();
const maybeSingle = vi.fn();
const getPayment = vi.fn();
const searchPaymentsByReference = vi.fn();

vi.mock("next/server", () => ({ after: (fn: () => unknown) => after(fn) }));
vi.mock("next/cache", () => ({ revalidateTag: (...args: unknown[]) => revalidateTag(...args) }));
vi.mock("@/lib/email/order-emails", () => ({ sendOrderEmails: (...args: unknown[]) => sendOrderEmails(...args) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }), rpc }),
}));
vi.mock("@/lib/mercadopago", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/mercadopago")>()),
  getPayment: (...args: unknown[]) => getPayment(...args),
  searchPaymentsByReference: (...args: unknown[]) => searchPaymentsByReference(...args),
}));

const { pickPayment, syncMercadoPagoPayment } = await import("./mp-sync");
const { MercadoPagoError } = await import("@/lib/mercadopago");

const ORDER_ID = "00000000-0000-4000-8000-000000001085";
const pay = (id: string, status: string, ref: string | null = ORDER_ID) => ({
  id,
  status,
  status_detail: status === "approved" ? "accredited" : "cc_rejected_other_reason",
  external_reference: ref,
  transaction_amount: 100,
  currency_id: "ARS",
});

beforeEach(() => {
  after.mockClear();
  revalidateTag.mockReset();
  sendOrderEmails.mockReset();
  rpc.mockReset().mockResolvedValue({ data: [{ result: "approved", stock_changed: true }], error: null });
  maybeSingle.mockReset().mockResolvedValue({ data: { id: ORDER_ID, payment_provider: "mercadopago" }, error: null });
  getPayment.mockReset();
  searchPaymentsByReference.mockReset().mockResolvedValue([]);
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("pickPayment", () => {
  it("un aprobado si hay (aunque haya un rechazo más nuevo); si no, el más nuevo", () => {
    expect(pickPayment([pay("2", "rejected"), pay("1", "approved")])?.id).toBe("1");
    expect(pickPayment([pay("2", "rejected"), pay("1", "pending")])?.id).toBe("2");
    expect(pickPayment([])).toBeNull();
  });
});

describe("syncMercadoPagoPayment", () => {
  it("sin pista: busca los pagos del pedido y aplica el aprobado (stock, caché y mails)", async () => {
    searchPaymentsByReference.mockResolvedValueOnce([pay("200", "approved")]);
    expect(await syncMercadoPagoPayment(ORDER_ID)).toEqual({ ok: true, result: "approved" });
    expect(searchPaymentsByReference).toHaveBeenCalledWith(ORDER_ID);
    expect(rpc).toHaveBeenCalledWith("apply_order_payment", {
      p_order_id: ORDER_ID,
      p_payment_id: "200",
      p_status: "approved",
      p_status_detail: "accredited",
      p_amount: 100,
      p_currency: "ARS",
      p_provider: "mercadopago",
    });
    expect(revalidateTag).toHaveBeenCalledTimes(1);
    expect(sendOrderEmails).toHaveBeenCalledWith(ORDER_ID, "approved");
  });

  it("con la pista de la URL: la usa si el pago es de ESTE pedido", async () => {
    getPayment.mockResolvedValueOnce(pay("300", "approved"));
    await syncMercadoPagoPayment(ORDER_ID, "300");
    expect(getPayment).toHaveBeenCalledWith("300");
    expect(searchPaymentsByReference).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith("apply_order_payment", expect.objectContaining({ p_payment_id: "300" }));
  });

  it("una pista de OTRO pedido no se usa: busca los del pedido", async () => {
    getPayment.mockResolvedValueOnce(pay("999", "approved", "00000000-0000-4000-8000-000000009999"));
    await syncMercadoPagoPayment(ORDER_ID, "999");
    expect(searchPaymentsByReference).toHaveBeenCalledWith(ORDER_ID);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("una pista que no es un número no se consulta", async () => {
    await syncMercadoPagoPayment(ORDER_ID, "abc; drop");
    expect(getPayment).not.toHaveBeenCalled();
  });

  it("Mercado Pago todavía sin pagos: no toca la base", async () => {
    expect(await syncMercadoPagoPayment(ORDER_ID)).toEqual({ ok: true, result: "ignored" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("pedido de otro proveedor: no consulta a Mercado Pago", async () => {
    maybeSingle.mockResolvedValueOnce({ data: { id: ORDER_ID, payment_provider: "nave" }, error: null });
    expect(await syncMercadoPagoPayment(ORDER_ID)).toEqual({ ok: false, transient: false, reason: "not_mp" });
    expect(searchPaymentsByReference).not.toHaveBeenCalled();
  });

  it("Mercado Pago caído: error pasajero, sin tocar la base", async () => {
    searchPaymentsByReference.mockRejectedValueOnce(new MercadoPagoError("caído", 503, true));
    expect(await syncMercadoPagoPayment(ORDER_ID)).toEqual({ ok: false, transient: true, reason: "mp_error" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("repetido (la base ya lo tenía): sin mails ni caché", async () => {
    searchPaymentsByReference.mockResolvedValueOnce([pay("200", "approved")]);
    rpc.mockResolvedValueOnce({ data: [{ result: "already_processed", stock_changed: false }], error: null });
    expect(await syncMercadoPagoPayment(ORDER_ID)).toEqual({ ok: true, result: "already_processed" });
    expect(sendOrderEmails).not.toHaveBeenCalled();
    expect(revalidateTag).not.toHaveBeenCalled();
  });
});
