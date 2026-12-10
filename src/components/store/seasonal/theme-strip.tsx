"use client";

import { useSyncExternalStore } from "react";
import { cn } from "cn";
import { useReducedMotion } from "./theme-context";
import {
  argentinaToday,
  formatCountdown,
  newYearCountdown,
  themeEndsAt,
  themeInfo,
  type SeasonalThemeKey,
} from "@/lib/seasonal-themes";

/**
 * FRANJA DE LA FECHA ESPECIAL, debajo del menú (en toda la tienda, en lugar
 * de la barra roja de anuncios): una cinta que corre con el estilo de cada
 * fecha, que intercala el mensaje de la fecha (el del panel o el de siempre)
 * con los anuncios de la barra ("BLACK FRIDAY ✦ ENVÍOS A TODO EL PAÍS ✦ …").
 * Año Nuevo: "Se acerca 2027 · faltan 5 días". Promos (Black Friday, Cyber,
 * Hot Sale): "Termina en 1 d 04:12:33" quieto a la izquierda.
 *
 * Se frena con el mouse o el foco del teclado. Con "reducir movimiento" no
 * corre: muestra el mensaje de la fecha, fijo y centrado.
 */

type StripStyle = {
  /** Fondo y color del texto. */
  className: string;
  /** Separador entre mensajes. */
  sep: string;
  /** Fondo del costado izquierdo, detrás de la cuenta regresiva. */
  fade?: string;
};

const STYLES: Record<SeasonalThemeKey, StripStyle> = {
  "san-valentin": { className: "bg-gradient-to-r from-[#9d174d] via-[#db2777] to-[#9d174d] text-white", sep: "♥" },
  pascuas: {
    className: "bg-[repeating-linear-gradient(90deg,#fef3c7_0_40px,#fce7f3_40px_80px,#dbeafe_80px_120px,#dcfce7_120px_160px)] text-[#5b3a1a]",
    sep: "🐣",
  },
  "hot-sale": {
    className: "border-y border-[#fdba74]/40 bg-gradient-to-r from-[#7c2d12] via-[#dc2626] to-[#7c2d12] text-[#fff7ed]",
    sep: "🔥",
    fade: "from-[#7c2d12] via-[#7c2d12]/90",
  },
  "dia-del-padre": { className: "bg-gradient-to-r from-[#172554] via-[#1d4ed8] to-[#172554] text-white", sep: "★" },
  "fiestas-patrias": {
    className: "bg-[linear-gradient(#74acdf_0_22%,#ffffff_22%_78%,#74acdf_78%)] text-[#1e3a5f]",
    // Sol de Mayo (Windows no dibuja la bandera 🇦🇷: sale "AR").
    sep: "☀️",
  },
  "dia-del-amigo": { className: "bg-gradient-to-r from-[#0f766e] via-[#7c3aed] to-[#0f766e] text-white", sep: "✦" },
  "dia-del-nino": {
    className:
      "bg-[linear-gradient(90deg,#dc2626,#d97706,#ca8a04,#16a34a,#2563eb,#7c3aed)] text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.45)]",
    sep: "🎈",
  },
  primavera: { className: "bg-gradient-to-r from-[#fbcfe8] via-[#fef9c3] to-[#bbf7d0] text-[#831843]", sep: "🌸" },
  "dia-de-la-madre": { className: "bg-gradient-to-r from-[#831843] via-[#db2777] to-[#831843] text-white", sep: "💐" },
  cyber: {
    className: "border-y border-[#22d3ee]/40 bg-[#070b1a] text-[#a5f3fc]",
    sep: "⚡",
    fade: "from-[#070b1a] via-[#070b1a]/90",
  },
  "black-friday": {
    className: "border-y border-[#d4af37]/50 bg-[#050505] text-[#f5d37a]",
    sep: "✦",
    fade: "from-black via-black/90",
  },
  navidad: {
    className: "border-y border-[#fde68a]/30 bg-gradient-to-r from-[#14532d] via-[#9f1d1e] to-[#14532d] text-white",
    sep: "❄",
  },
  "ano-nuevo": {
    className: "border-y border-[#f5d37a]/40 bg-gradient-to-r from-[#0b1026] via-[#1e1b4b] to-[#0b1026] text-[#f5d37a]",
    sep: "✦",
  },
  aniversario: { className: "bg-[#c92728] text-white", sep: "♥" },
};

export function ThemeStrip({
  themeKey,
  message,
  endsOn,
  announcements = [],
}: {
  themeKey: SeasonalThemeKey;
  message: string | null;
  /** Último día: con él, las promos muestran "Termina en …". */
  endsOn?: string | null;
  /** Mensajes de la barra de anuncios, intercalados con el de la fecha. */
  announcements?: string[];
}) {
  const style = STYLES[themeKey];
  const info = themeInfo(themeKey);
  const reduced = useReducedMotion();
  const today = useSyncExternalStore(noopSubscribe, () => argentinaToday(), () => null);
  const text = themeKey === "ano-nuevo" ? newYearText(message, today) : (message ?? info.defaultMessage);
  const countdown = info.countdown && endsOn ? <PromoCountdown endsOn={endsOn} /> : null;

  return (
    <div className={cn("relative overflow-hidden", style.className)}>
      {reduced ? (
        <p className="flex min-h-11 flex-wrap items-center justify-center gap-x-3 gap-y-1 px-12 py-2 text-center text-sm font-extrabold tracking-[0.12em] uppercase md:min-h-12 md:text-base">
          <span>{text}</span>
          {countdown}
        </p>
      ) : (
        <>
          <Marquee
            items={interleave(text, announcements)}
            sep={style.sep}
            neon={themeKey === "cyber"}
            label={[text, ...announcements].join(". ")}
          />
          {/* La cuenta regresiva queda quieta, a la izquierda, sobre la cinta. */}
          {countdown && (
            <div
              className={cn(
                "pointer-events-none absolute inset-y-0 left-0 flex items-center bg-gradient-to-r to-transparent pr-10 pl-3 md:pl-5",
                style.fade ?? "from-black/70 via-black/50",
              )}
            >
              {countdown}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** "FECHA · anuncio 1 · FECHA · anuncio 2 …" (sin anuncios: la fecha sola). */
function interleave(theme: string, announcements: string[]): { text: string; theme: boolean }[] {
  if (announcements.length === 0) return [{ text: theme, theme: true }];
  return announcements.flatMap((a) => [
    { text: theme, theme: true },
    { text: a, theme: false },
  ]);
}

/**
 * Cinta que corre: la secuencia se repite hasta llenar pantallas anchas y va
 * dos veces seguidas, desplazada a la mitad (vuelve a empezar sin salto).
 */
function Marquee({
  items,
  sep,
  neon,
  label,
}: {
  items: { text: string; theme: boolean }[];
  sep: string;
  neon: boolean;
  label: string;
}) {
  const repeat = Math.max(1, Math.ceil(8 / items.length));
  const sequence = Array.from({ length: repeat }, () => items).flat();
  // Velocidad pareja: más texto → más segundos por vuelta.
  const chars = sequence.reduce((n, i) => n + i.text.length, 0);
  const duration = Math.max(30, Math.round(chars * 0.3));

  const row = (
    <ul className="flex shrink-0 items-center">
      {sequence.map((item, i) => (
        <li key={i} className="flex items-center gap-6 pr-6 whitespace-nowrap">
          <span
            className={cn(
              item.theme ? "font-extrabold tracking-[0.2em]" : "font-semibold tracking-[0.12em] opacity-90",
              neon && item.theme && "animate-tema-glitch inline-block",
            )}
          >
            {item.text}
          </span>
          <span aria-hidden className="opacity-70">
            {sep}
          </span>
        </li>
      ))}
    </ul>
  );
  return (
    <div
      // Enfocable: con Tab se frena (para leer tranquilo).
      tabIndex={0}
      role="region"
      aria-label="Anuncios"
      className="group flex min-h-11 items-center text-sm uppercase outline-none focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:ring-inset md:min-h-12 md:text-base"
    >
      <p className="sr-only">{label}</p>
      <div
        aria-hidden
        className="animate-tema-marquee flex w-max group-hover:[animation-play-state:paused] group-focus-visible:[animation-play-state:paused]"
        style={{ "--duration": `${duration}s` } as React.CSSProperties}
      >
        {row}
        {row}
      </div>
    </div>
  );
}

/**
 * "Termina en 1 d 04:12:33", se actualiza cada segundo. La hora la pone el
 * navegador: el servidor no manda nada (la página está en caché).
 */
function PromoCountdown({ endsOn }: { endsOn: string }) {
  const now = useSyncExternalStore(subscribeSecond, () => Math.floor(Date.now() / 1000) * 1000, () => null);
  if (now === null) return null;
  const left = formatCountdown(themeEndsAt(endsOn), now);
  if (!left) return null;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-black/35 px-3 py-0.5 font-sans text-xs font-bold tracking-wide whitespace-nowrap text-white tabular-nums normal-case ring-1 ring-white/25 md:text-sm">
      <span className="font-medium">Termina en</span> {left}
    </span>
  );
}

function subscribeSecond(onChange: () => void) {
  const id = window.setInterval(onChange, 1000);
  return () => window.clearInterval(id);
}

/**
 * "Se acerca 2027 · faltan 5 días". La fecha la pone el navegador (las
 * páginas están en caché): mientras tanto, "Se acerca el año nuevo".
 */
function newYearText(message: string | null, today: string | null): string {
  if (!today) return message ?? "Se acerca el año nuevo";
  const { year, days } = newYearCountdown(today);
  if (days === 0) return message ?? `¡Feliz ${year}!`;
  const left = days === 1 ? "falta 1 día" : `faltan ${days} días`;
  return `${message ?? `Se acerca ${year}`} · ${left}`;
}

function noopSubscribe() {
  return () => {};
}
