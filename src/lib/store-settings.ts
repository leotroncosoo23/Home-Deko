import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { NOMBRE_COMERCIO, SITIO, type DatosComercio } from "@/content/legales";
import { formatCuit, formatPrice, formatWhatsApp } from "@/lib/format";
import {
  activeGlobalDiscount,
  parseDiscountPreview,
  secondsUntilGlobalDiscountChange,
  type ActiveGlobalDiscount,
  type GlobalDiscountSettings,
} from "@/lib/global-discount";
import { isStoreOpen, secondsUntilLaunch } from "@/lib/launch";
import { paymentAvailability, paymentMethodsSentence, processorNames } from "@/lib/payments/config";
import { providerFor } from "@/lib/payments/routing";
import { INSTALLMENT_OPTIONS, type InstallmentCount, parsePricingPreview, type PricingSettings } from "@/lib/pricing";
import type { ShippingSettings } from "@/lib/shipping";
import { createPublicClient } from "@/lib/supabase/public";

/**
 * CONFIGURACIÓN DE LA TIENDA (tabla store_settings, una sola fila).
 * Se edita en el panel: /admin/configuracion.
 *
 * Cómo se mantiene rápida:
 *   - getStoreSettings() está cacheada ("use cache"): la página "Muy pronto",
 *     el pie y las páginas legales siguen siendo estáticas.
 *   - Al guardar en el panel, la Server Action llama a
 *     updateTag(STORE_SETTINGS_TAG) y el próximo pedido ya ve el dato nuevo.
 *
 * El proxy (src/proxy.ts) NO usa esta función: consulta is_launched directo
 * en cada pedido de un visitante (en el proxy no hay caché de Next).
 */

export const STORE_SETTINGS_TAG = "store-settings";

/** Columnas que se pueden leer desde la tienda (ver el grant en la migración). */
export const STORE_SETTINGS_COLUMNS =
  "id, is_launched, launch_at, whatsapp, instagram, tiktok, shipping_cost, store_address, store_hours, exchange_days, business_name, cuit, contact_email, dispatch_time, show_price_without_taxes, national_tax_percent, list_surcharge_percent, installments_enabled, installments_max, installments_mp_fallback, nave_single_enabled, nave_installments_enabled, global_discount_enabled, global_discount_percent, global_discount_label, global_discount_starts_on, global_discount_ends_on, coupons_during_global_discount, free_shipping_enabled, free_shipping_min, transfer_enabled, transfer_discount_percent, transfer_reserve_minutes";

export type StoreSettings = {
  id: string;
  /** La tienda está ABIERTA ahora: a mano o porque llegó la fecha programada (src/lib/launch.ts). */
  isLaunched: boolean;
  /** Se abrió a mano ("Mostrar la tienda ahora"). */
  launchedManually: boolean;
  /** Apertura programada (ISO), o null. */
  launchAt: string | null;
  /** Solo dígitos, con código de país (ej.: 5492945123456). "" si no hay. */
  whatsapp: string;
  /** Usuario, sin @. */
  instagram: string;
  tiktok: string;
  shippingCost: number;
  /** Envío gratis desde un monto (Configuración → Envío). Ver src/lib/shipping.ts. */
  freeShippingEnabled: boolean;
  freeShippingMin: number;
  storeAddress: string;
  storeHours: string;
  /** Días para cambios por gusto (sin falla). 0 = no se aceptan. */
  exchangeDays: number;
  /** Nombre o razón social. */
  businessName: string;
  /** 11 dígitos, sin guiones. */
  cuit: string;
  contactEmail: string;
  /** Plazo de despacho de los envíos, texto libre (ej.: "24 a 48 h hábiles"). "" si no se cargó. */
  dispatchTime: string;
  /** Mostrar "Precio sin impuestos nacionales" en la página del producto (apagado por defecto). */
  showPriceWithoutTaxes: boolean;
  /** % de impuestos nacionales para ese cálculo (21 por defecto). */
  nationalTaxPercent: number;
  /** % de recargo para el precio de lista (cuotas). 0 = lista igual a contado. Ver src/lib/pricing.ts. */
  listSurchargePercent: number;
  /** Mostrar "hasta N cuotas sin interés" (apagado por defecto). */
  installmentsEnabled: boolean;
  installmentsMax: InstallmentCount;
  /** "Cobrar las cuotas con Mercado Pago" (solo lo cambia el desarrollador). */
  installmentsMpFallback: boolean;
  /** Naranja X para 1 pago / para cuotas (solo lo cambia el desarrollador). */
  naveSingleEnabled: boolean;
  naveInstallmentsEnabled: boolean;
  /** Transferencia (solo la cambia el desarrollador). Los datos de la cuenta NO están acá: tabla privada transfer_account. */
  transferEnabled: boolean;
  transferDiscountPercent: number;
  transferReserveMinutes: number;
  /** Descuento general (Configuración → Precios). Ver src/lib/global-discount.ts. */
  globalDiscount: GlobalDiscountSettings;
};

type Row = {
  id: string;
  is_launched: boolean;
  launch_at: string | null;
  whatsapp: string;
  instagram: string;
  tiktok: string;
  shipping_cost: number;
  store_address: string;
  store_hours: string;
  exchange_days: number;
  business_name: string;
  cuit: string;
  contact_email: string;
  dispatch_time: string;
  show_price_without_taxes: boolean;
  national_tax_percent: number;
  list_surcharge_percent: number;
  installments_enabled: boolean;
  installments_max: number;
  installments_mp_fallback: boolean;
  nave_single_enabled: boolean;
  nave_installments_enabled: boolean;
  global_discount_enabled: boolean;
  global_discount_percent: number;
  global_discount_label: string;
  global_discount_starts_on: string | null;
  global_discount_ends_on: string | null;
  coupons_during_global_discount: boolean;
  free_shipping_enabled: boolean;
  free_shipping_min: number;
  transfer_enabled: boolean;
  transfer_discount_percent: number;
  transfer_reserve_minutes: number;
};

/** Fila de la base → objeto que usa la app (también lo usa el panel). */
export function mapStoreSettings(row: Row): StoreSettings {
  return {
    id: row.id,
    isLaunched: isStoreOpen(row.is_launched, row.launch_at),
    launchedManually: row.is_launched,
    launchAt: row.launch_at,
    whatsapp: row.whatsapp,
    instagram: row.instagram,
    tiktok: row.tiktok,
    shippingCost: Number(row.shipping_cost),
    freeShippingEnabled: row.free_shipping_enabled,
    freeShippingMin: Number(row.free_shipping_min),
    storeAddress: row.store_address,
    storeHours: row.store_hours,
    exchangeDays: row.exchange_days,
    businessName: row.business_name,
    cuit: row.cuit,
    contactEmail: row.contact_email,
    dispatchTime: row.dispatch_time,
    showPriceWithoutTaxes: row.show_price_without_taxes,
    nationalTaxPercent: Number(row.national_tax_percent),
    listSurchargePercent: Number(row.list_surcharge_percent),
    installmentsEnabled: row.installments_enabled,
    installmentsMax: toInstallmentCount(row.installments_max),
    installmentsMpFallback: row.installments_mp_fallback,
    naveSingleEnabled: row.nave_single_enabled,
    naveInstallmentsEnabled: row.nave_installments_enabled,
    transferEnabled: row.transfer_enabled,
    transferDiscountPercent: Number(row.transfer_discount_percent),
    transferReserveMinutes: Number(row.transfer_reserve_minutes),
    globalDiscount: {
      enabled: row.global_discount_enabled,
      percent: Number(row.global_discount_percent),
      label: row.global_discount_label,
      startsOn: row.global_discount_starts_on,
      endsOn: row.global_discount_ends_on,
      couponsAllowed: row.coupons_during_global_discount,
    },
  };
}

/**
 * La configuración, cacheada hasta que se guarde desde el panel. Con una
 * apertura programada, la caché vence JUSTO a esa hora: "Muy pronto", el pie
 * y la barra de vista previa pasan solos a "abierta".
 */
export async function getStoreSettings(): Promise<StoreSettings> {
  "use cache";
  cacheTag(STORE_SETTINGS_TAG);

  const supabase = createPublicClient();
  const { data, error } = await supabase
    .from("store_settings")
    .select(STORE_SETTINGS_COLUMNS)
    .single();

  // Si falla, error (no se cachea): nunca guardar en caché datos inventados.
  if (error || !data) throw new Error("No se pudo leer la configuración de la tienda.");
  const settings = mapStoreSettings(data);
  const untilLaunch = settings.isLaunched ? null : secondsUntilLaunch(settings.launchAt);
  if (untilLaunch === null) cacheLife("max");
  else cacheLife({ stale: Math.min(60, untilLaunch), revalidate: untilLaunch, expire: untilLaunch });
  return settings;
}

export function toInstallmentCount(n: number): InstallmentCount {
  return INSTALLMENT_OPTIONS.includes(n as InstallmentCount) ? (n as InstallmentCount) : 6;
}

/**
 * Lo que necesita getPrices() (src/lib/pricing.ts).
 *
 * Solo en desarrollo: PRICING_PREVIEW="24,6" en .env.local pisa el recargo y las
 * cuotas para ver la tienda sin tocar la configuración real. En producción se
 * ignora siempre. El cobro (create_order) no depende del recargo: es el precio cargado.
 */
export function pricingFrom(s: StoreSettings): PricingSettings {
  const preview = pricingPreview();
  const transferPercent = s.transferEnabled && s.transferDiscountPercent > 0 ? s.transferDiscountPercent : null;
  if (preview) return { ...preview, transferPercent };
  return {
    listSurchargePercent: s.listSurchargePercent,
    // Las cuotas se anuncian solo si alguien las puede cobrar (Getnet,
    // Mercado Pago con su interruptor o Naranja X): ver src/lib/payments/routing.ts.
    installmentsEnabled: s.installmentsEnabled && providerFor("installments", paymentAvailability(s)) !== null,
    installmentsMax: s.installmentsMax,
    transferPercent,
  };
}

/** PRICING_PREVIEW (solo fuera de producción), o null. */
export function pricingPreview(): PricingSettings | null {
  if (process.env.NODE_ENV === "production") return null;
  return parsePricingPreview(process.env.PRICING_PREVIEW);
}

// ---------------------------------------------------------------------------
// Envío
// ---------------------------------------------------------------------------

/**
 * Lo que necesita shippingCostFor() (src/lib/shipping.ts). Con el envío en
 * $ 0, "envío gratis desde" no tiene sentido: freeFrom queda en null.
 *
 * Solo en desarrollo: FREE_SHIPPING_PREVIEW="80000" en .env.local lo simula
 * para ver la tienda sin tocar la configuración real. Solo cambia lo que se
 * MUESTRA (en local, create_order cobra lo de la base). En producción se ignora.
 */
export function shippingFrom(s: StoreSettings): ShippingSettings {
  const preview = process.env.NODE_ENV === "production" ? NaN : Number(process.env.FREE_SHIPPING_PREVIEW);
  const freeFrom = preview > 0 ? preview : s.freeShippingEnabled ? s.freeShippingMin : null;
  return { cost: s.shippingCost, freeFrom: s.shippingCost > 0 ? freeFrom : null };
}

/** "$ 80.000" si hay envío gratis desde un monto, o null. */
export function freeShippingFromText(s: StoreSettings): string | null {
  const { freeFrom } = shippingFrom(s);
  return freeFrom === null ? null : formatPrice(freeFrom);
}

// ---------------------------------------------------------------------------
// Descuento general
// ---------------------------------------------------------------------------

/**
 * El descuento general vigente hoy, o null.
 *
 * Solo en desarrollo: DISCOUNT_PREVIEW="20,BLACK FRIDAY" en .env.local lo
 * simula para ver la tienda sin tocar la configuración real. Ojo: la vista
 * previa solo cambia lo que se MUESTRA (en local, create_order cobra lo de la
 * base). En producción se ignora siempre.
 */
export function globalDiscountFrom(s: StoreSettings, today?: string): ActiveGlobalDiscount | null {
  return discountPreview() ?? activeGlobalDiscount(s.globalDiscount, today);
}

/** DISCOUNT_PREVIEW (solo fuera de producción), o null. */
export function discountPreview(): ActiveGlobalDiscount | null {
  if (process.env.NODE_ENV === "production") return null;
  return parseDiscountPreview(process.env.DISCOUNT_PREVIEW);
}

/** Lo más que se cachea un dato con precios (una hora: las ofertas con fecha). */
const PRICE_CACHE_MAX_S = 60 * 60;

/**
 * Duración de la caché de lo que muestra PRECIOS (catálogo, inicio, producto),
 * para usar con cacheLife() dentro de una función "use cache": como siempre,
 * una hora (las ofertas con fecha empiezan y terminan solas), pero si el
 * descuento general empieza o termina antes, vence justo a esa medianoche.
 */
export async function priceCacheLife(): Promise<{ stale: number; revalidate: number; expire: number }> {
  const s = await getStoreSettings();
  const seconds = Math.min(PRICE_CACHE_MAX_S, secondsUntilGlobalDiscountChange(s.globalDiscount) ?? PRICE_CACHE_MAX_S);
  // revalidate = expire: al llegar la hora no se sirve la versión vieja ni una vez.
  return { stale: Math.min(300, seconds), revalidate: seconds, expire: seconds };
}

// ---------------------------------------------------------------------------
// Para mostrar
// ---------------------------------------------------------------------------

const FALTA = "[COMPLETAR]";

/**
 * Datos del comercio para el pie y las páginas legales. Lo que todavía no
 * se cargó en el panel sale como "[COMPLETAR]" (se ve resaltado).
 */
export function datosComercio(s: StoreSettings): DatosComercio {
  return {
    nombre: NOMBRE_COMERCIO,
    razonSocial: s.businessName || FALTA,
    cuit: s.cuit ? formatCuit(s.cuit) : FALTA,
    direccion: s.storeAddress || FALTA,
    sitio: SITIO,
    email: s.contactEmail || FALTA,
    horarios: s.storeHours || FALTA,
    cambiosDias: s.exchangeDays,
    // "$ 20.000" en vez de "$ 20.000,00" (en un texto se lee mejor sin centavos)
    envioDomicilio: formatPrice(s.shippingCost),
    envioGratisDesde: freeShippingFromText(s),
    // Opcional (no es un dato legal obligatorio): vacío = la frase no aparece.
    despacho: s.dispatchTime.trim(),
    // Quién procesa los pagos: los medios que la tienda usa hoy ("Mercado Pago o Getnet"…).
    procesador: processorNames(paymentAvailability(s)),
    transferencia: s.transferEnabled ? { descuento: s.transferDiscountPercent } : null,
  };
}

/**
 * Datos para las PÁGINAS DE INFORMACIÓN (Cómo comprar, Envíos, Contacto…).
 * A diferencia de datosComercio(), lo que falta llega como null y esa parte
 * de la página se omite: los clientes nunca ven "[COMPLETAR]".
 * Los textos están en src/content/informacion.ts.
 */
export type DatosTienda = {
  /** "$ 20.000", o null si el envío es gratis (costo 0). */
  envio: string | null;
  /** "$ 80.000" si hay envío gratis desde un monto, o null. */
  envioGratisDesde: string | null;
  despacho: string | null;
  direccion: string | null;
  horarios: string | null;
  /** Días para cambios por gusto. 0 = no se aceptan. */
  cambiosDias: number;
  email: string | null;
  whatsapp: { numero: string; href: string } | null;
  instagram: { usuario: string; href: string } | null;
  tiktok: { usuario: string; href: string } | null;
  /** Quién procesa los pagos: "Mercado Pago", "Mercado Pago o Getnet", "Mercado Pago, Getnet o Naranja X"… */
  procesador: string;
  /** Transferencia con su % de descuento (0 = sin descuento), o null si no se ofrece. */
  transferencia: { descuento: number } | null;
  /** Frase sobre 1 pago y cuotas (paymentMethodsSentence()). */
  cuotas: string;
};

export function datosTienda(s: StoreSettings, mensajeWhatsApp?: string): DatosTienda {
  const whatsapp = whatsappLink(s, mensajeWhatsApp);
  return {
    envio: s.shippingCost > 0 ? formatPrice(s.shippingCost) : null,
    envioGratisDesde: freeShippingFromText(s),
    despacho: s.dispatchTime.trim() || null,
    direccion: s.storeAddress.trim() || null,
    horarios: s.storeHours.trim() || null,
    cambiosDias: s.exchangeDays,
    procesador: processorNames(paymentAvailability(s)),
    transferencia: s.transferEnabled ? { descuento: s.transferDiscountPercent } : null,
    cuotas: paymentMethodsSentence(),
    email: s.contactEmail.trim() || null,
    whatsapp: whatsapp ? { numero: formatWhatsApp(s.whatsapp), href: whatsapp } : null,
    instagram: s.instagram
      ? { usuario: `@${s.instagram}`, href: `https://www.instagram.com/${s.instagram}/` }
      : null,
    tiktok: s.tiktok ? { usuario: `@${s.tiktok}`, href: `https://www.tiktok.com/@${s.tiktok}` } : null,
  };
}

export type RedSocial = {
  red: "instagram" | "tiktok" | "whatsapp";
  /** Nombre para mostrar y para el lector de pantalla. */
  label: string;
  href: string;
};

/** Mensaje que aparece ya escrito al abrir el WhatsApp de la tienda. */
export const WHATSAPP_MENSAJE = "Hola Home Deko, quería hacer una consulta.";

/**
 * Link para abrir el chat con la tienda con un mensaje ya escrito, o null
 * si todavía no cargaron el número en Configuración.
 */
export function whatsappLink(s: StoreSettings, mensaje: string = WHATSAPP_MENSAJE): string | null {
  if (!s.whatsapp) return null;
  return `https://wa.me/${s.whatsapp}?text=${encodeURIComponent(mensaje)}`;
}

// ---------------------------------------------------------------------------
// Pedidos: datos que pueden faltar (razón social, CUIT y email se cargan
// antes del lanzamiento). Nada de pedidos falla si están vacíos.
// ---------------------------------------------------------------------------

/** Email de los dueños para los avisos de pedidos nuevos, o null si no está cargado. */
export function ownersEmail(s: StoreSettings): string | null {
  return s.contactEmail.trim() || null;
}

/** Remitente del rótulo de envío. Lo que no está cargado, simplemente no aparece. */
export type LabelSender = { name: string; lines: string[] };

export function senderForLabel(s: StoreSettings): LabelSender {
  const lines: string[] = [];
  if (s.businessName.trim() && s.businessName.trim() !== NOMBRE_COMERCIO) lines.push(s.businessName.trim());
  if (s.storeAddress.trim()) lines.push(s.storeAddress.trim());
  if (s.whatsapp) lines.push(`WhatsApp: ${formatWhatsApp(s.whatsapp)}`);
  return { name: NOMBRE_COMERCIO, lines };
}

/** Links a las redes cargadas (las vacías no aparecen). */
export function redesSociales(s: StoreSettings): RedSocial[] {
  const redes: RedSocial[] = [];
  if (s.instagram) {
    redes.push({ red: "instagram", label: "Instagram", href: `https://www.instagram.com/${s.instagram}/` });
  }
  if (s.tiktok) {
    redes.push({ red: "tiktok", label: "TikTok", href: `https://www.tiktok.com/@${s.tiktok}` });
  }
  const whatsapp = whatsappLink(s);
  if (whatsapp) redes.push({ red: "whatsapp", label: "WhatsApp", href: whatsapp });
  return redes;
}
