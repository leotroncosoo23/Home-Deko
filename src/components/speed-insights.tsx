"use client";

import { SpeedInsights as VercelSpeedInsights } from "@vercel/speed-insights/next";
import { speedInsightsUrl } from "@/lib/speed-insights";

/**
 * Mide la velocidad real de la tienda (Vercel → Speed Insights).
 * Es un componente de cliente porque `beforeSend` es una función y no se puede
 * pasar desde el layout, que se arma en el servidor.
 */
export function SpeedInsights() {
  return (
    <VercelSpeedInsights
      beforeSend={(event) => {
        const url = speedInsightsUrl(event.url);
        return url ? { ...event, url } : null;
      }}
    />
  );
}
