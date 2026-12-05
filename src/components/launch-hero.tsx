"use client";

import type { CSSProperties } from "react";
import { CalendarPlus, PartyPopper, Sparkles } from "lucide-react";
import { countdownParts, launchPhase, type LaunchPhase } from "@/lib/launch";
import { cn } from "@/lib/utils";
import { useLaunchCountdown } from "./launch-countdown";

/**
 * Gran apertura: el bloque rojo de la página "Muy pronto" cuando hay una
 * fecha programada (tarjeta "Lanzamiento" del panel).
 *
 *   - Cuenta regresiva grande; cada número que cambia entra con una animación.
 *   - El título se pone más intenso a medida que se acerca (launchPhase).
 *   - "Agendalo": abre Google Calendar con el evento cargado.
 *   - Al llegar a cero: papelitos, "¡Ya abrimos!" y recarga la página (el
 *     proxy ya muestra la tienda).
 * Sin animaciones si el sistema pide reducir el movimiento (globals.css).
 */

const TITLES: Record<LaunchPhase, string> = {
  days: "¡Se viene la tienda online!",
  hours: "¡Ya casi! Faltan horas",
  lastHour: "¡Última hora! Preparate",
  lastMinute: "¡Ahora sí! Contamos juntos",
  open: "¡Ya abrimos!",
};

export function LaunchHero({
  launchAt,
  dateText,
  calendarUrl,
}: {
  launchAt: string;
  /** "domingo 6 de diciembre a las 10:00" (armado en el servidor). */
  dateText: string;
  calendarUrl: string | null;
}) {
  const left = useLaunchCountdown(launchAt, true);
  // Antes de arrancar en el navegador se muestra la etapa "days" con guiones.
  const phase = left === null ? "days" : launchPhase(left);
  const open = phase === "open";

  return (
    <section
      aria-labelledby="lanzamiento"
      className="relative isolate overflow-hidden rounded-3xl bg-gradient-to-br from-brand via-brand to-brand-hover px-4 py-8 text-center text-white shadow-xl shadow-brand/25 sm:px-10 sm:py-12"
    >
      <Twinkles />

      <div className="flex flex-col items-center gap-5">
        <span className="animate-launch-glow inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1.5 text-xs font-semibold tracking-[0.12em] uppercase ring-1 ring-white/30">
          <Sparkles aria-hidden className="size-3.5" />
          Gran apertura online
        </span>

        <div className="flex flex-col gap-2">
          <h2 id="lanzamiento" className="font-display text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl">
            {TITLES[phase]}
          </h2>
          <p className="text-base text-white/90 sm:text-lg">
            {open ? "Cargando la tienda…" : <>Abrimos el <strong className="font-semibold text-white">{dateText}</strong></>}
          </p>
        </div>

        {open ? (
          <div role="status" className="flex flex-col items-center gap-2 py-2">
            <PartyPopper aria-hidden className="size-14 sm:size-16" />
            <p className="text-lg font-semibold">¡Bienvenidos a Home Deko online!</p>
            <Confetti />
          </div>
        ) : (
          <Countdown left={left} lastMinute={phase === "lastMinute"} />
        )}

        {!open && (
          <p className="max-w-md text-sm leading-6 text-white/90 sm:text-[15px]">
            Ese día vas a poder comprar todo para tu casa desde acá: bazar, blanquería y deco, con envío a domicilio o
            retiro en el local.
          </p>
        )}

        {!open && calendarUrl && (
          <a
            href={calendarUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-brand shadow-sm transition hover:scale-[1.03] hover:bg-white/95 focus-visible:ring-4 focus-visible:ring-white/50 focus-visible:outline-none motion-reduce:transition-none motion-reduce:hover:scale-100"
          >
            <CalendarPlus aria-hidden className="size-4" />
            Agendalo en tu calendario
            <span className="sr-only">(se abre en otra pestaña)</span>
          </a>
        )}
      </div>
    </section>
  );
}

function Countdown({ left, lastMinute }: { left: number | null; lastMinute: boolean }) {
  const p = left === null ? null : countdownParts(left);
  const units = [
    { key: "d", value: p?.days, label: p?.days === 1 ? "día" : "días" },
    { key: "h", value: p?.hours, label: p?.hours === 1 ? "hora" : "horas" },
    { key: "m", value: p?.minutes, label: "min" },
    { key: "s", value: p?.seconds, label: "seg" },
  ];

  return (
    <div
      role="timer"
      aria-label={p ? `Faltan ${p.days} días, ${p.hours} horas y ${p.minutes} minutos` : "Cuenta regresiva"}
      className="grid w-full max-w-md grid-cols-4 gap-2 sm:gap-3"
    >
      {units.map((u) => {
        const text = u.value === undefined ? "--" : String(u.value).padStart(2, "0");
        const highlight = lastMinute && u.key === "s";
        return (
          <div
            key={u.key}
            className={cn(
              "flex flex-col items-center gap-1 overflow-hidden rounded-2xl bg-white px-1 pt-3 pb-2 text-foreground shadow-lg shadow-black/10 sm:pt-4",
              highlight && "ring-4 ring-white/60",
            )}
          >
            {/* key = el valor: cada vez que cambia, el número entra animado. */}
            <span
              key={text}
              aria-hidden
              className="animate-launch-digit font-display text-4xl leading-none font-semibold text-brand lining-nums tabular-nums sm:text-5xl"
            >
              {text}
            </span>
            <span aria-hidden className="text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase sm:text-xs">
              {u.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Destellos que titilan en el fondo rojo (decorativos). */
const SPARKS = [
  { top: "10%", left: "8%", size: 14, delay: "0s" },
  { top: "18%", left: "88%", size: 18, delay: "0.6s" },
  { top: "62%", left: "5%", size: 12, delay: "1.2s" },
  { top: "78%", left: "92%", size: 14, delay: "0.3s" },
  { top: "40%", left: "95%", size: 10, delay: "1.7s" },
  { top: "86%", left: "14%", size: 16, delay: "0.9s" },
  { top: "6%", left: "55%", size: 10, delay: "2.1s" },
];

function Twinkles() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
      <div className="absolute -top-24 -left-24 size-64 rounded-full bg-white/10 blur-3xl" />
      <div className="absolute -right-20 -bottom-28 size-72 rounded-full bg-black/15 blur-3xl" />
      {SPARKS.map((s, i) => (
        <Sparkles
          key={i}
          className="animate-launch-twinkle absolute text-white/80"
          style={{ top: s.top, left: s.left, width: s.size, height: s.size, animationDelay: s.delay }}
        />
      ))}
    </div>
  );
}

/** Papelitos que caen por toda la pantalla al llegar a cero (decorativos). */
const CONFETTI_COLORS = ["#C92728", "#1D1A18", "#F5C451", "#FBEEEE", "#FFFFFF", "#E85D5E"];

function Confetti() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {Array.from({ length: 70 }, (_, i) => {
        const style = {
          left: `${(i * 37) % 100}%`,
          width: 6 + (i % 4) * 2,
          height: 10 + (i % 3) * 4,
          backgroundColor: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
          borderRadius: i % 5 === 0 ? "9999px" : "2px",
          "--delay": `${(i % 14) * 0.09}s`,
          "--duration": `${2.4 + (i % 6) * 0.3}s`,
          "--drift": `${((i * 53) % 160) - 80}px`,
          "--spin": `${360 + (i % 4) * 180}deg`,
        } as CSSProperties;
        return <span key={i} className="animate-launch-confetti absolute -top-4 block" style={style} />;
      })}
    </div>
  );
}
