import { beforeEach, describe, expect, it, vi } from "vitest";
import { ORDER_ID, stubNaveEnv } from "@/test/nave-fixtures";

/**
 * Webhook de Naranja X, sin red ni base: syncNavePayment (que consulta a
 * Nave y aplica el pago) se simula. Acá se prueba la clave del pedido, que
 * NO se use lo que trae el aviso salvo la pista del pago, y los códigos de
 * respuesta (que Nave reintente solo cuando sirve).
 */

const syncNavePayment = vi.fn();
vi.mock("@/lib/payments/nave-sync", () => ({ syncNavePayment: (...args: unknown[]) => syncNavePayment(...args) }));

const { POST } = await import("./route");
const { naveWebhookKey } = await import("@/lib/payments/nave");

function request(query: Record<string, string>, body: unknown = { payment_id: "prueba-pago-1", status: "APPROVED", amount: 1 }) {
  const url = new URL("https://www.homedekotrevelin.com/api/nave/webhook");
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  return POST(
    new Request(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }) as never,
  );
}

beforeEach(() => {
  stubNaveEnv(vi.stubEnv);
  syncNavePayment.mockReset().mockResolvedValue({ ok: true, result: "approved", rawStatus: "APPROVED", orderNumber: 2001 });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("clave del pedido", () => {
  it("sin clave, con una clave mala o de otro pedido → 401 y no consulta nada", async () => {
    expect((await request({ pedido: ORDER_ID })).status).toBe(401);
    expect((await request({ pedido: ORDER_ID, clave: "mala" })).status).toBe(401);
    const otherKey = naveWebhookKey("00000000-0000-4000-8000-000000009999");
    expect((await request({ pedido: ORDER_ID, clave: otherKey })).status).toBe(401);
    expect((await request({ pedido: "no-es-un-id", clave: naveWebhookKey(ORDER_ID) })).status).toBe(401);
    expect(syncNavePayment).not.toHaveBeenCalled();
  });

  it("sin credenciales de Naranja X → 503 (Nave reintenta)", async () => {
    vi.stubEnv("NAVE_CLIENT_SECRET", "");
    expect((await request({ pedido: ORDER_ID, clave: naveWebhookKey(ORDER_ID) })).status).toBe(503);
    expect(syncNavePayment).not.toHaveBeenCalled();
  });
});

describe("aviso válido", () => {
  const ok = () => ({ pedido: ORDER_ID, clave: naveWebhookKey(ORDER_ID) });

  it("consulta el pago real con la pista del payment_id (nunca el estado ni el monto del aviso)", async () => {
    const res = await request(ok());
    expect(res.status).toBe(200);
    expect(syncNavePayment).toHaveBeenCalledWith(ORDER_ID, "prueba-pago-1");
  });

  it("cuerpo vacío o raro: igual consulta (sin pista)", async () => {
    expect((await request(ok(), "no es json")).status).toBe(200);
    expect(syncNavePayment).toHaveBeenLastCalledWith(ORDER_ID, null);
  });

  it("error pasajero (Nave o la base) → 500 para que reintente", async () => {
    syncNavePayment.mockResolvedValueOnce({ ok: false, transient: true, reason: "nave_error" });
    expect((await request(ok())).status).toBe(500);
  });

  it("pedido que no es de Naranja X → 200 (reintentar no lo arregla)", async () => {
    syncNavePayment.mockResolvedValueOnce({ ok: false, transient: false, reason: "not_nave" });
    expect((await request(ok())).status).toBe(200);
  });
});
