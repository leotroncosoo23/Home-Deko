import { mpMaxInstallments, type PaymentPlan } from "./routing";

/**
 * Partes de la preferencia de Mercado Pago que salen del pedido GUARDADO
 * (create_order). Funciones puras, para poder probar que lo que se manda a
 * Mercado Pago suma exactamente orders.total (src/lib/payments/amounts.test.ts).
 */

export type PreferenceItem = {
  id: string;
  title: string;
  description?: string;
  quantity: number;
  unit_price: number;
};

export type SavedOrder = {
  orderNumber: number;
  total: number;
  shippingCost: number;
  discountTotal: number;
  couponCode: string | null;
};

export type SavedItem = {
  id: string;
  productName: string;
  variantLabel: string | null;
  unitPrice: number;
  quantity: number;
};

/**
 * Ítems de la preferencia.
 *
 * Con cupón: Mercado Pago no acepta precios negativos (no hay un ítem
 * "descuento"), así que va UN solo ítem por el total del pedido. Así lo
 * cobrado coincide exacto con orders.total, que es lo que controla el
 * webhook (apply_order_payment). Sin cupón, un ítem por producto + envío
 * (unit_price = el precio guardado: contado con descuento, o lista en cuotas).
 */
export function preferenceItems(order: SavedOrder, items: SavedItem[]): PreferenceItem[] {
  if (order.discountTotal > 0) {
    return [
      {
        id: "pedido",
        title: `Compra en Home Deko · Pedido #${order.orderNumber}`,
        description: `Incluye el cupón ${order.couponCode ?? ""}`.trim(),
        quantity: 1,
        unit_price: order.total,
      },
    ];
  }
  return [
    ...items.map((i) => ({
      id: i.id,
      title: (i.variantLabel ? `${i.productName} (${i.variantLabel})` : i.productName).slice(0, 250),
      quantity: i.quantity,
      unit_price: i.unitPrice,
    })),
    ...(order.shippingCost > 0
      ? [{ id: "envio", title: "Envío a domicilio", quantity: 1, unit_price: order.shippingCost }]
      : []),
  ];
}

/** Suma de los ítems en centavos (para comparar con orders.total sin errores de decimales). */
export function preferenceItemsTotal(items: PreferenceItem[]): number {
  const cents = items.reduce((sum, i) => sum + Math.round(i.unit_price * 100) * i.quantity, 0);
  return cents / 100;
}

/**
 * payment_methods de la preferencia:
 *   - sin efectivo (Rapipago, Pago Fácil): quedan pendientes días y agrandan
 *     el riesgo de vender dos veces la última unidad;
 *   - installments = máximo de cuotas que Mercado Pago deja elegir: 1 en
 *     "1 pago" (nadie paga en cuotas al precio de contado); en cuotas, las
 *     elegidas (respaldo de Getnet), y ya marcadas por defecto.
 */
export function preferencePaymentMethods(plan: PaymentPlan, installments: number | null) {
  const max = mpMaxInstallments(plan, installments);
  return {
    excluded_payment_types: [{ id: "ticket" }, { id: "atm" }],
    installments: max,
    default_installments: max,
  };
}
