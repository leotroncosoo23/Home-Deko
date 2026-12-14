import { describe, expect, it } from "vitest";
import {
  parseActiveCouponCode,
  themeCouponHiddenOn,
  popupSeenStorageKey,
  themeCouponConditions,
  themeCouponDisplay,
  themeCouponHeadline,
  themeCouponShort,
} from "./theme-coupon";

const coupon = { themeKey: "navidad" as const, code: "NAVIDAD10" };

describe("themeCouponDisplay", () => {
  it("la primera vez muestra el cartel", () => {
    expect(themeCouponDisplay({ coupon, visibleThemeKey: "navidad", activeCode: null, seen: false })).toBe("popup");
  });

  it("si lo cerró sin activarlo, queda la pastilla", () => {
    expect(themeCouponDisplay({ coupon, visibleThemeKey: "navidad", activeCode: null, seen: true })).toBe("pill");
  });

  it("ya activado: nada", () => {
    expect(themeCouponDisplay({ coupon, visibleThemeKey: "navidad", activeCode: "NAVIDAD10", seen: true })).toBeNull();
    expect(themeCouponDisplay({ coupon, visibleThemeKey: "navidad", activeCode: "NAVIDAD10", seen: false })).toBeNull();
  });

  it("con otro cupón activado (de otra fecha), ofrece el de hoy", () => {
    expect(themeCouponDisplay({ coupon, visibleThemeKey: "navidad", activeCode: "OTRO", seen: false })).toBe("popup");
  });

  it("sin cupón, o con la tienda vista con otra fecha (vista previa), nada", () => {
    expect(themeCouponDisplay({ coupon: null, visibleThemeKey: "navidad", activeCode: null, seen: false })).toBeNull();
    expect(themeCouponDisplay({ coupon, visibleThemeKey: "ano-nuevo", activeCode: null, seen: false })).toBeNull();
    expect(themeCouponDisplay({ coupon, visibleThemeKey: null, activeCode: null, seen: false })).toBeNull();
  });
});

describe("textos del cartel", () => {
  it("título y versión corta según el tipo", () => {
    expect(themeCouponHeadline({ kind: "percent", value: 10 })).toBe("10% OFF en tu compra");
    expect(themeCouponHeadline({ kind: "fixed", value: 5000 })).toBe("$ 5.000 OFF en tu compra");
    expect(themeCouponHeadline({ kind: "free_shipping", value: null })).toBe("Envío gratis en tu compra");
    expect(themeCouponShort({ kind: "percent", value: 15 })).toBe("15% OFF");
  });

  it("condiciones: 1 pago siempre, mínimo y fecha si hay", () => {
    expect(themeCouponConditions({ kind: "percent", minPurchase: null, endsOn: null })).toEqual(["Pagando en 1 pago"]);
    expect(themeCouponConditions({ kind: "percent", minPurchase: 30000, endsOn: "2026-12-25" })).toEqual([
      "Pagando en 1 pago",
      "En compras desde $ 30.000",
      "Válido hasta el 25/12",
    ]);
    expect(themeCouponConditions({ kind: "free_shipping", minPurchase: null, endsOn: null })[0]).toBe(
      "Con envío a domicilio, pagando en 1 pago",
    );
  });
});

describe("themeCouponHiddenOn", () => {
  it("va en toda la tienda menos en finalizar compra y en la página del pedido", () => {
    expect(themeCouponHiddenOn("/")).toBe(false);
    expect(themeCouponHiddenOn("/productos/mantel")).toBe(false);
    expect(themeCouponHiddenOn("/categorias/cocina")).toBe(false);
    expect(themeCouponHiddenOn("/finalizar-compra")).toBe(true);
    expect(themeCouponHiddenOn("/pedido/abc")).toBe(true);
    expect(themeCouponHiddenOn("/pedidos-especiales")).toBe(false);
    expect(themeCouponHiddenOn(null)).toBe(false);
  });
});

describe("lo guardado en el navegador", () => {
  it("acepta solo códigos válidos", () => {
    expect(parseActiveCouponCode("navidad10")).toBe("NAVIDAD10");
    expect(parseActiveCouponCode("")).toBeNull();
    expect(parseActiveCouponCode(null)).toBeNull();
    expect(parseActiveCouponCode("<script>")).toBeNull();
  });

  it("la marca de 'ya lo vio' es por fecha y cupón", () => {
    expect(popupSeenStorageKey(coupon)).toBe("hd_cartel_navidad_NAVIDAD10");
  });
});
