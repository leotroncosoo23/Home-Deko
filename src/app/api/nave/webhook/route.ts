import type { NextRequest } from "next/server";
import { z } from "zod";
import { naveConfig } from "@/lib/payments/config";
import { verifyWebhookKey } from "@/lib/payments/nave";
import { syncNavePayment } from "@/lib/payments/nave-sync";

/**
 * POST /api/nave/webhook?pedido=<id>&clave=<clave> — aviso de pago de
 * Naranja X (Nave).
 *
 * La URL la manda la tienda al crear cada pago (notification_url), con una
 * clave secreta PROPIA de ese pedido (naveWebhookKey: HMAC con
 * ORDER_LINK_SECRET). El aviso de Nave no viene firmado, así que:
 *
 *   1. Controla la clave (tiempo constante). Mal o sin pedido → 401.
 *   2. NO usa el estado ni el monto del aviso: syncNavePayment() consulta el
 *      pago en la API de Nave con nuestras credenciales y lo aplica
 *      (apply_order_payment: monto exacto, ARS, stock una sola vez).
 *      Del aviso solo se toma el payment_id como pista.
 *
 * Respuestas: 200 = recibido (Nave no reintenta) · 401 = clave inválida ·
 * 500/503 = error pasajero o sin configurar (para que Nave reintente).
 *
 * Logs: nunca datos del cliente ni la clave.
 * El modo construcción no lo bloquea: /api/nave está en src/lib/public-routes.ts.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Lo que usamos del aviso: solo la pista del pago. El resto se ignora. */
const hookSchema = z
  .object({ payment_id: z.union([z.string(), z.number()]).transform(String).nullish() })
  .loose();

export async function POST(request: NextRequest) {
  if (!naveConfig()) {
    // Para Leo: faltan variables NAVE_*. 503 → Nave reintenta más tarde.
    console.error("[nave-webhook] Naranja X sin configurar");
    return new Response(null, { status: 503 });
  }

  const url = new URL(request.url);
  const orderId = url.searchParams.get("pedido") ?? "";
  if (!UUID.test(orderId) || !verifyWebhookKey(orderId, url.searchParams.get("clave"))) {
    console.warn("[nave-webhook] clave inválida");
    return new Response(null, { status: 401 });
  }

  const hint = hookSchema.safeParse(await request.json().catch(() => null));
  const result = await syncNavePayment(orderId, hint.success ? (hint.data.payment_id ?? null) : null);

  if (result.ok) return new Response(null, { status: 200 });
  if (result.reason === "not_found" || result.reason === "not_nave") {
    // Reintentar no lo arregla (por ejemplo, el pedido pasó a otro medio).
    console.warn("[nave-webhook] aviso para un pedido sin pago de Naranja X", { reason: result.reason });
    return new Response(null, { status: 200 });
  }
  return new Response(null, { status: result.transient ? 500 : 200 });
}
