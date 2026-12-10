"use client";

import { useEffect, useRef } from "react";
import { argentinaToday, newYearCountdown, type SeasonalThemeKey } from "@/lib/seasonal-themes";
import { SantaSleigh } from "./santa-sleigh";

/**
 * EL DESFILE de cada fecha: un personaje que cruza la pantalla de izquierda a
 * derecha cada ~30 segundos, justo debajo del encabezado (y de la franja,
 * mientras se ve). Todos son dibujos propios en SVG, sin imágenes:
 *
 *   Navidad          → Papá Noel en trineo (santa-sleigh.tsx)
 *   San Valentín     → corazón con alas
 *   Pascuas          → conejo que salta con un huevo
 *   Día del Niño     → globo aerostático de colores
 *   Primavera, Madre → mariposas
 *   Día del Amigo    → avioncitos de papel
 *   El resto         → avioneta con un cartel ("BLACK FRIDAY", "¡Feliz 2027!"…)
 *
 * El movimiento lo hace el CSS (animate-tema-parade y compañía en
 * globals.css). Con "reducir movimiento" no aparece (ThemeMotion ni se
 * dibuja).
 */

type Parade = {
  /** Ancho del dibujo en PC (px); en el celular va al 70 %. */
  width: number;
  art: () => React.ReactNode;
  /** Segundos por vuelta (cruza en el primer 45 %, después espera afuera). */
  duration?: number;
  /** Cuánto sube mientras cruza (px, negativo = sube). */
  rise?: number;
  /** Movimiento propio mientras vuela (flotar, saltar…). */
  motion?: string;
};

const PARADES: Record<SeasonalThemeKey, Parade> = {
  navidad: { width: 210, art: () => <SantaSleigh /> },
  "san-valentin": { width: 120, art: () => <WingedHeart />, rise: -30 },
  pascuas: { width: 90, art: () => <Bunny />, rise: 0, motion: "animate-tema-hop", duration: 32 },
  "dia-del-nino": { width: 80, art: () => <HotAirBalloon />, duration: 46, rise: -24, motion: "animate-tema-drift" },
  primavera: { width: 130, art: () => <Butterflies colors={["#f9a8d4", "#c4b5fd"]} />, motion: "animate-tema-drift" },
  "dia-de-la-madre": {
    width: 130,
    art: () => <Butterflies colors={["#f472b6", "#fb7185"]} />,
    motion: "animate-tema-drift",
  },
  "dia-del-amigo": { width: 150, art: () => <PaperPlanes /> },
  "black-friday": planeWith("BLACK FRIDAY", { banner: "#050505", text: "#f5d37a", border: "#d4af37", plane: "#d4af37" }),
  cyber: planeWith("SEMANA CYBER", { banner: "#070b1a", text: "#67e8f9", border: "#22d3ee", plane: "#0891b2" }),
  "hot-sale": planeWith("SEMANA HOT", { banner: "#dc2626", text: "#ffffff", border: "#fdba74", plane: "#c2410c" }),
  "dia-del-padre": planeWith("¡Feliz día, papá!", { banner: "#1e3a8a", text: "#ffffff", border: "#93c5fd", plane: "#2563eb" }),
  "fiestas-patrias": planeWith("¡Viva la Patria!", { banner: "#ffffff", text: "#1e3a5f", border: "#74acdf", plane: "#74acdf" }),
  "ano-nuevo": { ...planeWith("¡Feliz 2027!", NEW_YEAR_COLORS()), art: () => <NewYearPlane /> },
  aniversario: planeWith("¡Gracias por elegirnos!", { banner: "#c92728", text: "#ffffff", border: "#fecaca", plane: "#2b2b2b" }),
};

export function ThemeParade({ themeKey }: { themeKey: SeasonalThemeKey }) {
  const ref = useRef<HTMLDivElement>(null);
  const parade = PARADES[themeKey];

  // Siempre debajo del encabezado (que queda fijo arriba) y de la franja
  // mientras se ve: se recalcula al desplazarse y al cambiar el tamaño.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let frame = 0;
    const place = () => {
      frame = 0;
      const header = document.querySelector("header")?.getBoundingClientRect().bottom ?? 0;
      const strip = document.querySelector("[data-tema-strip]")?.getBoundingClientRect().bottom ?? 0;
      // + lo que sube al cruzar, así nunca se mete debajo del encabezado.
      el.style.top = `${Math.max(header, strip, 0) + 8 + Math.abs(parade.rise ?? -40)}px`;
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    place();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [parade.rise]);

  return (
    <div
      ref={ref}
      aria-hidden
      className="animate-tema-parade pointer-events-none fixed top-40 left-0 z-[26]"
      style={
        {
          "--parade-w": `${parade.width}px`,
          "--parade-dur": `${parade.duration ?? 28}s`,
          "--parade-rise": `${parade.rise ?? -40}px`,
        } as React.CSSProperties
      }
    >
      <div className="origin-left scale-[0.7] md:scale-100">
        <div className={parade.motion ?? "animate-tema-bob"} style={{ width: parade.width }}>
          {parade.art()}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Avioneta con cartel
// ---------------------------------------------------------------------------

type PlaneColors = { banner: string; text: string; border: string; plane: string };

function NEW_YEAR_COLORS(): PlaneColors {
  return { banner: "#0b1026", text: "#f5d37a", border: "#f5d37a", plane: "#d4af37" };
}

/** Ancho del cartel según el texto (en unidades del dibujo). */
function bannerWidth(text: string): number {
  return Math.max(90, text.length * 10 + 28);
}

function planeWith(text: string, colors: PlaneColors): Parade {
  return { width: bannerWidth(text) + 92, art: () => <PlaneBanner text={text} colors={colors} /> };
}

/** "¡Feliz 2027!" con el año que viene (o el que empieza hoy, el 1 de enero). */
function NewYearPlane() {
  const { year } = newYearCountdown(argentinaToday());
  return <PlaneBanner text={`¡Feliz ${year}!`} colors={NEW_YEAR_COLORS()} />;
}

function PlaneBanner({ text, colors }: { text: string; colors: PlaneColors }) {
  const bw = bannerWidth(text);
  const x0 = bw + 22; // donde empieza la avioneta
  return (
    <svg viewBox={`0 0 ${x0 + 72} 46`} className="h-auto w-full drop-shadow-[0_4px_6px_rgb(0_0_0/0.25)]">
      {/* Cartel (flamea) */}
      <g className="animate-tema-wave" style={{ transformBox: "fill-box", transformOrigin: "right center" }}>
        <rect x="1" y="9" width={bw} height="28" rx="3" fill={colors.banner} stroke={colors.border} strokeWidth="2" />
        <text
          x={bw / 2 + 1}
          y="28"
          textAnchor="middle"
          fill={colors.text}
          fontSize="15"
          fontWeight="800"
          fontFamily="system-ui, sans-serif"
          letterSpacing="1"
          textLength={bw - 24}
          lengthAdjust="spacingAndGlyphs"
        >
          {text}
        </text>
      </g>
      {/* Sogas */}
      <path d={`M${bw + 1} 13L${x0 + 2} 24M${bw + 1} 33L${x0 + 2} 24`} stroke="#57534e" strokeWidth="1" fill="none" />
      {/* Avioneta */}
      <g transform={`translate(${x0} 0)`}>
        <path d="M2 24L0 9H9L16 21Z" fill={colors.plane} />
        <path d="M4 22Q20 15 46 16Q60 17 64 24Q60 31 46 31L10 30Q3 29 4 22Z" fill={colors.plane} />
        <path d="M4 22Q20 15 46 16Q60 17 64 24Q40 22 4 22Z" fill="#ffffff" opacity="0.18" />
        <path d="M40 17Q48 17 52 22H40Z" fill="#bae6fd" />
        <path d="M33 31L35 37M37 31L35 37" stroke="#44403c" strokeWidth="1.2" />
        <circle cx="35" cy="38" r="3" fill="#292524" />
        <ellipse cx="28" cy="26" rx="15" ry="3.5" fill="#000000" opacity="0.25" />
        <circle cx="65" cy="24" r="2.6" fill="#44403c" />
        <ellipse
          className="animate-tema-prop"
          style={{ transformBox: "fill-box", transformOrigin: "center" }}
          cx="67"
          cy="24"
          rx="1.6"
          ry="11"
          fill="#a8a29e"
          opacity="0.85"
        />
      </g>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Corazón con alas (San Valentín)
// ---------------------------------------------------------------------------

function WingedHeart() {
  const wing = "M33 26C20 8 6 12 3 19C11 19 14 23 12 27C21 25 27 30 33 31Z";
  const flap = { transformBox: "fill-box", transformOrigin: "right center" } as const;
  return (
    <svg viewBox="0 0 120 64" className="h-auto w-full drop-shadow-[0_4px_6px_rgb(0_0_0/0.2)]">
      {/* Estela de corazoncitos */}
      <g fill="#fb7185">
        <path d="M8 40c-3-2-4-4-2-5.5 1-.7 2 0 2 .6 0-.6 1-1.3 2-.6 2 1.5 1 3.5-2 5.5z" opacity="0.5" />
        <path d="M20 32c-4-2.5-5-5-2.5-7 1.3-1 2.5 0 2.5.8 0-.8 1.2-1.8 2.5-.8 2.5 2 1.5 4.5-2.5 7z" opacity="0.7" />
      </g>
      <g transform="translate(30 0)">
        <path className="animate-tema-flap" style={flap} d={wing} fill="#ffffff" stroke="#fda4af" strokeWidth="1.2" />
        <g transform="translate(90 0) scale(-1 1)">
          <path className="animate-tema-flap" style={flap} d={wing} fill="#ffffff" stroke="#fda4af" strokeWidth="1.2" />
        </g>
        <path d="M45 54C18 37 22 14 36 14C41 14 45 18 45 22C45 18 49 14 54 14C68 14 72 37 45 54Z" fill="#e11d48" />
        <ellipse cx="38" cy="22" rx="4" ry="2.5" fill="#ffffff" opacity="0.45" transform="rotate(-30 38 22)" />
      </g>
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Conejo con un huevo (Pascuas)
// ---------------------------------------------------------------------------

function Bunny() {
  return (
    <svg viewBox="0 0 76 62" className="h-auto w-full drop-shadow-[0_4px_5px_rgb(0_0_0/0.2)]">
      <ellipse cx="44" cy="12" rx="3.6" ry="11" transform="rotate(-18 44 12)" fill="#f5f5f4" stroke="#d6d3d1" />
      <ellipse cx="44" cy="12" rx="1.6" ry="7.5" transform="rotate(-18 44 12)" fill="#fbcfe8" />
      <ellipse cx="51" cy="12" rx="3.6" ry="11" transform="rotate(8 51 12)" fill="#f5f5f4" stroke="#d6d3d1" />
      <ellipse cx="51" cy="12" rx="1.6" ry="7.5" transform="rotate(8 51 12)" fill="#fbcfe8" />
      <circle cx="14" cy="38" r="5.5" fill="#ffffff" stroke="#e7e5e4" />
      <ellipse cx="31" cy="41" rx="17" ry="13" fill="#f5f5f4" stroke="#d6d3d1" />
      <circle cx="49" cy="29" r="10.5" fill="#f5f5f4" stroke="#d6d3d1" />
      <circle cx="53" cy="27" r="1.4" fill="#292524" />
      <circle cx="59.2" cy="30.5" r="1.6" fill="#f472b6" />
      <circle cx="54" cy="33" r="2.2" fill="#fbcfe8" opacity="0.7" />
      <ellipse cx="36" cy="54" rx="8" ry="3.2" fill="#e7e5e4" />
      {/* Huevo decorado */}
      <ellipse cx="64" cy="46" rx="6" ry="7.5" fill="#fcd34d" />
      <path d="M58.4 44l2.2-2 2.2 2 2.2-2 2.2 2 2.2-2" stroke="#ec4899" strokeWidth="1.3" fill="none" />
      <path d="M58.6 49h10.8" stroke="#60a5fa" strokeWidth="1.3" />
      <ellipse cx="54" cy="44" rx="4" ry="3" fill="#f5f5f4" stroke="#d6d3d1" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Globo aerostático (Día del Niño)
// ---------------------------------------------------------------------------

function HotAirBalloon() {
  const stripes = ["#ef4444", "#f59e0b", "#facc15", "#22c55e", "#3b82f6", "#a855f7", "#ec4899"];
  const envelope = "M35 4C12 4 4 22 8 38C12 52 26 60 28 66H42C44 60 58 52 62 38C66 22 58 4 35 4Z";
  return (
    <svg viewBox="0 0 70 96" className="h-auto w-full drop-shadow-[0_5px_6px_rgb(0_0_0/0.2)]">
      <defs>
        <clipPath id="hd-globo">
          <path d={envelope} />
        </clipPath>
      </defs>
      <g clipPath="url(#hd-globo)">
        {stripes.map((c, i) => (
          <rect key={c} x={4 + i * 9} y="0" width="9" height="70" fill={c} />
        ))}
        <ellipse cx="24" cy="22" rx="7" ry="12" fill="#ffffff" opacity="0.25" />
      </g>
      <path d={envelope} fill="none" stroke="#7c2d12" strokeOpacity="0.25" />
      <path d="M29 66L30 80M41 66L40 80" stroke="#78350f" strokeWidth="1.2" />
      <rect x="26" y="79" width="18" height="12" rx="2" fill="#a16207" />
      <path d="M26 83H44M26 87H44" stroke="#713f12" strokeWidth="0.8" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Mariposas (Primavera, Día de la Madre)
// ---------------------------------------------------------------------------

function Butterflies({ colors }: { colors: [string, string] }) {
  return (
    <svg viewBox="0 0 130 70" className="h-auto w-full drop-shadow-[0_3px_4px_rgb(0_0_0/0.18)]">
      <path d="M0 50Q20 30 40 46T80 30" stroke="#a8a29e" strokeWidth="1" strokeDasharray="2 4" fill="none" />
      <Butterfly x={76} y={6} color={colors[0]} />
      <Butterfly x={38} y={30} color={colors[1]} small />
    </svg>
  );
}

function Butterfly({ x, y, color, small = false }: { x: number; y: number; color: string; small?: boolean }) {
  const flap = { transformBox: "fill-box", transformOrigin: "right center" } as const;
  const wings = (
    <g className="animate-tema-flap-x" style={flap}>
      <path d="M19 15C8 2 0 6 3 14C5 19 13 19 19 17Z" fill={color} />
      <path d="M19 18C10 20 6 28 11 30C15 31 18 25 19 20Z" fill={color} opacity="0.85" />
      <circle cx="9" cy="11" r="2" fill="#ffffff" opacity="0.6" />
    </g>
  );
  return (
    <g transform={`translate(${x} ${y}) scale(${small ? 0.8 : 1})`}>
      {wings}
      <g transform="translate(40 0) scale(-1 1)">{wings}</g>
      <ellipse cx="20" cy="18" rx="1.8" ry="9" fill="#3f3f46" />
      <path d="M19 10Q16 3 13 2M21 10Q24 3 27 2" stroke="#3f3f46" strokeWidth="0.9" fill="none" />
    </g>
  );
}

// ---------------------------------------------------------------------------
// Avioncitos de papel (Día del Amigo)
// ---------------------------------------------------------------------------

function PaperPlanes() {
  const plane = (x: number, y: number, edge: string) => (
    <g transform={`translate(${x} ${y})`}>
      <path d="M0 6L40 18L12 19Z" fill="#ffffff" stroke={edge} strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M0 30L40 18L12 19Z" fill="#e2e8f0" stroke={edge} strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M12 19L16 25" stroke={edge} strokeWidth="1" />
    </g>
  );
  return (
    <svg viewBox="0 0 150 60" className="h-auto w-full drop-shadow-[0_3px_4px_rgb(0_0_0/0.18)]">
      <path
        d="M0 44Q30 56 50 40Q64 28 52 24Q40 22 48 36Q58 50 90 34"
        stroke="#7c3aed"
        strokeOpacity="0.5"
        strokeWidth="1.4"
        strokeDasharray="3 4"
        fill="none"
      />
      <path d="M4 18Q40 4 100 12" stroke="#0f766e" strokeOpacity="0.45" strokeWidth="1.4" strokeDasharray="3 4" fill="none" />
      {plane(100, 0, "#0f766e")}
      {plane(88, 22, "#7c3aed")}
      <path d="M78 22c-3-2-4-4-2-5.5 1-.7 2 0 2 .6 0-.6 1-1.3 2-.6 2 1.5 1 3.5-2 5.5z" fill="#facc15" />
    </svg>
  );
}

