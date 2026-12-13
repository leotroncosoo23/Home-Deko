import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { ExternalLink, GalleryHorizontal, Plus } from "lucide-react";
import { HelpSheet } from "@/components/admin/help-sheet";
import { PageHeader } from "@/components/admin/page-header";
import { getNavItem } from "@/components/admin/nav-items";
import { SectionCard } from "@/components/admin/section-card";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { BANNERS_MAX } from "@/lib/banners";
import { argentinaToday, themeInfo, themeStatus } from "@/lib/seasonal-themes";
import { getAnnouncementsForAdmin, getBannersForAdmin, getCouponsForAppearance, getSeasonalThemesForAdmin } from "./data";
import { AnnouncementsEditor } from "./_components/announcements-editor";
import { AppearanceGate } from "./_components/appearance-gate";
import { BannerList } from "./_components/banner-list";
import { BannerPreview } from "./_components/banner-preview";
import { SeasonalThemesEditor } from "./_components/seasonal-themes-editor";

const section = getNavItem("/admin/apariencia");

export const metadata: Metadata = { title: "Apariencia de la tienda" };

/**
 * /admin/apariencia — "Apariencia de la tienda":
 *   1. Barra de anuncios (hasta 4 mensajes).
 *   2. Banner principal: los que se ven HOY y la lista (hasta 5, en el orden
 *      del carrusel) con su estado.
 *   3. Fechas especiales: temas de temporada (Navidad, Black Friday…), cada
 *      una con sus banners (hasta 5) y su logo.
 *
 * Sección reservada (hoy solo el desarrollador; can_manage_appearance() en
 * la base): todo va dentro de AppearanceGate, que responde "No encontramos
 * esta página" a quien no tiene permiso.
 */
export default function AppearancePage() {
  return (
    <Suspense fallback={<AppearanceSkeleton />}>
      <AppearanceGate>
        <PageHeader
          eyebrow={section.group}
          title={section.title}
          description={section.description}
          actions={<HelpSheet guia="apariencia" />}
        />
        <Appearance />
      </AppearanceGate>
    </Suspense>
  );
}

async function Appearance() {
  const [announcements, allBanners, themes, coupons] = await Promise.all([
    getAnnouncementsForAdmin(),
    getBannersForAdmin(),
    getSeasonalThemesForAdmin(),
    getCouponsForAppearance(),
  ]);
  // Los de siempre; los de las fechas especiales van dentro de cada fecha.
  const banners = allBanners.filter((b) => b.themeKey === null);
  const themeBanners = allBanners.filter((b) => b.themeKey !== null);
  // Los que se ven hoy, en el orden del carrusel (igual que la tienda).
  const live = banners.filter((b) => b.status === "live");
  const full = banners.length >= BANNERS_MAX;
  // Si hoy se ve una fecha especial con banners activos, la tienda muestra esos.
  const today = argentinaToday();
  const liveTheme = themes?.find((t) => themeStatus(t, today) === "live") ?? null;
  const liveThemeBanners = liveTheme ? themeBanners.filter((b) => b.themeKey === liveTheme.key && b.isActive) : [];

  return (
    <div className="flex flex-col gap-6">
      {/* key: después de guardar, el editor arranca con lo guardado */}
      <AnnouncementsEditor key={JSON.stringify(announcements)} initial={announcements} />

      <SectionCard
        icon={GalleryHorizontal}
        title="Banner principal"
        description={
          liveTheme && liveThemeBanners.length > 0
            ? `Hoy se ven los banners de «${themeInfo(liveTheme.key).name}» (Fechas especiales, más abajo).`
            : liveText(live.map((b) => b.title))
        }
        action={
          <div className="flex flex-wrap justify-end gap-2">
            <Link href="/" target="_blank" className={buttonVariants({ variant: "outline", size: "sm" })}>
              <ExternalLink /> Ver en la tienda
            </Link>
            {!full && (
              <Link href="/admin/apariencia/banner/nuevo" className={buttonVariants({ size: "sm" })}>
                <Plus /> Nuevo banner
              </Link>
            )}
          </div>
        }
      >
        {/* Vista previa del primero que se ve (en la tienda, los demás pasan después) */}
        <BannerPreview
          banner={liveThemeBanners.length > 0 ? liveThemeBanners[0] : (live[0] ?? null)}
          initialDevice="desktop"
        />
      </SectionCard>

      {banners.length > 0 ? (
        <div className="flex flex-col gap-3">
          <BannerList banners={banners} />
          <p className="px-1 text-sm text-muted-foreground">
            {full
              ? `Ya hay ${BANNERS_MAX} banners, que es el máximo. Para agregar otro, eliminá uno.`
              : `Podés tener hasta ${BANNERS_MAX} banners. Con 2 o más activos, en la tienda pasan solos cada 6 segundos, en este orden.`}
          </p>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed bg-background px-6 py-12 text-center">
          <p className="font-medium">Todavía no hay banners</p>
          <p className="max-w-md text-sm text-muted-foreground">
            Creá uno para una promo o una fecha especial. Con fechas, se prende y se apaga solo.
          </p>
          <Link href="/admin/apariencia/banner/nuevo" className={buttonVariants()}>
            <Plus /> Nuevo banner
          </Link>
        </div>
      )}

      <SeasonalThemesEditor settings={themes} banners={themeBanners} coupons={coupons} today={today} />
    </div>
  );
}

/** "Hoy se ve «A»." / "Hoy se ven 2 banners, que pasan solos: «A» y «B»." */
function liveText(titles: string[]): string {
  if (titles.length === 0) return "Hoy se ve el banner de Home Deko, porque no hay ninguno activo en fecha.";
  if (titles.length === 1) return `Hoy se ve «${titles[0]}».`;
  const quoted = titles.map((t) => `«${t}»`);
  const list = `${quoted.slice(0, -1).join(", ")} y ${quoted.at(-1)}`;
  return `Hoy se ven ${titles.length} banners, que pasan solos cada 6 segundos: ${list}.`;
}

function AppearanceSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy aria-label="Cargando">
      <Skeleton className="h-12 w-72 rounded-lg" />
      <Skeleton className="h-56 rounded-xl" />
      <Skeleton className="h-72 rounded-xl" />
    </div>
  );
}
