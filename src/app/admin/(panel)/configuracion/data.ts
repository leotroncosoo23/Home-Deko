import "server-only";
import { requireAdmin } from "@/lib/auth";
import { mapStoreSettings, STORE_SETTINGS_COLUMNS } from "@/lib/store-settings";
import { createClient } from "@/lib/supabase/server";
import type { TransferSettingsInput } from "@/lib/transfer";
import type { AdminSettings } from "./types";

/**
 * La configuración para el panel, SIN caché (siempre el dato del momento,
 * por si el otro dueño la cambió). Arranca con requireAdmin().
 *
 * Llamarla dentro de <Suspense> (lee la sesión del usuario).
 */
export async function getSettingsForAdmin(): Promise<AdminSettings> {
  await requireAdmin();
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("store_settings")
    .select(STORE_SETTINGS_COLUMNS)
    .single();
  if (error || !data) throw new Error("No se pudo cargar la configuración.");

  // El panel no necesita el id (se busca la fila en el servidor al guardar).
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, ...settings } = mapStoreSettings(data);
  return settings;
}

/** Cuenta para transferencias (tarjeta "Transferencia"). El RLS solo se la da al desarrollador. */
export async function getTransferAccount(): Promise<
  Pick<TransferSettingsInput, "holder" | "holderTaxId" | "bank" | "alias" | "cbu">
> {
  await requireAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("transfer_account")
    .select("holder, holder_tax_id, bank, alias, cbu")
    .maybeSingle();
  if (error) throw new Error("No se pudieron leer los datos de la cuenta.");
  return {
    holder: data?.holder ?? "",
    holderTaxId: data?.holder_tax_id ?? "",
    bank: data?.bank ?? "",
    alias: data?.alias ?? "",
    cbu: data?.cbu ?? "",
  };
}
