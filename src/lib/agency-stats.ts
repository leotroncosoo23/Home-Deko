/**
 * Números de la tienda para la agencia (TuMarketing), en solo lectura.
 * Mismas reglas que el Inicio del panel (20261202000001_inicio_panel.sql):
 *   venta = pedido web aprobado y no cancelado; el día es paid_at en hora de Argentina.
 * Sin datos personales: solo totales por día, orígenes de visitas y productos.
 * Funciones puras (con tests); la lectura está en src/app/api/estadisticas/route.ts.
 */

export const TZ = "America/Argentina/Buenos_Aires";
/** Lo más largo que se puede pedir de una vez. */
export const MAX_DAYS = 92;

export type SaleOrder = { id: string; paid_at: string; total: number };
export type SaleItem = { order_id: string; product_id: string | null; product_name: string; quantity: number; line_total: number };
export type VisitRow = { day: string; source: string; visits: number };
export type ViewRow = { day: string; product_id: string; views: number };

export type DayStats = { day: string; sales: number; orders: number; visits: number };
export type AgencyStats = {
  from: string;
  to: string;
  days: DayStats[];
  sources: { source: string; visits: number }[];
  topProducts: { name: string; units: number; revenue: number }[];
  topViewed: { name: string; views: number; units: number }[];
};

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Valida el período pedido (?desde=&hasta=). Devuelve null si no sirve. */
export function parseRange(from: string | null, to: string | null): { from: string; to: string } | null {
  if (!from || !to || !DAY_RE.test(from) || !DAY_RE.test(to)) return null;
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return null;
  if ((b - a) / 86_400_000 + 1 > MAX_DAYS) return null;
  return { from, to };
}

/** El día de Argentina de un momento (paid_at). */
export function argentinaDay(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

/** Medianoche de Argentina (UTC-3, sin horario de verano) de un día, como instante. */
export function argentinaMidnight(day: string): string {
  return new Date(Date.parse(`${day}T03:00:00Z`)).toISOString();
}

export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

export function buildStats(
  range: { from: string; to: string },
  orders: SaleOrder[],
  items: SaleItem[],
  visits: VisitRow[],
  views: ViewRow[],
  productNames: Map<string, string>,
): AgencyStats {
  const byDay = new Map(eachDay(range.from, range.to).map((d) => [d, { day: d, sales: 0, orders: 0, visits: 0 }]));
  for (const o of orders) {
    const d = byDay.get(argentinaDay(o.paid_at));
    if (!d) continue;
    d.sales += Number(o.total) || 0;
    d.orders += 1;
  }
  const sources = new Map<string, number>();
  for (const v of visits) {
    const d = byDay.get(v.day);
    if (!d) continue;
    d.visits += v.visits;
    sources.set(v.source, (sources.get(v.source) ?? 0) + v.visits);
  }

  // Más vendidos: por producto (uno borrado se agrupa por el nombre guardado).
  const sold = new Map<string, { name: string; units: number; revenue: number }>();
  const unitsById = new Map<string, number>();
  const counted = new Set(orders.map((o) => o.id));
  for (const it of items) {
    if (!counted.has(it.order_id)) continue;
    const key = it.product_id ?? `name:${it.product_name}`;
    const row = sold.get(key) ?? { name: it.product_name, units: 0, revenue: 0 };
    row.units += it.quantity;
    row.revenue += Number(it.line_total) || 0;
    sold.set(key, row);
    if (it.product_id) unitsById.set(it.product_id, (unitsById.get(it.product_id) ?? 0) + it.quantity);
  }

  const viewed = new Map<string, number>();
  for (const v of views) {
    if (v.day < range.from || v.day > range.to) continue;
    viewed.set(v.product_id, (viewed.get(v.product_id) ?? 0) + v.views);
  }

  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    from: range.from,
    to: range.to,
    days: [...byDay.values()].map((d) => ({ ...d, sales: round(d.sales) })),
    sources: [...sources.entries()].map(([source, n]) => ({ source, visits: n })).sort((a, b) => b.visits - a.visits),
    topProducts: [...sold.values()].sort((a, b) => b.units - a.units || b.revenue - a.revenue).slice(0, 8)
      .map((p) => ({ ...p, revenue: round(p.revenue) })),
    topViewed: [...viewed.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
      .map(([id, n]) => ({ name: productNames.get(id) ?? "", views: n, units: unitsById.get(id) ?? 0 }))
      .filter((p) => p.name),
  };
}
