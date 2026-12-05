import { describe, expect, it } from "vitest";
import { freeShippingProgress, shippingCostFor } from "./shipping";

const ON = { cost: 30000, freeFrom: 80000 };
const OFF = { cost: 30000, freeFrom: null };

describe("costo del envío", () => {
  it("retiro: siempre gratis", () => {
    expect(shippingCostFor("pickup", 10, ON)).toBe(0);
    expect(shippingCostFor("pickup", 10, OFF)).toBe(0);
  });

  it("apagado: el costo fijo, compre lo que compre", () => {
    expect(shippingCostFor("shipping", 500000, OFF)).toBe(30000);
  });

  it("prendido: gratis desde el monto justo, no antes", () => {
    expect(shippingCostFor("shipping", 79999.99, ON)).toBe(30000);
    expect(shippingCostFor("shipping", 80000, ON)).toBe(0);
    expect(shippingCostFor("shipping", 120000, ON)).toBe(0);
  });
});

describe("aviso del carrito", () => {
  it("cuánto falta y la barrita", () => {
    expect(freeShippingProgress(60000, ON)).toEqual({ reached: false, missing: 20000, ratio: 0.75 });
    expect(freeShippingProgress(80000, ON)).toEqual({ reached: true, missing: 0, ratio: 1 });
    expect(freeShippingProgress(95000, ON)).toEqual({ reached: true, missing: 0, ratio: 1 });
  });

  it("sin envío gratis (o con el envío ya en $ 0): no hay aviso", () => {
    expect(freeShippingProgress(60000, OFF)).toBeNull();
    expect(freeShippingProgress(60000, { cost: 0, freeFrom: 80000 })).toBeNull();
  });

  it("con centavos", () => {
    expect(freeShippingProgress(79999.5, ON)).toMatchObject({ reached: false, missing: 0.5 });
  });
});
