"use client";

import { AnnouncementTicker } from "../announcement-ticker";
import { useSeasonalTheme } from "./theme-context";
import { ThemeStrip } from "./theme-strip";

/**
 * LA franja de la tienda, debajo del menú (una sola, en todas las páginas):
 *
 *   - Sin fecha especial → la barra roja con los anuncios del panel
 *     (AnnouncementTicker; sin anuncios, no aparece).
 *   - Con fecha especial → la franja de la fecha (ThemeStrip), con los
 *     anuncios intercalados.
 *
 * data-tema-deco: con "reducir movimiento" no corre. data-tema-strip: el
 * desfile (theme-parade.tsx) pasa por debajo de ella.
 */
export function StoreStrip({ announcements }: { announcements: string[] }) {
  const { key, message, endsOn } = useSeasonalTheme();
  if (!key) return <AnnouncementTicker messages={announcements} />;

  return (
    <div data-tema-deco data-tema-strip className="relative z-20">
      <ThemeStrip themeKey={key} message={message} endsOn={endsOn} announcements={announcements} />
    </div>
  );
}
