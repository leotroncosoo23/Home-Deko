"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { themeInfo } from "@/lib/seasonal-themes";
import { useReducedMotion, useSeasonalTheme } from "./theme-context";

/**
 * FESTEJO AL COMPRAR: en una fecha especial, cuando el pago de un pedido
 * queda aprobado, la página del pedido festeja unos segundos con las
 * animaciones de la fecha (nieve, fuegos artificiales, corazones…) y un
 * cartelito "¡Gracias por tu compra! 🎄".
 *
 * Solo una vez por pedido y pestaña (sessionStorage), solo si el pedido es
 * reciente (el regreso del pago, igual que ClearCartOnApproved) y nunca con
 * "reducir movimiento".
 */

const ThemeMotion = dynamic(() => import("./theme-motion").then((m) => m.ThemeMotion), { ssr: false });

const RECENT_MS = 3 * 60 * 60 * 1000;
const DURATION_MS = 7000;

export function PurchaseCelebration({ orderId, createdAt }: { orderId: string; createdAt: string }) {
  const { key } = useSeasonalTheme();
  const reduced = useReducedMotion();
  const [on, setOn] = useState(false);

  useEffect(() => {
    if (!key || reduced) return;
    if (Date.now() - new Date(createdAt).getTime() > RECENT_MS) return;
    const mark = `hd_festejo_${orderId}`;
    if (readMark(mark)) return;
    // La marca se pone al arrancar (no antes): si el efecto se cancela y
    // vuelve a correr, el festejo igual sale.
    const start = window.setTimeout(() => {
      writeMark(mark);
      setOn(true);
    }, 300);
    const stop = window.setTimeout(() => setOn(false), 300 + DURATION_MS);
    return () => {
      window.clearTimeout(start);
      window.clearTimeout(stop);
    };
  }, [key, reduced, orderId, createdAt]);

  if (!on || !key || reduced) return null;
  const info = themeInfo(key);

  return (
    <div aria-hidden>
      <ThemeMotion themeKey={key} intensity={1.6} />
      <div className="pointer-events-none fixed inset-x-0 top-24 z-[27] flex justify-center px-4">
        <p className="animate-in rounded-full bg-[#2b2b2b] px-5 py-2.5 text-base font-semibold text-white shadow-xl duration-500 fade-in zoom-in-95">
          ¡Gracias por tu compra! {info.emoji}
        </p>
      </div>
    </div>
  );
}

function readMark(mark: string): boolean {
  try {
    return sessionStorage.getItem(mark) !== null;
  } catch {
    return false;
  }
}
function writeMark(mark: string) {
  try {
    sessionStorage.setItem(mark, "1");
  } catch {
    // Sin sessionStorage: se festeja igual (a lo sumo, otra vez al recargar).
  }
}
