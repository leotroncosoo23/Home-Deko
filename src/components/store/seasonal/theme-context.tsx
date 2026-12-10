"use client";

import { createContext, useContext, useEffect, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { isSeasonalThemeKey, themeInfo, type SeasonalThemeKey } from "@/lib/seasonal-themes";
import type { StoreSeasonalThemes } from "@/lib/store-data";

/**
 * FECHA ESPECIAL de toda la tienda (contexto + marco).
 *
 * <SeasonalThemeFrame> envuelve la tienda (StoreFrame) en un <div
 * data-tema-frame data-tema="navidad" …>: con eso el CSS (globals.css,
 * "FECHAS ESPECIALES") decora el botón de WhatsApp, el carrito, las tarjetas
 * y los colores. Los componentes del navegador leen la fecha con
 * useSeasonalTheme() (logo, franja, festejo…).
 *
 * VISTA PREVIA: /?tema=navidad muestra esa fecha aunque no esté prendida.
 * Se recuerda en la pestaña (sessionStorage) mientras se navega por la
 * tienda, con un cartel "Vista previa · Salir" abajo. /?tema=no la quita.
 * No cambia nada para los demás: es solo decoración en ese navegador.
 *
 * MOVIMIENTO: con "reducir movimiento" del sistema no se mueve nada
 * (useReducedMotion + prefers-reduced-motion en el CSS). No hay botón de pausa
 * (decisión de Leo): la franja se frena con el mouse o el foco del teclado.
 */

export type SeasonalThemeState = {
  /** La fecha que se ve (la del día o la de la vista previa), o null. */
  key: SeasonalThemeKey | null;
  message: string | null;
  /** Último día (para la cuenta regresiva de la promo). */
  endsOn: string | null;
  /** Logo especial de la fecha, o null = el de siempre. */
  logoUrl: string | null;
  /** true = es la vista previa (no la fecha del día). */
  preview: boolean;
};

const EMPTY: SeasonalThemeState = { key: null, message: null, endsOn: null, logoUrl: null, preview: false };
const SeasonalThemeContext = createContext<SeasonalThemeState>(EMPTY);

export function useSeasonalTheme(): SeasonalThemeState {
  return useContext(SeasonalThemeContext);
}

const PREVIEW_KEY = "hd_tema_vista";
const PREVIEW_EVENT = "hd-tema-vista";

export function SeasonalThemeFrame({
  themes,
  className,
  children,
}: {
  themes: StoreSeasonalThemes;
  className?: string;
  children: React.ReactNode;
}) {
  const previewRaw = useSyncExternalStore(subscribePreview, readPreview, () => null);
  const preview = isSeasonalThemeKey(previewRaw) ? previewRaw : null;

  // ?tema=navidad → se recuerda en la pestaña; ?tema=no → se olvida.
  useEffect(() => {
    const param = new URLSearchParams(window.location.search).get("tema");
    if (param === null) return;
    try {
      if (isSeasonalThemeKey(param)) sessionStorage.setItem(PREVIEW_KEY, param);
      else sessionStorage.removeItem(PREVIEW_KEY);
    } catch {
      // Sin sessionStorage: la vista previa vale solo para esta página.
    }
    window.dispatchEvent(new Event(PREVIEW_EVENT));
  }, []);

  const active = themes.active;
  const key = preview ?? active?.key ?? null;
  const saved = key ? themes.saved[key] : undefined;
  const isPreview = preview !== null && preview !== active?.key;
  const value: SeasonalThemeState = {
    key,
    message: isPreview ? (saved?.message ?? null) : (active?.message ?? null),
    endsOn: isPreview ? (saved?.endsOn ?? null) : (active?.endsOn ?? null),
    logoUrl: saved?.logoUrl ?? null,
    preview: isPreview,
  };

  return (
    <SeasonalThemeContext.Provider value={value}>
      <div
        data-tema-frame
        data-tema={key ?? undefined}
        data-tema-dark={key && themeInfo(key).dark ? "" : undefined}
        className={className}
      >
        {children}
        {isPreview && key && <PreviewBadge themeKey={key} />}
      </div>
    </SeasonalThemeContext.Provider>
  );
}

/** Cartel de la vista previa: qué fecha se está mirando y "Salir". */
function PreviewBadge({ themeKey }: { themeKey: SeasonalThemeKey }) {
  const info = themeInfo(themeKey);
  return (
    <div className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-[#2b2b2b] py-1.5 pr-1.5 pl-4 text-sm text-white shadow-lg">
      <span>
        Vista previa: {info.emoji} {info.name}
      </span>
      <button
        type="button"
        onClick={exitPreview}
        className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1 font-medium transition-colors hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white/60 focus-visible:outline-none"
      >
        <X aria-hidden className="size-3.5" /> Salir
      </button>
    </div>
  );
}

function exitPreview() {
  try {
    sessionStorage.removeItem(PREVIEW_KEY);
  } catch {
    // nada que borrar
  }
  const url = new URL(window.location.href);
  url.searchParams.delete("tema");
  window.location.replace(url.toString());
}

// --- vista previa: ?tema= de la URL, si no lo recordado en la pestaña ---
function readPreview(): string | null {
  const param = new URLSearchParams(window.location.search).get("tema");
  if (param !== null) return param;
  try {
    return sessionStorage.getItem(PREVIEW_KEY);
  } catch {
    return null;
  }
}
function subscribePreview(onChange: () => void) {
  window.addEventListener(PREVIEW_EVENT, onChange);
  return () => window.removeEventListener(PREVIEW_EVENT, onChange);
}

// --- "Reducir movimiento" del sistema ---
const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia(REDUCED_QUERY);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia(REDUCED_QUERY).matches,
    () => true,
  );
}
