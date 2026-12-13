"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { syncOrderPayment } from "@/app/(tienda)/pedido/[id]/actions";
import { replaceCart } from "../cart/cart-store";
import { setActiveCoupon } from "../cart/coupon-store";
import { shouldClearCartFor } from "./checkout-storage";

/**
 * Ventana para vaciar el carrito: el link de pago vence a las 2 h de crear el
 * pedido, así que el regreso de Mercado Pago siempre cae dentro de las 3 h.
 */
const CLEAR_WINDOW_MS = 3 * 60 * 60 * 1000;

/**
 * Pago aprobado: vacía el carrito UNA vez por pedido (si el cliente recarga
 * la página después de agregar otra cosa, no se lo volvemos a vaciar).
 *
 * Solo si el pedido es RECIENTE (el regreso del pago). Si abre un pedido
 * viejo desde "Mis pedidos" o desde el mail de "Enviado", el carrito que
 * está armando ahora no se toca.
 */
export function ClearCartOnApproved({ orderId, createdAt }: { orderId: string; createdAt: string }) {
  useEffect(() => {
    const recent = Date.now() - new Date(createdAt).getTime() < CLEAR_WINDOW_MS;
    if (recent && shouldClearCartFor(orderId)) {
      replaceCart([]);
      // El cupón del cartel ya se usó en esta compra (si no, la pastillita del inicio lo vuelve a ofrecer).
      setActiveCoupon(null);
    }
  }, [orderId, createdAt]);
  return null;
}

/** Botón "Copiar" del código de seguimiento. */
export function CopyCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(code);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        } catch {
          // Sin permiso para copiar: el código igual se ve y se puede seleccionar.
        }
      }}
      className="inline-flex h-9 items-center rounded-full border px-4 text-sm font-semibold transition-colors hover:bg-muted"
    >
      {copied ? "¡Copiado!" : "Copiar código"}
    </button>
  );
}

const INTERVAL_MS = 5000;
const MAX_TRIES = 12; // ~1 minuto

/**
 * Pago todavía sin confirmar. En cada vuelta (la primera, enseguida; después
 * cada 5 s durante ~1 minuto):
 *   1. Con `sync`: le pide al servidor que le PREGUNTE al proveedor si el pago
 *      ya está (syncOrderPayment: Mercado Pago o Naranja X). Así se confirma
 *      aunque el aviso (webhook) se demore o no llegue.
 *   2. Vuelve a pedir la página (el estado real sale de la base).
 * Después, se deja de insistir y se muestra un texto.
 */
export function AutoRefresh({
  sync,
}: {
  /** El pedido (con su link secreto) y el payment_id con el que volvió de Mercado Pago, si vino. */
  sync?: { orderId: string; token: string; paymentId: string | null };
}) {
  const router = useRouter();
  const [tries, setTries] = useState(0);
  const done = tries >= MAX_TRIES;
  // Valores simples (no el objeto): cada refresco de la página trae un objeto nuevo.
  const orderId = sync?.orderId;
  const token = sync?.token;
  const paymentId = sync?.paymentId ?? undefined;

  useEffect(() => {
    if (done) return;
    let cancelled = false;
    const t = window.setTimeout(
      async () => {
        if (orderId && token) await syncOrderPayment(orderId, token, paymentId).catch(() => null);
        if (cancelled) return;
        setTries((n) => n + 1);
        router.refresh();
      },
      tries === 0 && orderId ? 0 : INTERVAL_MS,
    );
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [tries, done, router, orderId, token, paymentId]);

  if (!done) return null;
  return (
    <p className="text-sm text-muted-foreground">
      Si ya pagaste, la confirmación puede demorar unos minutos. Volvé a abrir esta página más tarde para ver el estado.
    </p>
  );
}
