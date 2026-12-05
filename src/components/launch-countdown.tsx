"use client";

import { useEffect, useState } from "react";
import { countdownParts } from "@/lib/launch";
import { cn } from "@/lib/utils";

/**
 * Cuenta regresiva hasta la apertura de la tienda (src/lib/launch.ts).
 * Se dibuja recién en el navegador (con su reloj): así no hay diferencias
 * entre lo que armó el servidor y lo que ve el cliente.
 *
 * reloadAtZero: al llegar a cero, recarga la página ("Muy pronto" → el proxy
 * ya muestra la tienda). Unos segundos de margen por si el reloj del
 * cliente está adelantado.
 */
/**
 * Milisegundos que faltan para launchAt (null hasta que arranca en el
 * navegador). Con reloadAtZero recarga la página 3 s después de llegar a cero.
 */
export function useLaunchCountdown(launchAt: string, reloadAtZero = false): number | null {
  const target = Date.parse(launchAt);
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  const left = now === null ? null : target - now;
  const reached = left !== null && left <= 0;

  useEffect(() => {
    if (!reloadAtZero || !reached) return;
    const id = window.setTimeout(() => window.location.reload(), 3000);
    return () => window.clearTimeout(id);
  }, [reloadAtZero, reached]);

  return left;
}

export function LaunchCountdown({
  launchAt,
  reloadAtZero = false,
  className,
}: {
  launchAt: string;
  reloadAtZero?: boolean;
  className?: string;
}) {
  const left = useLaunchCountdown(launchAt, reloadAtZero);

  if (left === null) return <div className={cn("h-16", className)} aria-hidden />;
  if (left <= 0) {
    return (
      <p className={cn("text-center font-semibold", className)} role="status">
        ¡Ya abrimos! Cargando la tienda…
      </p>
    );
  }

  const p = countdownParts(left);
  const units = [
    { value: p.days, label: p.days === 1 ? "día" : "días" },
    { value: p.hours, label: p.hours === 1 ? "hora" : "horas" },
    { value: p.minutes, label: "min" },
    { value: p.seconds, label: "seg" },
  ];
  return (
    <div
      className={cn("flex justify-center gap-2 sm:gap-3", className)}
      role="timer"
      aria-label={`Faltan ${p.days} días, ${p.hours} horas y ${p.minutes} minutos`}
    >
      {units.map((u) => (
        <div
          key={u.label}
          className="flex min-w-16 flex-col items-center rounded-xl border bg-background px-3 py-2 sm:min-w-20"
        >
          <span className="text-2xl font-semibold tabular-nums sm:text-3xl">{String(u.value).padStart(2, "0")}</span>
          <span className="text-xs text-muted-foreground">{u.label}</span>
        </div>
      ))}
    </div>
  );
}
