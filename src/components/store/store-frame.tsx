import { Suspense } from "react";
import { AdminBar } from "@/app/(tienda)/_components/admin-bar";
import { SiteFooter } from "@/components/site-footer";
import { AnnouncementBar } from "./announcement-bar";
import { getSeasonalThemes, getThemeCoupon } from "@/lib/store-data";
import { CartProvider } from "./cart/cart-provider";
import { SeasonalThemeFrame } from "./seasonal/theme-context";
import { ThemeCouponOffer } from "./seasonal/theme-coupon-offer";
import { ThemeFooter } from "./seasonal/theme-footer";
import { StoreHeader } from "./store-header";
import { WhatsAppButton } from "./whatsapp-button";

/**
 * Marco completo de la tienda:
 *
 *   [barra de admin]   ← solo con sesión de admin (lee la sesión: <Suspense>)
 *   [encabezado]       ← logo, menú, buscador y carrito (estático)
 *   [franja]           ← anuncios en rojo o, en una fecha especial, la franja
 *                        de la fecha con los anuncios intercalados
 *   [página]
 *   [pie]              ← redes, información y datos del comercio (estático)
 *   [WhatsApp]         ← botón flotante
 *   [cupón de la fecha] ← cartel "Activar cupón" y pastilla (si hay cupón elegido;
 *                        no en finalizar compra ni en el pedido)
 *
 * Lo usan el layout de la tienda y la página "No encontramos esta página".
 *
 * CartProvider envuelve todo: el ícono del encabezado, las tarjetas y la
 * página de producto comparten el mismo carrito (y un solo panel y aviso).
 *
 * FECHAS ESPECIALES (Navidad, Black Friday…): SeasonalThemeFrame es el <div>
 * de todo el marco, con data-tema="…" (el CSS decora WhatsApp, carrito y
 * tarjetas) y el contexto que leen el logo, la franja y el festejo. El
 * contenido va en data-tema-content: las páginas con data-tema-page (inicio
 * y catálogo) se ponen de noche en los temas oscuros.
 */
export async function StoreFrame({ children }: { children: React.ReactNode }) {
  const [themes, themeCoupon] = await Promise.all([getSeasonalThemes(), getThemeCoupon()]);
  return (
    <CartProvider>
      <SeasonalThemeFrame themes={themes} className="flex flex-1 flex-col bg-background">
        <Suspense fallback={null}>
          <AdminBar />
        </Suspense>
        <StoreHeader />
        <AnnouncementBar />
        <div data-tema-content className="flex flex-1 flex-col">
          {children}
        </div>
        <ThemeFooter />
        <SiteFooter />
        <WhatsAppButton />
        {/* Cartel "Activar cupón" de la fecha especial + la pastilla abajo a la izquierda */}
        <ThemeCouponOffer coupon={themeCoupon} />
      </SeasonalThemeFrame>
    </CartProvider>
  );
}
