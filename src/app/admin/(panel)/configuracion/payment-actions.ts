"use server";

import { refresh, updateTag } from "next/cache";
import { isDeveloper, requireAdmin } from "@/lib/auth";
import { testMercadoPagoConnection } from "@/lib/mercadopago";
import { testGetnetConnection } from "@/lib/payments/getnet";
import { STORE_PRODUCTS_TAG } from "@/lib/store-cache";
import { STORE_SETTINGS_TAG } from "@/lib/store-settings";
import { createClient } from "@/lib/supabase/server";

export type ConnectionResult = { ok: true; message: string } | { ok: false; error: string };

const NO_PERMISSION = "No tenés permiso para esta acción.";

/**
 * "Probar conexión" (tarjeta "Pagos", solo desarrollador). No crea pagos ni
 * cobra: Getnet pide un token OAuth nuevo; Mercado Pago consulta la cuenta.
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
  return { ok: false, error: "Proveedor desconocido." };
}

/**
 * "Usar Mercado Pago para cuotas si Getnet no está disponible". Lo guarda la
 * base con set_installments_mp_fallback(), que vuelve a exigir is_developer().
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
  return { ok: true, message: enabled ? "Respaldo prendido." : "Respaldo apagado." };
}
