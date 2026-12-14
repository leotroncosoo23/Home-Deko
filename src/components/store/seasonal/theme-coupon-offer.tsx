"use client";

import { Suspense, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Check, Gift } from "lucide-react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { themeInfo } from "@/lib/seasonal-themes";
import {
  popupSeenStorageKey,
  themeCouponConditions,
  themeCouponDisplay,
  themeCouponHeadline,
  themeCouponHiddenOn,
  themeCouponShort,
  type ThemeCoupon,
} from "@/lib/theme-coupon";
import { cn } from "@/lib/utils";
import { setActiveCoupon, useActiveCoupon } from "../cart/coupon-store";
import { COUPON_POPUP_STYLES } from "./theme-coupon-styles";
import { useSeasonalTheme } from "./theme-context";

/** Cuánto espera el cartel después de abrir la página (que se vea la página primero). */
const POPUP_DELAY_MS = 1500;

/**
 * CARTEL DE CUPÓN en una fecha especial, en toda la tienda salvo finalizar
 * compra y la página del pedido (src/lib/theme-coupon.ts).
 *
 *   - La primera vez (por fecha y cupón): el cartel, a los 1,5 s.
 *     "Activar cupón" → queda activado (hd_cupon) y lo ve en el carrito.
 *   - Si lo cerró sin activarlo: la pastillita "Activar cupón" abajo a la
 *     izquierda (WhatsApp está a la derecha), que lo vuelve a abrir.
 *     Se sacude un poquito cada 6 s, 4 veces (animate-coupon-nudge, globals.css).
 *   - Ya activado: nada.
 *
 * El cupón lo elige el desarrollador en Apariencia y lo lee el servidor
 * (getThemeCoupon): si no hay, este componente no dibuja nada.
 * Accesible: diálogo con foco atrapado y Escape (Base UI); sin animación con
 * "reducir movimiento".
 */
export function ThemeCouponOffer({ coupon }: { coupon: ThemeCoupon | null }) {
  if (!coupon) return null;
  // usePathname va en <Suspense> (cacheComponents): mientras tanto, nada.
  return (
    <Suspense fallback={null}>
      <OfferOnThisPage coupon={coupon} />
    </Suspense>
  );
}

/** En toda la tienda, menos finalizar compra y la página del pedido (themeCouponHiddenOn). */
function OfferOnThisPage({ coupon }: { coupon: ThemeCoupon }) {
  const pathname = usePathname();
  if (themeCouponHiddenOn(pathname)) return null;
  return <Offer coupon={coupon} />;
}

function Offer({ coupon: realCoupon }: { coupon: ThemeCoupon | null }) {
  const { key: visibleThemeKey, preview } = useSeasonalTheme();
  // SOLO EN LOCAL: con la vista previa de otra fecha (/?tema=black-friday) el
  // cartel toma el diseño de esa fecha, para mirarlos todos. En producción,
  // siempre el de la fecha del cupón.
  const coupon =
    realCoupon && process.env.NODE_ENV === "development" && preview && visibleThemeKey
      ? { ...realCoupon, themeKey: visibleThemeKey }
      : realCoupon;
  const activeCode = useActiveCoupon();
  // null = todavía no se leyó el navegador (primer dibujo): no se muestra nada.
  const [seen, setSeen] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
  const [justActivated, setJustActivated] = useState(false);

  const seenKey = coupon ? popupSeenStorageKey(coupon) : null;

  useEffect(() => {
    if (!seenKey) return;
    let wasSeen = false;
    try {
      wasSeen = window.localStorage.getItem(seenKey) === "1";
    } catch {
      // Sin almacenamiento: se muestra una vez por visita.
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lectura del navegador después del primer dibujo
    setSeen(wasSeen);
  }, [seenKey]);

  const display =
    seen === null ? null : themeCouponDisplay({ coupon, visibleThemeKey, activeCode, seen });

  // Primera vez: se abre solo, un ratito después de cargar.
  useEffect(() => {
    if (display !== "popup") return;
    const t = window.setTimeout(() => setOpen(true), POPUP_DELAY_MS);
    return () => window.clearTimeout(t);
  }, [display]);

  if (!coupon || !seenKey) return null;

  function markSeen() {
    try {
      window.localStorage.setItem(seenKey!, "1");
    } catch {
      // queda en memoria
    }
    setSeen(true);
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      markSeen();
      setJustActivated(false);
    }
  }

  function activate() {
    setActiveCoupon(coupon!.code);
    setJustActivated(true);
  }

  const info = themeInfo(coupon.themeKey);
  const style = COUPON_POPUP_STYLES[coupon.themeKey];
  const buttonBase =
    "inline-flex h-12 w-full items-center justify-center rounded-full px-6 text-[15px] font-semibold transition-colors focus-visible:ring-3 focus-visible:outline-none";

  return (
    <>
      {display === "pill" && !open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Activar cupón: ${themeCouponShort(coupon)}`}
          className={cn(
            "animate-coupon-nudge fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-4 z-40 inline-flex size-12 items-center justify-center gap-2 rounded-full text-sm font-semibold shadow-lg shadow-black/15 transition-transform hover:scale-105 focus-visible:ring-4 focus-visible:outline-none motion-reduce:transition-none motion-reduce:hover:scale-100 sm:bottom-6 sm:left-6 md:h-12 md:w-auto md:px-5",
            style.button,
          )}
        >
          <Gift aria-hidden className="size-5 shrink-0" />
          <span aria-hidden className="hidden md:inline">
            Activar cupón
          </span>
        </button>
      )}

      <DialogPrimitive.Root open={open} onOpenChange={handleOpenChange}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/40 duration-200 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 motion-reduce:animate-none" />
          <DialogPrimitive.Popup
            className={cn(
              "fixed z-50 flex w-full flex-col overflow-hidden shadow-2xl outline-none",
              style.dark ? "bg-[#0b0b10] text-white ring-1 ring-white/10" : "bg-white text-[#2b2b2b]",
              // Celular: desde abajo · PC: centrado
              "inset-x-0 bottom-0 rounded-t-3xl pb-[env(safe-area-inset-bottom)]",
              "sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:max-w-sm sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl sm:pb-0",
              "duration-300 data-open:animate-in data-open:fade-in-0 data-open:slide-in-from-bottom-8 data-closed:animate-out data-closed:fade-out-0 sm:data-open:slide-in-from-bottom-0 sm:data-open:zoom-in-95",
              "motion-reduce:animate-none",
            )}
          >
            {/* Encabezado con los colores de la fecha, su emoji y un adorno tenue */}
            <div className={cn("relative flex flex-col items-center gap-1 overflow-hidden px-6 pt-7 pb-6 text-center", style.header)}>
              <span aria-hidden className="pointer-events-none absolute top-2 left-4 text-2xl opacity-25 select-none">
                {style.deco}
              </span>
              <span aria-hidden className="pointer-events-none absolute top-10 right-5 text-lg opacity-20 select-none">
                {style.deco}
              </span>
              <span aria-hidden className="pointer-events-none absolute bottom-3 left-10 text-sm opacity-20 select-none">
                {style.deco}
              </span>
              <span aria-hidden className="pointer-events-none absolute right-10 bottom-2 text-2xl opacity-25 select-none">
                {style.deco}
              </span>
              <span aria-hidden className="relative text-4xl leading-none">
                {info.emoji}
              </span>
              <p className="relative mt-2 text-xs font-semibold tracking-[0.18em] uppercase opacity-90">{style.eyebrow}</p>
              <DialogPrimitive.Title className="relative font-display text-[28px] leading-tight font-semibold">
                {themeCouponHeadline(coupon)}
              </DialogPrimitive.Title>
            </div>

            <div className="flex flex-col items-center gap-4 px-6 pt-5 pb-6 text-center">
              {justActivated ? (
                <>
                  <span
                    className={cn(
                      "flex size-12 items-center justify-center rounded-full",
                      style.dark ? "bg-emerald-400/15 text-emerald-300" : "bg-emerald-50 text-emerald-700",
                    )}
                  >
                    <Check aria-hidden className="size-6" />
                  </span>
                  <DialogPrimitive.Description className="text-[15px]" role="status">
                    <span className="block font-semibold">¡Listo! Tu cupón quedó activado.</span>
                    Vas a ver el descuento en el carrito y se aplica solo al finalizar la compra.
                  </DialogPrimitive.Description>
                  <DialogPrimitive.Close className={cn(buttonBase, style.button)}>Seguir comprando</DialogPrimitive.Close>
                </>
              ) : (
                <>
                  {/* El cupón, como un ticket */}
                  <div className={cn("w-full rounded-2xl border-2 border-dashed px-4 py-3", style.ticket)}>
                    <p className={cn("text-xs", style.dark ? "text-white/60" : "text-muted-foreground")}>Tu cupón</p>
                    <p className={cn("font-mono text-xl font-bold tracking-wider", style.code)}>{coupon.code}</p>
                  </div>
                  <DialogPrimitive.Description
                    render={<ul />}
                    className={cn("flex flex-col gap-0.5 text-sm", style.dark ? "text-white/70" : "text-muted-foreground")}
                  >
                    {themeCouponConditions(coupon).map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </DialogPrimitive.Description>
                  <button type="button" onClick={activate} className={cn(buttonBase, style.button)}>
                    Activar cupón
                  </button>
                  <DialogPrimitive.Close
                    className={cn(
                      "-mt-1 rounded-full px-3 py-1.5 text-sm font-medium underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:outline-none",
                      style.dark ? "text-white/70 focus-visible:ring-white/30" : "text-muted-foreground focus-visible:ring-ring/20",
                    )}
                  >
                    Ahora no
                  </DialogPrimitive.Close>
                </>
              )}
            </div>
          </DialogPrimitive.Popup>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  );
}
