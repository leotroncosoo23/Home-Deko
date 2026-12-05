"use server";

import { refresh, updateTag } from "next/cache";
import { isDeveloper, requireAdmin } from "@/lib/auth";
import { argentinaLocalToIso } from "@/lib/launch";
import { STORE_PRODUCTS_TAG } from "@/lib/store-cache";
import { mapStoreSettings, STORE_SETTINGS_COLUMNS, STORE_SETTINGS_TAG } from "@/lib/store-settings";
import type { TablesUpdate } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { missingForLaunch, SETTINGS_FIELDS, validateSettings, type SettingsInput } from "./schema";
import type { ActionResult } from "./types";

/**
 * Server Actions de Configuración.
 *
 * Reglas para TODAS:
 *   1. Arrancan con requireAdmin() (rol leído de la base en el momento).
 *   2. No confían en el navegador: vuelven a validar todo acá.
 *   3. updateTag(STORE_SETTINGS_TAG): borra la configuración cacheada, así
 *      la página "Muy pronto", el pie y las páginas legales muestran el
 *      dato nuevo en el próximo pedido.
 *   4. refresh(): vuelve a pedir la página del panel con los datos nuevos.
 * Por debajo, el RLS solo deja editar a los admins.
 */

const GENERIC_ERROR = "No se pudo guardar. Intentá de nuevo en unos segundos.";

/**
 * Actualiza la única fila de store_settings.
 * El filtro "id no es null" es solo para que el UPDATE tenga un WHERE
 * (la tabla tiene una sola fila, garantizado por la base).
 */
async function updateSettings(values: TablesUpdate<"store_settings">): Promise<ActionResult> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("store_settings")
    .update(values)
    .not("id", "is", null)
    .select("id");

  // 0 filas = el RLS no lo dejó (no debería pasar: ya pasó requireAdmin).
  if (error || data.length === 0) return { ok: false, error: GENERIC_ERROR };

  updateTag(STORE_SETTINGS_TAG);
  // Precios (descuento general, recargo, cuotas): el catálogo, el inicio y
  // los productos también se vuelven a armar con el dato nuevo.
  updateTag(STORE_PRODUCTS_TAG);
  refresh();
  return { ok: true };
}

/** La fila guardada en la base, en el momento (sin caché). */
async function readSavedSettings() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("store_settings").select(STORE_SETTINGS_COLUMNS).single();
  return error || !data ? null : mapStoreSettings(data);
}

/**
 * Lanzamiento (tarjeta "Lanzamiento", SOLO el desarrollador):
 *   - setStoreLaunchedNow(true):  abre la tienda ahora (y borra la fecha programada).
 *   - setStoreLaunchedNow(false): vuelve al modo construcción (y borra la fecha).
 *   - scheduleStoreLaunch("2026-12-06T10:00"): se abre sola a esa hora (Argentina).
 *   - scheduleStoreLaunch(null): quita la fecha programada.
 * Para ABRIR o PROGRAMAR revisa los datos GUARDADOS: si falta alguno
 * obligatorio, no lo hace y dice cuáles. Cerrar se puede siempre.
 * La base vuelve a exigir is_developer() (set_store_launch).
 */
export async function setStoreLaunchedNow(launched: unknown): Promise<ActionResult> {
  await requireAdmin();
  if (typeof launched !== "boolean") return { ok: false, error: "Valor inválido." };
  if (!(await isDeveloper())) return { ok: false, error: NO_PERMISSION };
  if (launched) {
    const blocked = await missingForLaunchError();
    if (blocked) return { ok: false, error: blocked };
  }
  return setLaunch(launched, null);
}

export async function scheduleStoreLaunch(localDateTime: unknown): Promise<ActionResult> {
  await requireAdmin();
  if (!(await isDeveloper())) return { ok: false, error: NO_PERMISSION };
  if (localDateTime === null) return setLaunch(false, null);

  const iso = typeof localDateTime === "string" ? argentinaLocalToIso(localDateTime) : null;
  if (!iso) return { ok: false, error: "Elegí la fecha y la hora." };
  if (Date.parse(iso) <= Date.now() + 60_000) {
    return { ok: false, error: "Elegí una fecha y hora que todavía no pasó (o usá «Mostrar la tienda ahora»)." };
  }
  const blocked = await missingForLaunchError();
  if (blocked) return { ok: false, error: blocked };
  return setLaunch(false, iso);
}

const NO_PERMISSION = "Solo el desarrollador puede lanzar o cerrar la tienda.";

/** Los datos obligatorios GUARDADOS que faltan para abrir, en un mensaje (o null). */
async function missingForLaunchError(): Promise<string | null> {
  const saved = await readSavedSettings();
  if (!saved) return GENERIC_ERROR;
  const missing = missingForLaunch(saved);
  return missing.length > 0
    ? `Para lanzar la tienda falta completar: ${missing.map((m) => m.label).join(", ")}.`
    : null;
}

async function setLaunch(launched: boolean, launchAtIso: string | null): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_store_launch", {
    p_launched: launched,
    // null = sin fecha programada (la función lo acepta; los tipos generados no marcan los parámetros nulos).
    p_launch_at: launchAtIso as string,
  });
  if (error) {
    console.error("[config] set_store_launch", error.code, error.message);
    return { ok: false, error: error.code === "42501" ? NO_PERMISSION : GENERIC_ERROR };
  }
  updateTag(STORE_SETTINGS_TAG);
  updateTag(STORE_PRODUCTS_TAG);
  refresh();
  return { ok: true };
}

/** Guarda redes, envío, local, datos del comercio y precios. */
export async function saveStoreSettings(formData: FormData): Promise<ActionResult> {
  await requireAdmin();

  const input = Object.fromEntries(
    SETTINGS_FIELDS.map((field) => [field, String(formData.get(field) ?? "")]),
  ) as SettingsInput;

  // Con la tienda lanzada (o con la apertura programada), los datos
  // obligatorios no se pueden borrar.
  const saved = await readSavedSettings();
  if (!saved) return { ok: false, error: GENERIC_ERROR };
  const result = validateSettings(input, { isLaunched: saved.isLaunched || saved.launchAt !== null });
  if (!result.ok) {
    return { ok: false, error: "Revisá los datos marcados.", fieldErrors: result.fieldErrors };
  }

  const v = result.data;
  return updateSettings({
    whatsapp: v.whatsapp,
    instagram: v.instagram,
    tiktok: v.tiktok,
    shipping_cost: v.shippingCost,
    free_shipping_enabled: v.freeShippingEnabled,
    free_shipping_min: v.freeShippingMin,
    dispatch_time: v.dispatchTime,
    store_address: v.storeAddress,
    store_hours: v.storeHours,
    exchange_days: v.exchangeDays,
    business_name: v.businessName,
    cuit: v.cuit,
    contact_email: v.contactEmail,
    show_price_without_taxes: v.showPriceWithoutTaxes,
    national_tax_percent: v.nationalTaxPercent,
    list_surcharge_percent: v.listSurchargePercent,
    installments_enabled: v.installmentsEnabled,
    installments_max: v.installmentsMax,
    global_discount_enabled: v.globalDiscountEnabled,
    global_discount_percent: v.globalDiscountPercent,
    global_discount_label: v.globalDiscountLabel,
    global_discount_starts_on: v.globalDiscountStartsOn,
    global_discount_ends_on: v.globalDiscountEndsOn,
    coupons_during_global_discount: v.couponsDuringGlobalDiscount,
  });
}
