import { describe, expect, it } from "vitest";
import { withGlobalDiscount } from "@/lib/global-discount";
import { cartTotals, planTotal, type PricingSettings } from "@/lib/pricing";
import { buildIntentBody } from "./getnet";
import { preferenceItems, preferenceItemsTotal, preferencePaymentMethods, type SavedItem } from "./mp-preference";
import { buildPaymentRequestBody } from "./nave";

/**
 * MISMO MONTO en todos lados: el carrito (cartTotals), lo que guarda
 * create_order (mismos números que supabase/tests/descuento_general.sql) y lo
 * que se manda a Mercado Pago (suma de la preferencia), a Getnet (amount en
 * centavos) o a Naranja X (amount en texto con 2 decimales).
 *
 *   A: 38.000 sin oferta, 1 unidad
 *   B: 10.000 con oferta del 10 %, 2 unidades
 *   Descuento general 20 % · recargo 24 % · cuotas hasta 6 · envío 20.000
 *
 *   1 pago:  A 30.400 (general) + B 8.000 × 2 (general > oferta) = 46.400 (+ envío 66.400)
 *   Cuotas:  lista sin cambios: 47.120 + 12.400 × 2 = 71.920 (+ envío 91.920)
 */

const S: PricingSettings = { listSurchargePercent: 24, installmentsEnabled: true, installmentsMax: 6 };
const SHIPPING = 20000;
const GENERAL = 20;

const products = [
  { id: "a", price: 38000, offer: 38000, qty: 1 },
  { id: "b", price: 10000, offer: 9000, qty: 2 },
];

// Lo que devuelve store_variants (final_price = el mayor descuento) → carrito
const lines = products.map((p) => ({
  price: p.price,
  finalPrice: withGlobalDiscount({ price: p.price, finalPrice: p.offer }, GENERAL).finalPrice,
  qty: p.qty,
}));

/** Lo que guardaría create_order en order_items para esa forma de pago. */
function savedItems(plan: "single" | "installments"): SavedItem[] {
  const listUnit = (price: number) => cartTotals([{ price, finalPrice: price, qty: 1 }], S).lista;
  return lines.map((l, i) => ({
    id: products[i].id,
    productName: `prueba-${products[i].id}`,
    variantLabel: null,
    unitPrice: plan === "installments" ? listUnit(l.price) : l.finalPrice,
    quantity: l.qty,
  }));
}

const getnetAmount = (total: number) =>
  buildIntentBody({
    orderReference: "HD-1001",
    total,
    customer: { name: "prueba Cliente", email: "prueba@example.com", dni: "30123456" },
    billing: { street: "prueba", number: "1", postalCode: "9203" },
  }).payment.amount;

describe("1 pago con descuento general (Mercado Pago)", () => {
  const totals = cartTotals(lines, S, SHIPPING);

  it("el carrito da el precio con el mayor descuento", () => {
    expect(lines.map((l) => l.finalPrice)).toEqual([30400, 8000]);
    expect(totals.contado).toBe(66400);
  });

  it("la preferencia suma exactamente lo mismo (ítems + envío)", () => {
    const items = preferenceItems(
      { orderNumber: 1001, total: totals.contado, shippingCost: SHIPPING, discountTotal: 0, couponCode: null },
      savedItems("single"),
    );
    expect(preferenceItemsTotal(items)).toBe(66400);
    expect(items.at(-1)).toMatchObject({ id: "envio", unit_price: SHIPPING });
  });

  it("y limita a 1 cuota, sin efectivo", () => {
    expect(preferencePaymentMethods("single", null)).toEqual({
      excluded_payment_types: [{ id: "ticket" }, { id: "atm" }],
      installments: 1,
      default_installments: 1,
    });
  });
});

describe("cuotas (Getnet, o Mercado Pago de respaldo)", () => {
  const totals = cartTotals(lines, S, SHIPPING);
  const total = planTotal(totals, "installments");

  it("la lista no cambia con el descuento general", () => {
    expect(total).toBe(91920);
  });

  it("Getnet recibe el mismo total, en centavos", () => {
    expect(getnetAmount(total)).toBe(9192000);
  });

  it("el respaldo de Mercado Pago suma lo mismo y deja elegir hasta las cuotas elegidas", () => {
    const items = preferenceItems(
      { orderNumber: 1002, total, shippingCost: SHIPPING, discountTotal: 0, couponCode: null },
      savedItems("installments"),
    );
    expect(preferenceItemsTotal(items)).toBe(91920);
    expect(preferencePaymentMethods("installments", 6)).toMatchObject({ installments: 6, default_installments: 6 });
  });
});

describe("Naranja X (1 pago o cuotas): el mismo total, en texto con 2 decimales", () => {
  const totals = cartTotals(lines, S, SHIPPING);
  const naveBody = (total: number, plan: "single" | "installments") =>
    buildPaymentRequestBody(
      {
        orderId: "00000000-0000-4000-8000-000000001004",
        total,
        items: preferenceItems(
          { orderNumber: 1004, total, shippingCost: SHIPPING, discountTotal: 0, couponCode: null },
          savedItems(plan),
        ),
        customer: { name: "prueba Cliente", email: "prueba@example.com", phone: "2945123456" },
        callbackUrl: "https://www.homedekotrevelin.com/pedido/x?t=y",
        notificationUrl: "https://www.homedekotrevelin.com/api/nave/webhook?pedido=x&clave=y",
        durationS: 7200,
      },
      "prueba-pos",
    );
  const productsSum = (body: ReturnType<typeof naveBody>) =>
    body.transactions[0].products.reduce((s, p) => s + Math.round(Number(p.unit_price.value) * 100) * p.quantity, 0) /
    100;

  it("1 pago: 66.400 (con el descuento general)", () => {
    const body = naveBody(totals.contado, "single");
    expect(body.transactions[0].amount.value).toBe("66400.00");
    expect(productsSum(body)).toBe(66400);
  });

  it("cuotas: 91.920 (precio de lista)", () => {
    const body = naveBody(planTotal(totals, "installments"), "installments");
    expect(body.transactions[0].amount.value).toBe("91920.00");
    expect(productsSum(body)).toBe(91920);
  });
});

describe("con cupón: un solo ítem por el total guardado", () => {
  it("la preferencia es exactamente orders.total", () => {
    // Cupón (permitido) del 10 % sobre el precio con descuento general: 46.400 × 0,9 = 41.760 → −4.640
    const items = preferenceItems(
      { orderNumber: 1003, total: 41760, shippingCost: 0, discountTotal: 4640, couponCode: "PRUEBA-DG" },
      savedItems("single"),
    );
    expect(items).toHaveLength(1);
    expect(preferenceItemsTotal(items)).toBe(41760);
    expect(items[0].description).toBe("Incluye el cupón PRUEBA-DG");
  });
});
