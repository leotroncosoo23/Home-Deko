import { describe, expect, it } from "vitest";
import { offerPolicies } from "./product-offer-policies";

const rate = (price: number, freeFrom: number | null, cost = 30000) =>
  offerPolicies(price, { cost, freeFrom }).shippingDetails.shippingRate;

describe("envío y devoluciones para Google", () => {
  it("el costo de Configuración, en pesos", () => {
    expect(rate(12000, null)).toEqual({ "@type": "MonetaryAmount", value: "30000.00", currency: "ARS" });
  });

  it("gratis solo si el producto solo ya llega al monto", () => {
    expect(rate(79999.99, 80000).value).toBe("30000.00");
    expect(rate(80000, 80000).value).toBe("0.00");
  });

  it("envío en $ 0 en Configuración", () => {
    expect(rate(12000, null, 0).value).toBe("0.00");
  });

  it("devolución: 10 días y sin costo (arrepentimiento)", () => {
    expect(offerPolicies(12000, { cost: 30000, freeFrom: null }).hasMerchantReturnPolicy).toMatchObject({
      merchantReturnDays: 10,
      returnFees: "https://schema.org/FreeReturn",
      applicableCountry: "AR",
    });
  });
});
