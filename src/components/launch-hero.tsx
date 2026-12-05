"use client";

import { useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { CalendarPlus, ChevronDown, PartyPopper, Sparkles } from "lucide-react";
import { countdownParts, launchAndroidCalendarIntent, launchPhase, type LaunchPhase } from "@/lib/launch";
import { cn } from "@/lib/utils";
import { useLaunchCountdown } from "./launch-countdown";
import { WhatsAppIcon } from "./store/whatsapp-icon";

/**
 * Gran apertura: la página "Muy pronto" a PANTALLA COMPLETA cuando hay una
 * fecha programada (tarjeta "Lanzamiento" del panel).
 *
 *   - Fondo rojo con brillos que se mueven y destellos que suben.
 *   - Logo blanco (es el <h1> "Home Deko": lo pasa la página en `logo`).
 *   - Cuenta regresiva grande; cada número que cambia entra animado.
 *   - El título se pone más intenso a medida que se acerca (launchPhase).
 *   - "Avisame por WhatsApp" (canal) y "Agendalo en tu calendario" (StayTuned).
 *   - Al llegar a cero: papelitos, "¡Ya abrimos!" y recarga la página (el
 *     proxy ya muestra la tienda).
 *   - "Conocé más" baja al resto de la página.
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
  storeUrl,
  whatsappChannelUrl,
  logo,
  moreHref,
}: {
  launchAt: string;
  /** "domingo 6 de diciembre a las 10:00" (armado en el servidor). */
  dateText: string;
  /** Google Calendar con el evento cargado (para la compu). */
  calendarUrl: string | null;
  /** URL pública de la tienda (va en el evento del calendario). */
  storeUrl: string | null;
  /** Canal de WhatsApp de Home Deko ("Avisame por WhatsApp"). */
  whatsappChannelUrl: string | null;
  /** El <h1> con el logo blanco. */
  logo: ReactNode;
  /** Ancla del resto de la página ("#que-es"). */
  moreHref: string;
}) {
  const left = useLaunchCountdown(launchAt, true);
  // Antes de arrancar en el navegador se muestra la etapa "days" con guiones.
  const phase = left === null ? "days" : launchPhase(left);
  const open = phase === "open";

  return (
    <section
      aria-labelledby="lanzamiento"
      className="relative isolate flex min-h-svh flex-col overflow-hidden bg-[#a81f20] text-white"
    >
      <Backdrop />

      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center gap-6 px-4 pt-8 pb-4 text-center sm:gap-8 sm:pt-12">
        {logo}

        <span className="animate-launch-glow inline-flex items-center gap-1.5 rounded-full bg-white/15 px-4 py-1.5 text-xs font-semibold tracking-[0.14em] uppercase ring-1 ring-white/35 backdrop-blur-sm sm:text-sm">
          <Sparkles aria-hidden className="size-3.5 sm:size-4" />
          Gran apertura online
        </span>

        <div className="flex flex-col gap-3">
          <h2
            id="lanzamiento"
            className="font-display text-4xl leading-[1.05] font-semibold tracking-tight text-balance drop-shadow-sm sm:text-6xl lg:text-7xl"
          >
            {TITLES[phase]}
          </h2>
          <p className="text-base text-white/90 sm:text-xl">
            {open ? (
              "Cargando la tienda…"
            ) : (
              <>
                Abrimos el <strong className="font-semibold text-white">{dateText}</strong>
              </>
            )}
          </p>
        </div>

        {open ? (
          <div role="status" className="flex flex-col items-center gap-3 py-4">
            <PartyPopper aria-hidden className="size-16 sm:size-24" />
            <p className="text-xl font-semibold sm:text-2xl">¡Bienvenidos a Home Deko online!</p>
            <Confetti />
          </div>
        ) : (
          <Countdown left={left} lastMinute={phase === "lastMinute"} />
        )}

        {!open && (
          <p className="max-w-xl text-sm leading-6 text-white/90 sm:text-lg sm:leading-8">
            Ese día vas a poder comprar todo para tu casa desde acá: bazar, blanquería y deco, con envío a domicilio o
            retiro en el local.
          </p>
        )}

        {!open && (
          <StayTuned
            whatsappChannelUrl={whatsappChannelUrl}
            googleUrl={calendarUrl}
            launchAt={launchAt}
            storeUrl={storeUrl}
          />
        )}
      </div>

      {!open && (
        <a
          href={moreHref}
          className="mx-auto mb-5 flex flex-col items-center gap-0.5 rounded-lg px-3 py-1 text-xs font-medium tracking-[0.1em] text-white/85 uppercase hover:text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
        >
          Conocé más
          <ChevronDown aria-hidden className="size-5 motion-safe:animate-bounce" />
        </a>
      )}
    </section>
  );
}

/**
 * Lo que se ve una fracción de segundo mientras llega la apertura (se lee
 * fresca de la base): el mismo fondo rojo, el logo y la cuenta con guiones.
 */
export function LaunchHeroShell({ logo }: { logo: ReactNode }) {
  return (
    <section aria-busy className="relative isolate flex min-h-svh flex-col overflow-hidden bg-[#a81f20] text-white">
      <Backdrop />
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center gap-6 px-4 pt-8 pb-4 text-center sm:gap-8 sm:pt-12">
        {logo}
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-4 py-1.5 text-xs font-semibold tracking-[0.14em] uppercase ring-1 ring-white/35 sm:text-sm">
          <Sparkles aria-hidden className="size-3.5 sm:size-4" />
          Gran apertura online
        </span>
        <Countdown left={null} lastMinute={false} />
      </div>
    </section>
  );
}

/** Archivo de calendario de la apertura (src/app/api/apertura/route.ts). */
const ICS_URL = "/api/apertura";

/** El dispositivo no cambia mientras la página está abierta: no hay nada que escuchar. */
function subscribeNoop() {
  return () => {};
}

type Device = "apple" | "android" | "other";

/** iPhone/iPad (el iPad nuevo se presenta como Mac, pero con pantalla táctil), Android u otro. */
function detectDevice(): Device {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "apple";
  if (/Android/i.test(ua)) return "android";
  return "other";
}

/**
 * Cómo enterarse de la apertura, sin iniciar sesión en ningún lado:
 *   1. "Avisame por WhatsApp" (botón grande): sumarse al canal de Home Deko.
 *   2. "Agendalo en tu calendario" (link): con todo cargado, en la app del
 *      celular, que ya tiene la cuenta iniciada:
 *        - iPhone/iPad: el archivo .ics → "Agregar al calendario".
 *        - Android: abre la app de calendario en "Nuevo evento"; si no
 *          puede, baja el .ics (launchAndroidCalendarIntent).
 *        - Compu: Google Calendar en la web (o el .ics si no hay link).
 * Ninguna página puede agendar sin que la persona lo confirme: esto es lo más corto.
 */
function StayTuned({
  whatsappChannelUrl,
  googleUrl,
  launchAt,
  storeUrl,
}: {
  whatsappChannelUrl: string | null;
  googleUrl: string | null;
  launchAt: string;
  storeUrl: string | null;
}) {
  // En el servidor no se sabe el dispositivo: arranca como compu y, ya en el
  // navegador, cambia al link del celular.
  const device = useSyncExternalStore(subscribeNoop, detectDevice, (): Device => "other");

  let calendar: { href: string; newTab: boolean };
  if (device === "android") {
    const intent = launchAndroidCalendarIntent(launchAt, storeUrl, `${window.location.origin}${ICS_URL}`);
    calendar = { href: intent ?? ICS_URL, newTab: false };
  } else if (device === "other" && googleUrl) {
    calendar = { href: googleUrl, newTab: true };
  } else {
    calendar = { href: ICS_URL, newTab: false };
  }

  const buttonClass =
    "inline-flex h-12 items-center gap-2.5 rounded-full bg-white px-6 text-sm font-semibold text-foreground shadow-lg shadow-black/20 transition hover:scale-[1.04] focus-visible:ring-4 focus-visible:ring-white/50 focus-visible:outline-none motion-reduce:transition-none motion-reduce:hover:scale-100 sm:h-14 sm:px-8 sm:text-base";
  const linkClass =
    "inline-flex items-center gap-1.5 rounded text-sm text-white/90 underline underline-offset-4 hover:text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none sm:text-base";
  const calendarLink = (
    <a
      href={calendar.href}
      {...(calendar.newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className={whatsappChannelUrl ? linkClass : buttonClass}
    >
      <CalendarPlus aria-hidden className="size-4 shrink-0" />
      Agendalo en tu calendario
      {calendar.newTab && <span className="sr-only">(se abre en otra pestaña)</span>}
    </a>
  );

  return (
    <div className="flex flex-col items-center gap-4">
      {whatsappChannelUrl && (
        <div className="flex flex-col items-center gap-2">
          <a href={whatsappChannelUrl} target="_blank" rel="noopener noreferrer" className={buttonClass}>
            <WhatsAppIcon className="size-6 text-[#25D366]" />
            Avisame por WhatsApp
            <span className="sr-only">(canal de Home Deko, se abre en otra pestaña)</span>
          </a>
          <p className="text-xs text-white/85 sm:text-sm">Seguí nuestro canal y te avisamos apenas abrimos.</p>
        </div>
      )}
      {calendarLink}
    </div>
  );
}

function Countdown({ left, lastMinute }: { left: number | null; lastMinute: boolean }) {
  const p = left === null ? null : countdownParts(left);
  const units = [
    { key: "d", value: p?.days, label: p?.days === 1 ? "día" : "días" },
    { key: "h", value: p?.hours, label: p?.hours === 1 ? "hora" : "horas" },
    { key: "m", value: p?.minutes, label: "minutos" },
    { key: "s", value: p?.seconds, label: "segundos" },
  ];

  return (
    <div
      role="timer"
      aria-label={p ? `Faltan ${p.days} días, ${p.hours} horas y ${p.minutes} minutos` : "Cuenta regresiva"}
      className="grid w-full max-w-sm grid-cols-4 gap-2 sm:max-w-3xl sm:gap-5"
    >
      {units.map((u) => {
        const text = u.value === undefined ? "--" : String(u.value).padStart(2, "0");
        const highlight = lastMinute && u.key === "s";
        return (
          <div
            key={u.key}
            className={cn(
              "flex flex-col items-center gap-1 overflow-hidden rounded-2xl bg-white px-1 pt-3 pb-2 text-foreground shadow-xl shadow-black/20 sm:gap-2 sm:rounded-3xl sm:pt-6 sm:pb-4",
              highlight && "scale-105 ring-4 ring-white/60",
            )}
          >
            {/* key = el valor: cada vez que cambia, el número entra animado. */}
            <span
              key={text}
              aria-hidden
              className="animate-launch-digit font-display text-4xl leading-none font-semibold text-brand lining-nums tabular-nums sm:text-7xl lg:text-8xl"
            >
              {text}
            </span>
            <span
              aria-hidden
              className="text-[10px] font-semibold tracking-[0.08em] text-muted-foreground uppercase sm:text-sm"
            >
              {u.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Fondo: degradé rojo, brillos que se mueven, destellos y puntitos que suben (decorativo). */
const SPARKS = [
  { top: "12%", left: "8%", size: 18, delay: "0s" },
  { top: "22%", left: "90%", size: 24, delay: "0.6s" },
  { top: "58%", left: "4%", size: 14, delay: "1.2s" },
  { top: "74%", left: "93%", size: 20, delay: "0.3s" },
  { top: "42%", left: "96%", size: 12, delay: "1.7s" },
  { top: "86%", left: "12%", size: 22, delay: "0.9s" },
  { top: "6%", left: "62%", size: 12, delay: "2.1s" },
  { top: "36%", left: "15%", size: 10, delay: "1.4s" },
];

function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
      <div className="absolute inset-0 bg-gradient-to-br from-[#d8383a] via-brand to-[#7f1516]" />
      <div className="animate-launch-float absolute -top-40 -left-40 size-[32rem] rounded-full bg-white/15 blur-3xl" />
      <div className="animate-launch-float absolute -right-48 -bottom-48 size-[36rem] rounded-full bg-black/25 blur-3xl [animation-delay:-6s]" />
      <div className="animate-launch-float absolute top-1/3 left-[calc(50%-11rem)] size-[22rem] rounded-full bg-[#ff8a8a]/20 blur-3xl [animation-delay:-3s]" />
      {SPARKS.map((s, i) => (
        <Sparkles
          key={i}
          className="animate-launch-twinkle absolute text-white/85"
          style={{
            top: s.top,
            left: s.left,
            width: s.size,
            height: s.size,
            animationDelay: s.delay,
          }}
        />
      ))}
      {Array.from({ length: 18 }, (_, i) => (
        <span
          key={i}
          className="animate-launch-rise absolute bottom-0 block rounded-full bg-white/40"
          style={
            {
              left: `${(i * 41 + 7) % 100}%`,
              width: 4 + (i % 3) * 3,
              height: 4 + (i % 3) * 3,
              "--delay": `${-(i * 1.3) % 12}s`,
              "--duration": `${9 + (i % 5) * 2}s`,
            } as CSSProperties
          }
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
      {Array.from({ length: 90 }, (_, i) => {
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
