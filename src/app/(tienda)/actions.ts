"use server";

import { cookies } from "next/headers";
import { refresh } from "next/cache";
import { z } from "zod";
import { CART_MAX_ITEMS, CART_MAX_QTY, type CartData, type CartLine } from "@/lib/cart";
import { getPrices } from "@/lib/pricing";
import type { BannerView } from "@/lib/banners";
import { isSeasonalThemeKey } from "@/lib/seasonal-themes";
import { getThemeBanners, getThemeCoupon, previewVariantPrice } from "@/lib/store-data";
import type { CouponQuote } from "@/lib/coupons";
import { parseActiveCouponCode, type ActiveCouponQuote } from "@/lib/theme-coupon";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStoreSettings, globalDiscountFrom, pricingFrom, shippingFrom } from "@/lib/store-settings";
import { publicImageUrl } from "@/lib/storage";
import { CUSTOMER_VIEW_COOKIE, CUSTOMER_VIEW_VALUE } from "@/lib/store-viewer";
import { createClient } from "@/lib/supabase/server";

/**
 * "Ver como cliente" (barra de admin de la tienda): guarda o borra la
 * cookie de preferencia y vuelve a pedir la página.
 *
 * No hace falta verificar el rol: la cookie solo puede OCULTAR cosas
 * (borradores y avisos para los dueños). Que un cliente vea un borrador lo
 * impide la base, con o sin esta cookie.
 */
export async function setCustomerView(on: boolean): Promise<void> {
  if (typeof on !== "boolean") return;
  const cookieStore = await cookies();

  if (on) {
    cookieStore.set(CUSTOMER_VIEW_COOKIE, CUSTOMER_VIEW_VALUE, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      // Sin maxAge: dura hasta cerrar el navegador (así no queda "pegada").
    });
  } else {
    cookieStore.delete(CUSTOMER_VIEW_COOKIE);
  }
  refresh();
}

// ---------------------------------------------------------------------------
// Carrito
// ---------------------------------------------------------------------------

const cartItemsSchema = z
  .array(z.object({ variantId: z.uuid(), qty: z.number().int().min(1).max(CART_MAX_QTY) }))
  .max(CART_MAX_ITEMS);

/**
 * Arma el carrito con los datos REALES del momento: nombre, foto, variante,
 * precio (de la vista store_variants, con el descuento vigente) y stock.
 *
 * Del navegador solo se usa qué variante y cuántas. Se consulta con la
 * sesión de quien mira: un visitante solo ve productos publicados y
 * visibles (RLS + store_products); un admin, también sus borradores.
 *
 * Por cada línea devuelve si está bien, si hubo que bajar la cantidad
 * (bajó el stock) o si ya no está disponible.
 */
export async function getCartLines(input: unknown): Promise<CartData> {
  const parsed = cartItemsSchema.safeParse(input);
  if (!parsed.success) throw new Error("El carrito no tiene un formato válido.");

  // Si la misma variante vino dos veces, se suman.
  const wanted = new Map<string, number>();
  for (const i of parsed.data) wanted.set(i.variantId, Math.min(CART_MAX_QTY, (wanted.get(i.variantId) ?? 0) + i.qty));
  const ids = [...wanted.keys()];

  const settingsPromise = getStoreSettings();
  if (ids.length === 0) {
    const s = await settingsPromise;
    return {
      lines: [],
      shippingCost: s.shippingCost,
      freeShippingFrom: shippingFrom(s).freeFrom,
      pricing: pricingFrom(s),
      globalDiscount: globalDiscountFrom(s),
    };
  }

  const supabase = await createClient();
  const [variants, links] = await Promise.all([
    supabase
      .from("store_variants")
      .select("variant_id, product_id, price, final_price, stock, discount_source, discount_label")
      .in("variant_id", ids),
    supabase
      .from("variant_option_values")
      .select("variant_id, option_value_id, product_option_values(value, position, product_options(position))")
      .in("variant_id", ids),
  ]);
  if (variants.error || links.error) throw new Error("No se pudo leer el carrito.");

  const productIds = [...new Set(variants.data.flatMap((v) => (v.product_id ? [v.product_id] : [])))];
  const valueIds = links.data.map((l) => l.option_value_id);
  const [products, photos, settings] = await Promise.all([
    productIds.length
      ? supabase.from("store_products").select("id, name, slug, primary_image_path").in("id", productIds)
      : Promise.resolve({ data: [], error: null }),
    // Fotos de cada color: si elegiste "Rojo", el carrito muestra la foto roja.
    valueIds.length
      ? supabase
          .from("product_images")
          .select("storage_path, option_value_id")
          .in("option_value_id", valueIds)
          .order("is_primary", { ascending: false })
          .order("position")
      : Promise.resolve({ data: [], error: null }),
    settingsPromise,
  ]);
  if (products.error || photos.error) throw new Error("No se pudo leer el carrito.");

  const pricing = pricingFrom(settings);
  const variantById = new Map(variants.data.map((v) => [v.variant_id, v]));
  const productById = new Map(products.data.map((p) => [p.id, p]));
  const photoByValue = new Map<string, string>();
  for (const ph of photos.data) {
    if (ph.option_value_id && !photoByValue.has(ph.option_value_id)) photoByValue.set(ph.option_value_id, ph.storage_path);
  }

  // Texto de la variante, con las opciones en su orden ("Rojo / 30 cm").
  const valuesByVariant = new Map<string, { id: string; value: string; order: number }[]>();
  for (const l of links.data) {
    const v = l.product_option_values;
    if (!v) continue;
    const list = valuesByVariant.get(l.variant_id) ?? [];
    list.push({ id: l.option_value_id, value: v.value, order: (v.product_options?.position ?? 0) * 1000 + v.position });
    valuesByVariant.set(l.variant_id, list);
  }

  const lines: CartLine[] = ids.map((variantId) => {
    const requested = wanted.get(variantId) ?? 0;
    const v = variantById.get(variantId);
    const p = v?.product_id ? productById.get(v.product_id) : undefined;

    // Ya no se ve en la tienda: no sabemos ni cómo se llamaba.
    if (!v || !p) {
      return {
        variantId,
        status: "unavailable",
        qty: 0,
        name: null,
        slug: null,
        variantLabel: null,
        imageUrl: null,
        unitPrice: 0,
        unitPriceBefore: null,
        discountLabel: null,
        maxQty: 0,
      };
    }

    const values = (valuesByVariant.get(variantId) ?? []).sort((a, b) => a.order - b.order);
    const colorPhoto = values.map((x) => photoByValue.get(x.id)).find(Boolean);
    const imagePath = colorPhoto ?? p.primary_image_path;
    const price = Number(v.price ?? 0);
    // Contado = precio cargado con el mayor descuento vigente (oferta o general)
    // = lo que cobra create_order (final_price de store_variants).
    const shown = previewVariantPrice({
      price,
      finalPrice: Number(v.final_price ?? price),
      discountLabel: v.discount_source === "global" ? v.discount_label : null,
    });
    const prices = getPrices({ price, finalPrice: shown.finalPrice }, pricing);
    const stock = v.stock ?? 0;
    const qty = Math.min(requested, stock);

    return {
      variantId,
      status: stock <= 0 ? "unavailable" : qty < requested ? "adjusted" : "ok",
      qty,
      name: p.name,
      slug: p.slug,
      variantLabel: values.length ? values.map((x) => x.value).join(" / ") : null,
      imageUrl: imagePath ? publicImageUrl(imagePath) : null,
      unitPrice: prices.contado,
      unitPriceBefore: prices.oferta ? prices.contadoSinOferta : null,
      discountLabel: prices.oferta ? shown.discountLabel : null,
      maxQty: stock,
    };
  });

  return {
    lines,
    shippingCost: settings.shippingCost,
    freeShippingFrom: shippingFrom(settings).freeFrom,
    pricing,
    globalDiscount: globalDiscountFrom(settings),
  };
}

/**
 * Banners de una fecha especial para la VISTA PREVIA del inicio (/?tema=…).
 * Son los mismos que la tienda ya deja leer a cualquiera (banners activos):
 * no expone nada nuevo. Una key desconocida → [] (quedan los de siempre).
 */
export async function previewThemeBanners(themeKey: unknown): Promise<BannerView[]> {
  if (!isSeasonalThemeKey(themeKey)) return [];
  return getThemeBanners(themeKey);
}

// ---------------------------------------------------------------------------
// Cupón activado desde el cartel de la fecha especial (carrito)
// ---------------------------------------------------------------------------

const activeCouponSchema = z.object({ code: z.string().max(40), items: cartItemsSchema });

/**
 * Lo que descuenta el cupón ACTIVADO en el cartel, para el carrito. Usa la
 * misma coupon_quote que el checkout y create_order: lo que se ve es lo que
 * se cobra.
 *
 * Solo acepta el cupón que ofrece HOY el cartel (getThemeCoupon): por eso no
 * cuenta para el límite de 10 intentos por minuto (sumar productos no puede
 * bloquear a nadie) y no sirve para probar códigos al azar. Cualquier otro
 * código → "gone" y el carrito lo desactiva.
 *
 * Sin la entrega elegida: se calcula como retiro (los descuentos de
 * productos no dependen de la entrega); el de envío gratis, como envío.
 */
export async function quoteActiveCoupon(input: unknown): Promise<ActiveCouponQuote> {
  const parsed = activeCouponSchema.safeParse(input);
  if (!parsed.success) return { status: "error" };
  const code = parseActiveCouponCode(parsed.data.code);
  if (!code) return { status: "gone", code: parsed.data.code };

  const offered = await getThemeCoupon();
  if (!offered || offered.code !== code) return { status: "gone", code };
  if (parsed.data.items.length === 0) return { status: "error" };

  try {
    const { data, error } = await createAdminClient().rpc("coupon_quote", {
      p: {
        coupon_code: code,
        customer_email: null,
        delivery_method: offered.kind === "free_shipping" ? "shipping" : "pickup",
        items: parsed.data.items.map((i) => ({ variant_id: i.variantId, qty: i.qty })),
      },
    });
    if (error || !data) throw new Error(error?.message ?? "sin datos");

    const quote = data as CouponQuote;
    if (quote.ok) return { status: "ok", code, kind: quote.kind, discount: Number(quote.discount) };
    switch (quote.error) {
      case "minimo":
        return {
          status: "minimum",
          code,
          missing: Number(quote.missing ?? 0),
          minPurchase: Number(quote.min_purchase ?? 0),
        };
      case "sin_efecto":
        return { status: "no_effect", code, kind: offered.kind };
      case "solo_envio":
      case "ya_usado":
      case "total_cero":
        // No pasan sin email ni con estas entregas; si pasaran, que lo explique el checkout.
        return { status: "no_effect", code, kind: offered.kind };
      default:
        // pausado, vencido, agotado, no_existe, no_empezo, descuento_general
        return { status: "gone", code };
    }
  } catch (e) {
    console.error("[cupones] cupón del cartel:", e instanceof Error ? e.message : e);
    return { status: "error" };
  }
}
