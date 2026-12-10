import { getAnnouncements } from "@/lib/store-data";
import { StoreStrip } from "./seasonal/store-strip";

/**
 * Franja de la tienda, debajo del menú: los mensajes de "Apariencia de la
 * tienda" (tabla store_announcements, hasta 4) en la barra roja o, en una
 * fecha especial, intercalados en la franja de la fecha (StoreStrip).
 * Los datos llegan de la caché (la tienda sigue siendo estática).
 */
export async function AnnouncementBar() {
  const messages = await getAnnouncements();
  return <StoreStrip announcements={messages} />;
}
