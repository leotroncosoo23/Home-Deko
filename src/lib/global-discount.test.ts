import { describe, expect, it } from "vitest";
import {
  activeGlobalDiscount,
  argentinaDay,
  DEFAULT_GLOBAL_DISCOUNT,
  globalDiscountPrice,
  parseDiscountPreview,
  percentOffLabel,
  secondsUntilGlobalDiscountChange,
  withGlobalDiscount,
  type GlobalDiscountSettings,
} from "./global-discount";
import { getPrices, type PricingSettings } from "./pricing";

const BF: GlobalDiscountSettings = {
  ...DEFAULT_GLOBAL_DISCOUNT,
  enabled: true,
  percent: 20,
  label: "BLACK FRIDAY",
  startsOn: "2026-11-27",
  endsOn: "2026-11-30",
};

const S24: PricingSettings = { listSurchargePercent: 24, installmentsEnabled: true, installmentsMax: 6 };

describe("¿está vigente?", () => {
  it("apagado → no", () => {
    expect(activeGlobalDiscount({ ...BF, enabled: false }, "2026-11-28")).toBeNull();
  });

  it("dentro de las fechas (inclusive) → sí, con su etiqueta", () => {
    expect(activeGlobalDiscount(BF, "2026-11-27")).toEqual({ percent: 20, label: "BLACK FRIDAY", couponsAllowed: false });
    expect(activeGlobalDiscount(BF, "2026-11-30")?.percent).toBe(20);
  });

  it("antes de empezar y después de terminar → no (vuelve solo a la normalidad)", () => {
    expect(activeGlobalDiscount(BF, "2026-11-26")).toBeNull();
    expect(activeGlobalDiscount(BF, "2026-12-01")).toBeNull();
  });

  it("sin fechas → vale mientras esté prendido", () => {
    expect(activeGlobalDiscount({ ...BF, startsOn: null, endsOn: null }, "2030-01-01")?.percent).toBe(20);
  });

  it("etiqueta vacía → null; % fuera de 1 a 90 → no vale", () => {
    expect(activeGlobalDiscount({ ...BF, label: "  " }, "2026-11-28")?.label).toBeNull();
    expect(activeGlobalDiscount({ ...BF, percent: 0 }, "2026-11-28")).toBeNull();
    expect(activeGlobalDiscount({ ...BF, percent: 91 }, "2026-11-28")).toBeNull();
  });

  it("el día es el de Argentina: las 02:00 UTC del 1/12 todavía son el 30/11", () => {
    expect(argentinaDay(new Date("2026-12-01T02:00:00Z"))).toBe("2026-11-30");
    expect(argentinaDay(new Date("2026-12-01T03:00:00Z"))).toBe("2026-12-01");
  });
});

describe("precio con descuento general (mismo redondeo que la base)", () => {
  it("38.000 con 20 % → 30.400", () => {
    expect(globalDiscountPrice(38000, 20)).toBe(30400);
  });

  it("redondea a centavos, mitad hacia arriba", () => {
    // 999,99 × 0,85 = 849,9915 → 849,99 · 10,05 × 0,9 = 9,045 → 9,05
    expect(globalDiscountPrice(999.99, 15)).toBe(849.99);
    expect(globalDiscountPrice(10.05, 10)).toBe(9.05);
  });
});

describe("gana el mayor descuento (nunca se suman)", () => {
  it("sin oferta: se aplica el general", () => {
    expect(withGlobalDiscount({ price: 38000, finalPrice: 38000 }, 20)).toEqual({ finalPrice: 30400, source: "global" });
  });

  it("oferta del 30 % > general del 20 %: queda la oferta", () => {
    expect(withGlobalDiscount({ price: 10000, finalPrice: 7000 }, 20)).toEqual({ finalPrice: 7000, source: "product" });
  });

  it("oferta del 10 % < general del 20 %: queda el general (no 28 %)", () => {
    expect(withGlobalDiscount({ price: 10000, finalPrice: 9000 }, 20)).toEqual({ finalPrice: 8000, source: "global" });
  });

  it("empate: se muestra como oferta del producto, mismo precio", () => {
    expect(withGlobalDiscount({ price: 10000, finalPrice: 8000 }, 20)).toEqual({ finalPrice: 8000, source: "product" });
  });

  it("sin descuento general: no cambia nada", () => {
    expect(withGlobalDiscount({ price: 10000, finalPrice: 9000 }, 0)).toEqual({ finalPrice: 9000, source: "product" });
    expect(withGlobalDiscount({ price: 10000, finalPrice: 10000 }, 0)).toEqual({ finalPrice: 10000, source: null });
  });
});

describe("el precio de lista y las cuotas no cambian", () => {
  it("38.000 con 20 % general y 24 % de recargo: contado 30.400, lista 47.120 igual que sin descuento", () => {
    const sin = getPrices({ price: 38000, finalPrice: 38000 }, S24);
    const con = getPrices({ price: 38000, finalPrice: withGlobalDiscount({ price: 38000, finalPrice: 38000 }, 20).finalPrice }, S24);
    expect(con.contado).toBe(30400);
    expect(con.contadoSinOferta).toBe(38000);
    expect(con.ofertaPercent).toBe(20);
    expect(con.lista).toBe(sin.lista);
    expect(con.lista).toBe(47120);
    expect(con.valorCuota).toBe(sin.valorCuota);
  });
});

describe("etiqueta", () => {
  it('"-20% OFF" sin etiqueta; "-20% BLACK FRIDAY" con etiqueta; "-20%" corta', () => {
    expect(percentOffLabel(20)).toBe("-20% OFF");
    expect(percentOffLabel(20, null)).toBe("-20% OFF");
    expect(percentOffLabel(20, "BLACK FRIDAY")).toBe("-20% BLACK FRIDAY");
    expect(percentOffLabel(20, null, true)).toBe("-20%");
    expect(percentOffLabel(20, "BLACK FRIDAY", true)).toBe("-20%");
  });
});

describe("cuándo vence la caché", () => {
  it("antes de empezar: a la medianoche de Argentina del primer día", () => {
    // 26/11 23:00 en Argentina = 27/11 02:00 UTC → falta 1 h
    expect(secondsUntilGlobalDiscountChange(BF, new Date("2026-11-27T02:00:00Z"))).toBe(3600);
  });

  it("durante: a la medianoche siguiente al último día (01/12 00:00 en Argentina)", () => {
    expect(secondsUntilGlobalDiscountChange(BF, new Date("2026-11-30T23:00:00Z"))).toBe(4 * 3600);
  });

  it("terminado, apagado o sin fechas: no cambia solo", () => {
    expect(secondsUntilGlobalDiscountChange(BF, new Date("2026-12-02T00:00:00Z"))).toBeNull();
    expect(secondsUntilGlobalDiscountChange({ ...BF, enabled: false })).toBeNull();
    expect(secondsUntilGlobalDiscountChange({ ...BF, startsOn: null, endsOn: null })).toBeNull();
  });
});

describe("DISCOUNT_PREVIEW (solo en local)", () => {
  it('"20,BLACK FRIDAY" → 20 % con etiqueta; "15" → sin etiqueta', () => {
    expect(parseDiscountPreview("20,BLACK FRIDAY")).toEqual({ percent: 20, label: "BLACK FRIDAY", couponsAllowed: false });
    expect(parseDiscountPreview("15")).toEqual({ percent: 15, label: null, couponsAllowed: false });
  });

  it("inválido → null", () => {
    expect(parseDiscountPreview("")).toBeNull();
    expect(parseDiscountPreview("0")).toBeNull();
    expect(parseDiscountPreview("95")).toBeNull();
    expect(parseDiscountPreview("12.5")).toBeNull();
    expect(parseDiscountPreview("hola")).toBeNull();
  });
});
