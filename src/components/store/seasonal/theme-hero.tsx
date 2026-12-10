"use client";

import { useEffect, useState } from "react";
import { previewThemeBanners } from "@/app/(tienda)/actions";
import { HeroBanners } from "@/components/store/hero-banner";
import type { BannerView } from "@/lib/banners";
import { useSeasonalTheme } from "./theme-context";

/**
 * Banner del inicio con la VISTA PREVIA de una fecha especial.
 *
 * Normalmente muestra lo que armó el servidor (children: los banners de la
 * fecha del día o los de siempre). En la vista previa (/?tema=navidad) pide
 * los banners de esa fecha y, si tiene, los muestra en su lugar: así "Ver
 * cómo queda" del panel enseña la fecha completa, con sus banners.
 */
export function ThemeHero({ children }: { children: React.ReactNode }) {
  const { key, preview } = useSeasonalTheme();
  const [loaded, setLoaded] = useState<{ key: string; banners: BannerView[] } | null>(null);
  const previewKey = preview ? key : null;

  useEffect(() => {
    if (!previewKey) return;
    let cancelled = false;
    previewThemeBanners(previewKey)
      .then((banners) => {
        if (!cancelled) setLoaded({ key: previewKey, banners });
      })
      .catch(() => {
        // Sin conexión o error: quedan los banners de siempre.
      });
    return () => {
      cancelled = true;
    };
  }, [previewKey]);

  if (previewKey && loaded?.key === previewKey && loaded.banners.length > 0) {
    return <HeroBanners banners={loaded.banners} />;
  }
  return <>{children}</>;
}
