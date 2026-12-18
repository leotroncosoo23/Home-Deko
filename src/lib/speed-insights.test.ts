import { describe, expect, it } from "vitest";
import { speedInsightsUrl } from "./speed-insights";

const SITE = "https://www.homedekotrevelin.com";

describe("speedInsightsUrl", () => {
  it("las páginas de la tienda pasan igual", () => {
    expect(speedInsightsUrl(`${SITE}/`)).toBe(`${SITE}/`);
    expect(speedInsightsUrl(`${SITE}/productos/taza`)).toBe(`${SITE}/productos/taza`);
  });

  it("nunca manda la clave ni el id de un pedido", () => {
    expect(speedInsightsUrl(`${SITE}/pedido/abc-123?t=secreto&payment_id=9`)).toBe(
      `${SITE}/pedido/[id]`,
    );
  });

  it("saca la búsqueda y el #", () => {
    expect(speedInsightsUrl(`${SITE}/buscar?q=ana#x`)).toBe(`${SITE}/buscar`);
  });

  it("no mide el panel ni direcciones rotas", () => {
    expect(speedInsightsUrl(`${SITE}/admin`)).toBeNull();
    expect(speedInsightsUrl(`${SITE}/admin/pedidos`)).toBeNull();
    expect(speedInsightsUrl("rota")).toBeNull();
    expect(speedInsightsUrl(`${SITE}/administrar`)).toBe(`${SITE}/administrar`);
  });
});
