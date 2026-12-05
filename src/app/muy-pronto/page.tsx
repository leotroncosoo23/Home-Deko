import type { Metadata } from "next";
import { MapPin } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { SiteFooter } from "@/components/site-footer";
import { SocialLinks } from "@/components/social-links";
import { StoreHighlights } from "@/components/store/store-highlights";
import { WhatsAppButton } from "@/components/store/whatsapp-button";
import { highlightMissing } from "@/components/legal/legal-document";
import { Suspense } from "react";
import { LaunchHero, LaunchHeroShell } from "@/components/launch-hero";
import { formatLaunchDate, launchCalendarUrl } from "@/lib/launch";
import { getUpcomingLaunch } from "@/lib/launch-status";
import { siteUrl } from "@/lib/site-url";
import { WHATSAPP_CHANNEL_URL } from "@/lib/whatsapp-channel";
import { datosComercio, getStoreSettings, redesSociales } from "@/lib/store-settings";

const DESCRIPTION =
  "Tienda online de Home Deko: artículos del hogar, bazar y blanquería, con local en Trevelin, Chubut. Pago seguro con tarjeta, con envío a domicilio o retiro en el local.";

export const metadata: Metadata = {
  // "absolute": sin la plantilla "%s · Home Deko". Google verifica que el
  // nombre de la app ("Home Deko") sea el título de la página de inicio.
  title: { absolute: "Home Deko" },
  description: DESCRIPTION,
  openGraph: { title: "Home Deko", description: DESCRIPTION },
};

/**
 * Página "Muy pronto": lo que ven los visitantes mientras la tienda no está
 * lanzada (interruptor en el panel: Configuración).
 *
 * Nadie entra a /muy-pronto directamente: el proxy (src/proxy.ts) MUESTRA
 * esta página en "/" (y en cualquier ruta de la tienda) sin cambiar la URL.
 * Si alguien escribe /muy-pronto, el proxy lo manda a "/".
 *
 * Google la revisa en "/" para verificar la marca del inicio de sesión con
 * Google. NO quitar: título y <h1> "Home Deko", qué es el sitio, cómo se
 * compra, para qué sirve la cuenta y los links a /privacidad y /terminos
 * (en el pie). Es estática (los datos del panel llegan cacheados), salvo la
 * parte de arriba, que depende de la apertura y se lee fresca.
 */
export default async function ComingSoonPage() {
  const settings = await getStoreSettings();
  const c = datosComercio(settings);
  const redes = redesSociales(settings);

  return (
    <div className="flex flex-1 flex-col bg-surface">
      <main className="flex flex-1 flex-col">
        {/* La parte de arriba depende de la apertura programada y se lee
            FRESCA en cada visita (getUpcomingLaunch): al cambiar la fecha en el
            panel se ve enseguida. Mientras llega: el fondo rojo con el logo. */}
        <Suspense fallback={<LaunchHeroShell logo={<HeroLogo />} />}>
          <ComingSoonTop />
        </Suspense>

        <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-4 py-10 sm:py-16">
          <section aria-labelledby="que-es" className="surface-card flex scroll-mt-6 flex-col gap-5 p-5 sm:p-8">
            <h2 id="que-es" className="text-lg font-semibold tracking-tight">
              Qué vas a encontrar en este sitio
            </h2>
            <StoreHighlights comercio={c} upcoming />
          </section>

          {redes.length > 0 && (
            <section aria-labelledby="redes" className="flex flex-col items-center gap-3 text-center">
              <h2 id="redes" className="text-sm font-semibold">
                Seguinos para enterarte del lanzamiento
              </h2>
              <SocialLinks redes={redes} className="justify-center" />
            </section>
          )}

          <p className="flex items-start justify-center gap-2 text-center text-sm text-muted-foreground">
            <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
            <span>Mientras tanto, te esperamos en el local: {highlightMissing(c.direccion)}.</span>
          </p>
        </div>
      </main>

      <SiteFooter />
      <WhatsAppButton />
    </div>
  );
}

/** El <h1> "Home Deko" de la gran apertura: el logo blanco (el texto queda para Google y lectores de pantalla). */
function HeroLogo() {
  return (
    <h1>
      <Logo
        variant="stacked"
        tone="light"
        preload
        decorative
        sizes="(min-width: 640px) 256px, 176px"
        className="h-auto w-44 drop-shadow-lg sm:w-64"
      />
      <span className="sr-only">Home Deko</span>
    </h1>
  );
}

/**
 * Arriba de "Muy pronto":
 *   - con apertura programada: la gran apertura a pantalla completa (la
 *     cuenta regresiva recarga la página al llegar a cero y el proxy ya
 *     muestra la tienda);
 *   - sin fecha: el encabezado de siempre.
 */
async function ComingSoonTop() {
  const launchAt = await getUpcomingLaunch();

  if (launchAt) {
    const storeUrl = siteUrl();
    return (
      <LaunchHero
        launchAt={launchAt}
        dateText={formatLaunchDate(launchAt)}
        calendarUrl={launchCalendarUrl(launchAt, storeUrl)}
        storeUrl={storeUrl}
        whatsappChannelUrl={WHATSAPP_CHANNEL_URL}
        moreHref="#que-es"
        logo={<HeroLogo />}
      />
    );
  }

  return (
    <header className="mx-auto flex w-full max-w-2xl flex-col items-center gap-4 px-4 pt-10 text-center sm:pt-16">
      <Logo variant="stacked" preload decorative className="h-auto w-40 sm:w-50" />
      <span className="rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold tracking-[0.08em] text-brand uppercase">
        Muy pronto
      </span>
      <h1 className="font-display text-4xl leading-tight font-semibold tracking-tight sm:text-5xl">Home Deko</h1>
      <p className="max-w-lg text-[17px] leading-7 text-muted-foreground">
        Artículos del hogar, bazar y blanquería en Trevelin, Chubut.
        <br className="hidden sm:block" /> Estamos preparando nuestra tienda online.
      </p>
    </header>
  );
}
