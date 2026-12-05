import { PartyPopper, Truck } from "lucide-react";
import { formatPrice } from "@/lib/format";
import { freeShippingProgress } from "@/lib/shipping";
import { cn } from "@/lib/utils";

/**
 * "Te faltan $ 23.000 para el envío gratis" con una barrita, o "¡Tenés envío
 * gratis!" al llegar. Solo con "Envío gratis desde un monto" prendido
 * (Configuración → Envío). La cuenta es la de src/lib/shipping.ts: productos
 * a precio de 1 pago, antes del cupón (lo mismo que cobra la base).
 */
export function FreeShippingBar({
  itemsSubtotal,
  shippingCost,
  freeFrom,
  className,
}: {
  itemsSubtotal: number;
  shippingCost: number;
  freeFrom: number | null;
  className?: string;
}) {
  const progress = freeShippingProgress(itemsSubtotal, { cost: shippingCost, freeFrom });
  if (!progress) return null;

  return (
    <div className={cn("flex flex-col gap-2 rounded-xl bg-brand-soft/60 px-3.5 py-3 text-sm", className)}>
      <p className="flex items-center gap-2 text-foreground" aria-live="polite">
        {progress.reached ? (
          <>
            <PartyPopper aria-hidden className="size-4 shrink-0 text-brand" />
            <span>
              <strong className="font-semibold">¡Tenés envío gratis!</strong> Si elegís envío a domicilio, no lo pagás.
            </span>
          </>
        ) : (
          <>
            <Truck aria-hidden className="size-4 shrink-0 text-brand" />
            <span>
              Te faltan <strong className="font-semibold tabular-nums">{formatPrice(progress.missing)}</strong> para el{" "}
              <strong className="font-semibold">envío gratis</strong>.
            </span>
          </>
        )}
      </p>
      <div
        role="progressbar"
        aria-label="Camino al envío gratis"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress.ratio * 100)}
        className="h-1.5 overflow-hidden rounded-full bg-white"
      >
        <div
          className="h-full rounded-full bg-brand transition-[width] duration-500 ease-out motion-reduce:transition-none"
          style={{ width: `${progress.ratio * 100}%` }}
        />
      </div>
    </div>
  );
}
