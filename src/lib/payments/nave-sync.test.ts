import { beforeEach, describe, expect, it, vi } from "vitest";
import { ORDER_ID } from "@/test/nave-fixtures";

/**
 * syncNavePayment: lo que se le manda a apply_order_payment según lo que
 * responde Nave. La API de Nave (resolvePayment), Supabase, los mails y la
 * caché se simulan. Lo que decide la BASE (monto exacto, stock una sola vez,
 * idempotencia) se prueba con SQL (supabase/tests/pagos_naranja_x.sql).
 */

const after = vi.fn((fn: () => unknown) => void fn());
const revalidateTag = vi.fn();
const sendOrderEmails = vi.fn();
const rpc = vi.fn();
const maybeSingle = vi.fn();
const resolvePayment = vi.fn();

vi.mock("next/server", () => ({ after: (fn: () => unknown) => after(fn) }));
vi.mock("next/cache", () => ({ revalidateTag: (...args: unknown[]) => revalidateTag(...args) }));
vi.mock("@/lib/email/order-emails", () => ({ sendOrderEmails: (...args: unknown[]) => sendOrderEmails(...args) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }),
    rpc,
  }),
}));
vi.mock("./nave", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./nave")>()),
  resolvePayment: (...args: unknown[]) => resolvePayment(...args),
}));

const { syncNavePayment } = await import("./nave-sync");
const { NaveError } = await import("./nave");

const ORDER = { id: ORDER_ID, order_number: 2001, payment_provider: "nave", payment_intent_id: "prueba-request-0001" };
const APPROVED = {
  status: "approved",
  rawStatus: "APPROVED",
  paymentId: "prueba-operacion-123",
  amount: 46400,
  currency: "ARS",
  externalId: ORDER_ID,
};

beforeEach(() => {
  after.mockClear();
  revalidateTag.mockReset();
  sendOrderEmails.mockReset();
  rpc.mockReset().mockResolvedValue({ data: [{ result: "approved", stock_changed: true }], error: null });
  maybeSingle.mockReset().mockResolvedValue({ data: ORDER, error: null });
  resolvePayment.mockReset().mockResolvedValue(APPROVED);
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("syncNavePayment", () => {
  it("aprobado: consulta con la solicitud guardada y aplica con proveedor 'nave'", async () => {
    const result = await syncNavePayment(ORDER_ID, "prueba-pago-1");
    expect(resolvePayment).toHaveBeenCalledWith("prueba-request-0001", "prueba-pago-1");
    expect(rpc).toHaveBeenCalledWith("apply_order_payment", {
      p_order_id: ORDER_ID,
      p_payment_id: "prueba-operacion-123",
      p_status: "approved",
      p_status_detail: "APPROVED",
      p_amount: 46400,
      p_currency: "ARS",
      p_provider: "nave",
      p_mismatch: false,
    });
    expect(result).toEqual({ ok: true, result: "approved", rawStatus: "APPROVED", orderNumber: 2001 });
    expect(revalidateTag).toHaveBeenCalledTimes(1);
    expect(sendOrderEmails).toHaveBeenCalledWith(ORDER_ID, "approved");
  });

  it("Nave devuelve OTRO pedido como referencia → p_mismatch (queda para revisar)", async () => {
    resolvePayment.mockResolvedValueOnce({ ...APPROVED, externalId: "00000000-0000-4000-8000-000000009999" });
    rpc.mockResolvedValueOnce({ data: [{ result: "review", stock_changed: false }], error: null });
    await syncNavePayment(ORDER_ID);
    expect(rpc).toHaveBeenCalledWith("apply_order_payment", expect.objectContaining({ p_mismatch: true }));
    expect(sendOrderEmails).toHaveBeenCalledWith(ORDER_ID, "review");
  });

  it("sin monto en la respuesta: va null (la base no aprueba, queda para revisar)", async () => {
    resolvePayment.mockResolvedValueOnce({ ...APPROVED, amount: null, currency: null });
    await syncNavePayment(ORDER_ID);
    expect(rpc).toHaveBeenCalledWith("apply_order_payment", expect.objectContaining({ p_amount: null, p_currency: "" }));
  });

  it("estado sin cambios (link vencido): no toca la base", async () => {
    resolvePayment.mockResolvedValueOnce({ ...APPROVED, status: null, rawStatus: "EXPIRED" });
    expect(await syncNavePayment(ORDER_ID)).toMatchObject({ ok: true, result: "ignored" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("pedido de otro proveedor o sin solicitud → not_nave, sin consultar a Nave", async () => {
    maybeSingle.mockResolvedValueOnce({ data: { ...ORDER, payment_provider: "getnet" }, error: null });
    expect(await syncNavePayment(ORDER_ID)).toEqual({ ok: false, transient: false, reason: "not_nave" });
    maybeSingle.mockResolvedValueOnce({ data: { ...ORDER, payment_intent_id: null }, error: null });
    expect(await syncNavePayment(ORDER_ID)).toEqual({ ok: false, transient: false, reason: "not_nave" });
    expect(resolvePayment).not.toHaveBeenCalled();
  });

  it("Nave caído → error pasajero (el webhook pide reintento)", async () => {
    resolvePayment.mockRejectedValueOnce(new NaveError("caído", 503, true));
    expect(await syncNavePayment(ORDER_ID)).toEqual({ ok: false, transient: true, reason: "nave_error" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("un aviso repetido no manda mails de nuevo (la base devuelve already_processed)", async () => {
    rpc.mockResolvedValueOnce({ data: [{ result: "already_processed", stock_changed: false }], error: null });
    await syncNavePayment(ORDER_ID);
    expect(sendOrderEmails).not.toHaveBeenCalled();
    expect(revalidateTag).not.toHaveBeenCalled();
  });
});
