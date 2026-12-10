import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { argentinaMidnight, buildStats, parseRange, type SaleItem, type SaleOrder } from "@/lib/agency-stats";

/**
 * GET /api/estadisticas?desde=AAAA-MM-DD&hasta=AAAA-MM-DD
 * Los números de la tienda para la app de la agencia (TuMarketing), que los muestra a los dueños en su panel de
 * resultados. Solo lectura y sin datos personales (totales por día, orígenes de visitas y productos).
 * Pide "Authorization: Bearer <AGENCY_STATS_TOKEN>" (variable solo del servidor). Sin la variable, no responde.
 * Fuera del matcher del proxy (no usa sesión ni el modo construcción).
 */
export async function GET(req: Request) {
  const secret = process.env.AGENCY_STATS_TOKEN;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret ?? ""}`);
  if (!secret || secret.length < 32 || given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const range = parseRange(url.searchParams.get("desde"), url.searchParams.get("hasta"));
  if (!range) return Response.json({ error: "periodo" }, { status: 400 });

  const supabase = createAdminClient();
  // Hasta la medianoche (de Argentina) del día siguiente al último.
  const end = argentinaMidnight(new Date(Date.parse(`${range.to}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10));
  const [ordersRes, visitsRes, viewsRes] = await Promise.all([
    supabase.from("orders").select("id, paid_at, total")
      .eq("channel", "web").eq("payment_status", "approved").neq("fulfillment_status", "cancelled")
      .gte("paid_at", argentinaMidnight(range.from)).lt("paid_at", end).limit(5000),
    supabase.from("visit_daily").select("day, source, visits").gte("day", range.from).lte("day", range.to).limit(5000),
    supabase.from("product_view_daily").select("day, product_id, views").gte("day", range.from).lte("day", range.to).limit(20000),
  ]);
  if (ordersRes.error || visitsRes.error || viewsRes.error) {
    console.error("[estadisticas]", ordersRes.error?.message ?? visitsRes.error?.message ?? viewsRes.error?.message);
    return Response.json({ error: "lectura" }, { status: 500 });
  }
  const orders = (ordersRes.data ?? []).filter((o): o is SaleOrder => Boolean(o.paid_at)) as SaleOrder[];

  // Ítems de esos pedidos, de a tandas (para no armar una URL gigante).
  const items: SaleItem[] = [];
  const ids = orders.map((o) => o.id);
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await supabase.from("order_items")
      .select("order_id, product_id, product_name, quantity, line_total").in("order_id", ids.slice(i, i + 150));
    if (error) {
      console.error("[estadisticas] order_items", error.message);
      return Response.json({ error: "lectura" }, { status: 500 });
    }
    items.push(...(data ?? []));
  }

  // Nombres de los productos más vistos.
  const viewedIds = [...new Set((viewsRes.data ?? []).map((v) => v.product_id))].slice(0, 500);
  const names = new Map<string, string>();
  if (viewedIds.length > 0) {
    const { data, error } = await supabase.from("products").select("id, name").in("id", viewedIds);
    if (error) {
      console.error("[estadisticas] products", error.message);
      return Response.json({ error: "lectura" }, { status: 500 });
    }
    for (const p of data ?? []) names.set(p.id, p.name);
  }

  return Response.json(buildStats(range, orders, items, visitsRes.data ?? [], viewsRes.data ?? [], names), {
    headers: { "Cache-Control": "no-store" },
  });
}
