"use client";

import { useEffect, useRef, useState } from "react";
import { TicketPercent, X } from "lucide-react";
import { quoteActiveCoupon } from "@/app/(tienda)/actions";
import type { CartItem } from "@/lib/cart";
import { formatPrice } from "@/lib/format";
import type { ActiveCouponQuote } from "@/lib/theme-coupon";
import { setActiveCoupon, useActiveCoupon } from "./coupon-store";

/** Espera después del último cambio de cantidad antes de preguntar (− + − + seguidos = una consulta). */
const QUOTE_DEBOUNCE_MS = 400;

/**
 * El cupón ACTIVADO desde el cartel de la fecha especial, en el carrito.
 *
 * Le pregunta al servidor cuánto descuenta (quoteActiveCoupon → coupon_quote,
 * la misma cuenta que al cobrar) cada vez que cambian los productos o las
 * cantidades. Si el cupón ya no se ofrece, lo desactiva y avisa con onGone.
 */
export function useActiveCouponQuote({
  enabled,
  items,
  onGone,
}: {
  /** false mientras el carrito no está abierto o cargado, o si los cupones no valen ahora. */
  enabled: boolean;
  items: CartItem[];
  onGone: (code: string) => void;
}): ActiveCouponQuote | null {
  const code = useActiveCoupon();
  const [quote, setQuote] = useState<ActiveCouponQuote | null>(null);
  const onGoneRef = useRef(onGone);
  useEffect(() => {
    onGoneRef.current = onGone;
  });

  const itemsKey = items.map((i) => `${i.variantId}:${i.qty}`).join(",");

  useEffect(() => {
    if (!enabled || !code || !itemsKey) return;
    let cancelled = false;
    const t = window.setTimeout(async () => {
      const wanted = itemsKey.split(",").map((s) => {
        const [variantId, qty] = s.split(":");
        return { variantId, qty: Number(qty) };
      });
      let result: ActiveCouponQuote;
      try {
        result = await quoteActiveCoupon({ code, items: wanted });
      } catch {
        result = { status: "error" };
      }
      if (cancelled) return;
      if (result.status === "gone") {
        setActiveCoupon(null);
        onGoneRef.current(result.code);
      }
      setQuote(result);
    }, QUOTE_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [enabled, code, itemsKey]);

  // Lo que se devuelve es solo el de ESTE cupón activado (al quitarlo, nada).
  if (!enabled || !code || !quote || quote.status === "error" || quote.status === "gone") return null;
  if (quote.code !== code) return null;
  return quote;
}

/** Descuento en $ de los productos (el de envío gratis no baja el total del carrito). */
export function activeCouponDiscount(quote: ActiveCouponQuote | null): number {
  return quote?.status === "ok" && quote.kind !== "free_shipping" ? quote.discount : 0;
}

/**
 * Renglón debajo del total: qué pasa con el cupón activado y "Quitar".
 * (El descuento en sí va en las filas del total, en el carrito.)
 */
export function ActiveCouponNote({ quote }: { quote: ActiveCouponQuote | null }) {
  if (!quote || quote.status === "error" || quote.status === "gone") return null;

  let text: React.ReactNode;
  if (quote.status === "ok") {
    text =
      quote.kind === "free_shipping" ? (
        <>
          Cupón <strong>{quote.code}</strong> activado: envío gratis al elegir envío a domicilio, pagando en 1 pago.
        </>
      ) : (
        <>
          Cupón <strong>{quote.code}</strong> activado: se aplica solo al finalizar la compra, pagando en 1 pago.
        </>
      );
  } else if (quote.status === "minimum") {
    text = (
      <>
        Sumá <strong className="tabular-nums">{formatPrice(quote.missing)}</strong> más para usar tu cupón{" "}
        <strong>{quote.code}</strong> (compras desde {formatPrice(quote.minPurchase)}).
      </>
    );
  } else {
    text =
      quote.kind === "free_shipping" ? (
        <>
          Tu envío ya es gratis: el cupón <strong>{quote.code}</strong> no hace falta.
        </>
      ) : (
        <>
          Tus productos ya tienen un descuento mejor que el cupón <strong>{quote.code}</strong>.
        </>
      );
  }

  return (
    <div className="flex items-start gap-2 rounded-lg bg-brand-soft/60 px-3 py-2 text-xs text-brand-hover" role="status">
      <TicketPercent aria-hidden className="mt-px size-4 shrink-0" />
      <p className="min-w-0 flex-1">{text}</p>
      <button
        type="button"
        onClick={() => setActiveCoupon(null)}
        className="inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 font-medium underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/20 focus-visible:outline-none"
      >
        <X aria-hidden className="size-3" />
        Quitar
      </button>
    </div>
  );
}
