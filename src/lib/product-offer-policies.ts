import { shippingCostFor, type ShippingSettings } from "./shipping";

/**
 * ENVÍO Y DEVOLUCIONES PARA GOOGLE (datos estructurados del producto, no se
 * ven en la página). Van dentro de "offers" en ProductJsonLd
 * (src/app/(tienda)/productos/[slug]/page.tsx).
 *
 * Tienen que decir lo mismo que la tienda: si cambia /cambios-y-devoluciones
 * (src/content/informacion.ts), cambiar también esto.
 *
 * La marca y el código (GTIN) no se informan a propósito: no los tenemos, y
 * los códigos de barras del panel (prefijo 200) son de uso interno, no GTIN.
 *
 * Función pura: src/lib/product-offer-policies.test.ts.
 */

/** Derecho de arrepentimiento: días corridos desde que se recibe el producto (es ley). */
const WITHDRAWAL_DAYS = 10;

/**
 * `price`: lo que cuesta comprar UNA unidad (contado). Si las variantes tienen
 * precios distintos, el menor: así nunca se promete un envío gratis de más.
 */
export function offerPolicies(price: number, shipping: ShippingSettings) {
  return {
    shippingDetails: {
      "@type": "OfferShippingDetails",
      shippingRate: {
        "@type": "MonetaryAmount",
        value: shippingCostFor("shipping", price, shipping).toFixed(2),
        currency: "ARS",
      },
      shippingDestination: { "@type": "DefinedRegion", addressCountry: "AR" },
    },
    // El arrepentimiento, no los "cambios por gusto": en esos el envío lo paga el cliente.
    hasMerchantReturnPolicy: {
      "@type": "MerchantReturnPolicy",
      applicableCountry: "AR",
      returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
      merchantReturnDays: WITHDRAWAL_DAYS,
      returnMethod: "https://schema.org/ReturnByMail",
      returnFees: "https://schema.org/FreeReturn",
    },
  };
}
