"use server";

import { refresh, updateTag } from "next/cache";
import { isDeveloper, requireAdmin } from "@/lib/auth";
import { testMercadoPagoConnection } from "@/lib/mercadopago";
import { testGetnetConnection } from "@/lib/payments/getnet";
import { testNaveConnection } from "@/lib/payments/nave";
import { STORE_PRODUCTS_TAG } from "@/lib/store-cache";
import { STORE_SETTINGS_TAG } from "@/lib/store-settings";
import { createClient } from "@/lib/supabase/server";
import { transferSettingsSchema, type TransferSettingsField } from "@/lib/transfer";

export type ConnectionResult = { ok: true; message: string } | { ok: false; error: string };

const NO_PERMISSION = "No tenés permiso para esta acción.";

/**
 * "Probar conexión" (tarjeta "Pagos", solo desarrollador). No crea pagos ni
 * cobra: Getnet y Naranja X piden un token nuevo; Mercado Pago consulta la cuenta.
 * Nada de credenciales vuelve al navegador: solo "funciona" o el motivo.
 */
export async function testPaymentConnection(provider: unknown): Promise<ConnectionResult> {
  await requireAdmin();
  if (!(await isDeveloper())) return { ok: false, error: NO_PERMISSION };

  if (provider === "mercadopago") {
    const result = await testMercadoPagoConnection();
    if (!result.ok) return { ok: false, error: result.error };
    return {
      ok: true,
      message: result.test
        ? "Conexión con Mercado Pago OK, con credenciales de PRUEBA."
        : "Conexión con Mercado Pago OK (credenciales reales).",
    };
  }
  if (provider === "getnet") {
    const result = await testGetnetConnection();
    return result.ok
      ? { ok: true, message: "Conexión con Getnet OK: el token se generó bien." }
      : { ok: false, error: result.error };
  }
  if (provider === "nave") {
    const result = await testNaveConnection();
    return result.ok
      ? { ok: true, message: "Conexión con Naranja X OK: el token se generó bien." }
      : { ok: false, error: result.error };
  }
  return { ok: false, error: "Proveedor desconocido." };
}

/**
 * "Naranja X para 1 pago" / "Naranja X para cuotas". Lo guarda la base con
 * set_nave_enabled(), que vuelve a exigir is_developer().
 */
export async function setNaveEnabled(plan: unknown, enabled: unknown): Promise<ConnectionResult> {
  await requireAdmin();
  if ((plan !== "single" && plan !== "installments") || typeof enabled !== "boolean") {
    return { ok: false, error: "Valor inválido." };
  }
  if (!(await isDeveloper())) return { ok: false, error: NO_PERMISSION };

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_nave_enabled", { p_plan: plan, p_enabled: enabled });
  if (error) {
    console.error("[config] set_nave_enabled", error.code, error.message);
    return { ok: false, error: "No se pudo guardar. Intentá de nuevo en unos segundos." };
  }
  // La tienda ofrece (o deja de ofrecer) Naranja X; con cuotas, cambia el "Hasta N cuotas".
  updateTag(STORE_SETTINGS_TAG);
  updateTag(STORE_PRODUCTS_TAG);
  refresh();
  const what = plan === "single" ? "1 pago" : "cuotas";
  return { ok: true, message: enabled ? `Naranja X prendido para ${what}.` : `Naranja X apagado para ${what}.` };
}

/**
 * "Cobrar las cuotas con Mercado Pago". Lo guarda la base con
 * set_installments_mp_fallback() (la columna conserva su nombre de cuando era
 * solo un respaldo), que vuelve a exigir is_developer().
 */
export async function setInstallmentsMpFallback(enabled: unknown): Promise<ConnectionResult> {
  await requireAdmin();
  if (typeof enabled !== "boolean") return { ok: false, error: "Valor inválido." };
  if (!(await isDeveloper())) return { ok: false, error: NO_PERMISSION };

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_installments_mp_fallback", { p_enabled: enabled });
  if (error) {
    console.error("[config] set_installments_mp_fallback", error.code, error.message);
    return { ok: false, error: "No se pudo guardar. Intentá de nuevo en unos segundos." };
  }
  // La tienda muestra (o deja de mostrar) las cuotas según esto.
  updateTag(STORE_SETTINGS_TAG);
  updateTag(STORE_PRODUCTS_TAG);
  refresh();
  return {
    ok: true,
    message: enabled ? "Listo: las cuotas se cobran con Mercado Pago." : "Listo: las cuotas se cobran con Getnet.",
  };
}

export type TransferSettingsResult =
  | { ok: true; message: string }
  | { ok: false; error: string; fieldErrors?: Partial<Record<TransferSettingsField, string>> };

/**
 * Tarjeta "Transferencia": prendida o no, % de descuento, tiempo de reserva y
 * la cuenta. Lo guarda la base con save_transfer_settings(), que vuelve a
 * exigir is_developer().
 */
export async function saveTransferSettings(input: unknown): Promise<TransferSettingsResult> {
  await requireAdmin();
  if (!(await isDeveloper())) return { ok: false, error: NO_PERMISSION };
  const parsed = transferSettingsSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Partial<Record<TransferSettingsField, string>> = {};
    for (const issue of parsed.error.issues) fieldErrors[issue.path[0] as TransferSettingsField] ??= issue.message;
    return { ok: false, error: "Revisá los datos marcados.", fieldErrors };
  }
  const v = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc("save_transfer_settings", {
    p: {
      enabled: v.enabled,
      discount_percent: v.discountPercent,
      reserve_minutes: v.reserveMinutes,
      holder: v.holder,
      holder_tax_id: v.holderTaxId,
      bank: v.bank,
      alias: v.alias,
      cbu: v.cbu,
    },
  });
  if (error) {
    console.error("[config] save_transfer_settings", error.code, error.message);
    return { ok: false, error: "No se pudo guardar. Intentá de nuevo en unos segundos." };
  }
  // Los productos muestran "con transferencia" y el checkout la ofrece según esto.
  updateTag(STORE_SETTINGS_TAG);
  updateTag(STORE_PRODUCTS_TAG);
  refresh();
  return {
    ok: true,
    message: v.enabled ? "Guardado: la tienda acepta transferencias." : "Guardado. La transferencia está apagada.",
  };
}
