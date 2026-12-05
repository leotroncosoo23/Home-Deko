import "server-only";
import { connection } from "next/server";
import { isStoreOpen, launchPreview } from "@/lib/launch";
import { createPublicClient } from "@/lib/supabase/public";

/**
 * Fecha de la apertura programada que VIENE (ISO), o null si no hay o si la
 * tienda ya está abierta. Se lee FRESCA de la base en cada visita, sin caché:
 * así, al cambiar la fecha en el panel, "Muy pronto" y /api/apertura muestran
 * la nueva enseguida (con la página cacheada podía quedar la hora vieja un
 * rato). Es una fila: lo mismo que ya consulta el proxy en cada visita.
 *
 * LAUNCH_PREVIEW (solo en desarrollo) la reemplaza para probar.
 */
export async function getUpcomingLaunch(): Promise<string | null> {
  await connection();
  const preview = launchPreview();
  if (preview) return preview;

  const { data, error } = await createPublicClient().from("store_settings").select("is_launched, launch_at").single();
  if (error || !data) return null;
  if (isStoreOpen(data.is_launched === true, data.launch_at)) return null;
  return data.launch_at;
}
