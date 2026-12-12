"use client";

import { useCallback, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "cn";
import { CAROUSEL_INTERVAL_MS } from "@/lib/banners";
import { usePrefersReducedMotion } from "@/lib/use-reduced-motion";

export type CarouselSlide = { key: string; content: React.ReactNode };

/**
 * CARRUSEL del banner principal (2 a 5 banners). Sin librerías:
 *
 *   - El deslizamiento es CSS scroll-snap: en el celular se pasa con el dedo
 *     de forma nativa (con la inercia del sistema), sin JS de por medio.
 *   - El JS solo hace lo demás: pasar solo cada 6 s, flechas (PC), rayitas
 *     y saber cuál se ve (a partir de la posición del scroll).
 *
 * Controles livianos: en vez de la pastilla negra con puntitos y pausa, unas
 * rayitas finitas pegadas al borde de abajo de la imagen, blancas con un
 * contorno oscuro sutil para que se vean sobre cualquier foto. Las flechas
 * (solo PC) aparecen al pasar el mouse.
 *
 * El tiempo lo marca la rayita del banner actual, que se va llenando: es una
 * animación CSS de 6 s y, al terminar (animationend), pasa al siguiente. Así
 * lo que se ve y el cambio van siempre juntos, también al pausar.
 *
 * Se pausa (la rayita se queda quieta):
 *   - al pasar el mouse por encima (solo mouse: en el celular un toque no
 *     dispara un "mouseleave" y quedaría pausado para siempre);
 *   - mientras se lo toca con el dedo (al soltar, sigue);
 *   - mientras tiene el foco del teclado (Tab).
 * Se DETIENE del todo (rayita llena, sin pasar solo) en cuanto la persona
 * elige un banner a mano: una rayita, una flecha o ← →. Eso reemplaza al
 * botón de pausa que piden las pautas de accesibilidad (todo lo que se mueve
 * solo más de 5 s se tiene que poder parar), sin parecer un reproductor.
 * Con "reducir movimiento" (prefers-reduced-motion) nunca pasa solo.
 *
 * Accesibilidad: región con aria-roledescription "carrusel"; cada diapositiva
 * es un grupo "1 de 3". Las que no se ven son "inert" (el Tab no entra en sus
 * links y el lector de pantalla no las lee). Mientras pasa sola, los cambios
 * no se anuncian (aria-live off); detenida, sí (polite). Flechas ← → del
 * teclado cuando el foco está adentro.
 */
export function HeroCarousel({ slides, slideClassName }: { slides: CarouselSlide[]; slideClassName: string }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const count = slides.length;
  const reducedMotion = usePrefersReducedMotion();

  const [active, setActive] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [touching, setTouching] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const [stopped, setStopped] = useState(false);

  const autoplay = !reducedMotion && !stopped;
  const running = autoplay && !hovered && !touching && !keyboardFocus;

  const goTo = useCallback(
    (index: number) => {
      const track = trackRef.current;
      if (!track) return;
      const target = (index + count) % count; // del último vuelve al primero
      track.scrollTo({ left: target * track.clientWidth, behavior: reducedMotion ? "auto" : "smooth" });
    },
    [count, reducedMotion],
  );

  /** La persona eligió a mano: va ahí y deja de pasar solo. */
  const choose = useCallback(
    (index: number) => {
      setStopped(true);
      goTo(index);
    },
    [goTo],
  );

  // Cuál se ve: la que ocupa más de la mitad del ancho.
  function handleScroll() {
    const track = trackRef.current;
    if (!track || track.clientWidth === 0) return;
    const index = Math.min(count - 1, Math.max(0, Math.round(track.scrollLeft / track.clientWidth)));
    setActive((current) => (current === index ? current : index));
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      choose(active - 1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      choose(active + 1);
    }
  }

  return (
    <section
      aria-roledescription="carrusel"
      aria-label="Destacados"
      className="group/carousel relative"
      onPointerEnter={(e) => e.pointerType === "mouse" && setHovered(true)}
      onPointerLeave={(e) => e.pointerType === "mouse" && setHovered(false)}
      onTouchStart={() => setTouching(true)}
      onTouchEnd={() => setTouching(false)}
      onTouchCancel={() => setTouching(false)}
      // Solo el foco del TECLADO pausa: un clic en una flecha también da foco,
      // y no queremos que quede pausado hasta tocar otra parte de la página.
      onFocus={(e) => {
        if ((e.target as HTMLElement).matches(":focus-visible")) setKeyboardFocus(true);
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setKeyboardFocus(false);
      }}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={trackRef}
        onScroll={handleScroll}
        aria-live={autoplay ? "off" : "polite"}
        className={cn(
          "flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain",
          // Sin barra de scroll visible (se pasa con el dedo, las flechas o las rayitas)
          "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        )}
      >
        {slides.map((slide, i) => (
          <div
            key={slide.key}
            role="group"
            aria-roledescription="diapositiva"
            aria-label={`${i + 1} de ${count}`}
            inert={i !== active}
            className={cn("@container w-full shrink-0 snap-start snap-always", slideClassName)}
          >
            {slide.content}
          </div>
        ))}
      </div>

      {/* Flechas: solo en PC, aparecen al pasar el mouse (en el celular se desliza con el dedo) */}
      <ArrowButton side="left" label="Banner anterior" onClick={() => choose(active - 1)} />
      <ArrowButton side="right" label="Banner siguiente" onClick={() => choose(active + 1)} />

      {/* Rayitas sobre el borde de ABAJO de la imagen, bien pegadas al borde */}
      <div className="pointer-events-none absolute inset-x-0 bottom-1.5 z-10 flex justify-center md:bottom-3">
        <div className="pointer-events-auto flex items-center">
          {slides.map((slide, i) => (
            <button
              key={slide.key}
              type="button"
              onClick={() => choose(i)}
              aria-label={`Ver banner ${i + 1} de ${count}`}
              aria-current={i === active ? "true" : undefined}
              // Alto de 24 px para tocar cómodo; la rayita visible es finita.
              className="group/dot flex h-6 items-center px-1 focus-visible:outline-none"
            >
              <span
                aria-hidden
                className={cn(
                  "relative block h-1 w-10 overflow-hidden rounded-full bg-white/40 transition-colors group-hover/dot:bg-white/60 md:h-[5px] md:w-16",
                  // Contorno oscuro sutil + sombrita: se ve sobre fotos claras y oscuras.
                  "shadow-[0_0_0_1px_rgb(0_0_0/0.18),0_1px_3px_rgb(0_0_0/0.3)]",
                  "group-focus-visible/dot:ring-2 group-focus-visible/dot:ring-white group-focus-visible/dot:ring-offset-2 group-focus-visible/dot:ring-offset-black/40",
                )}
              >
                {i === active && (
                  <span
                    // La clave reinicia la animación cada vez que cambia el banner.
                    key={autoplay ? `run-${active}` : "full"}
                    onAnimationEnd={() => goTo(active + 1)}
                    className={cn(
                      "absolute inset-0 origin-left rounded-full bg-white",
                      autoplay && "animate-[carousel-progress_linear_forwards]",
                    )}
                    style={
                      autoplay
                        ? {
                            animationDuration: `${CAROUSEL_INTERVAL_MS}ms`,
                            animationPlayState: running ? "running" : "paused",
                          }
                        : undefined
                    }
                  />
                )}
              </span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function ArrowButton({ side, label, onClick }: { side: "left" | "right"; label: string; onClick: () => void }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        "absolute top-1/2 z-10 hidden size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-foreground shadow-md transition-[opacity,background-color] hover:bg-white focus-visible:ring-4 focus-visible:ring-white/60 focus-visible:outline-none md:flex",
        // Escondidas hasta que se pasa el mouse por el banner: la imagen queda limpia.
        "opacity-0 group-hover/carousel:opacity-100 focus-visible:opacity-100",
        side === "left" ? "left-4" : "right-4",
      )}
    >
      <Icon aria-hidden className="size-5" />
    </button>
  );
}
