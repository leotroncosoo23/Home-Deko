import { connection } from "next/server";
import { launchIcs, launchPreview } from "@/lib/launch";
import { siteUrl } from "@/lib/site-url";
import { getStoreSettings } from "@/lib/store-settings";

/**
 * GET /api/apertura → archivo de calendario (.ics) con la apertura programada
 * (botón "Agendalo" de "Muy pronto", src/components/launch-hero.tsx).
 * En iPhone abre directo "Agregar al calendario"; en Android y en la compu,
 * el calendario de la persona.
 *
 * Se ve siempre, aunque la tienda esté cerrada (ALWAYS_PUBLIC_PATHS en
 * src/lib/public-routes.ts). Sin fecha programada (o con la tienda ya
 * abierta) → 404.
 */
export async function GET() {
  await connection();
  const settings = await getStoreSettings();
  const launchAt = !settings.isLaunched ? (launchPreview() ?? settings.launchAt) : null;
  const ics = launchAt ? launchIcs(launchAt, siteUrl(), new Date()) : null;
  if (!ics) return new Response("No hay una apertura programada.", { status: 404 });

  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'attachment; filename="apertura-home-deko.ics"',
      "Cache-Control": "no-store",
    },
  });
}
