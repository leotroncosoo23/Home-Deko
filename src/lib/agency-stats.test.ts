import { describe, expect, it } from "vitest";
import { argentinaDay, buildStats, parseRange } from "./agency-stats";

describe("parseRange", () => {
  it("acepta un período válido", () => {
    expect(parseRange("2026-12-01", "2026-12-31")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  });
  it("rechaza fechas mal escritas, al revés o demasiado largas", () => {
    expect(parseRange("2026-12-1", "2026-12-31")).toBeNull();
    expect(parseRange("2026-12-31", "2026-12-01")).toBeNull();
    expect(parseRange("2026-01-01", "2026-12-31")).toBeNull();
    expect(parseRange(null, "2026-12-31")).toBeNull();
  });
});

describe("argentinaDay", () => {
  it("usa la hora de Argentina", () => {
    // 02:00 UTC del 8 = 23:00 del 7 en Argentina
    expect(argentinaDay("2026-12-08T02:00:00Z")).toBe("2026-12-07");
    expect(argentinaDay("2026-12-08T03:00:00Z")).toBe("2026-12-08");
  });
});

describe("buildStats", () => {
  const range = { from: "2026-12-07", to: "2026-12-08" };
  const stats = buildStats(
    range,
    [
      { id: "o1", paid_at: "2026-12-07T15:00:00Z", total: 10000 },
      { id: "o2", paid_at: "2026-12-08T15:00:00Z", total: 5000.5 },
    ],
    [
      { order_id: "o1", product_id: "p1", product_name: "Toallón", quantity: 2, line_total: 8000 },
      { order_id: "o2", product_id: "p1", product_name: "Toallón", quantity: 1, line_total: 4000 },
      { order_id: "o2", product_id: null, product_name: "Taza vieja", quantity: 1, line_total: 1000 },
      { order_id: "otro", product_id: "p2", product_name: "No cuenta", quantity: 9, line_total: 9 },
    ],
    [
      { day: "2026-12-07", source: "instagram", visits: 30 },
      { day: "2026-12-08", source: "instagram", visits: 10 },
      { day: "2026-12-08", source: "google", visits: 5 },
      { day: "2026-12-01", source: "google", visits: 99 },
    ],
    [
      { day: "2026-12-07", product_id: "p1", views: 20 },
      { day: "2026-12-08", product_id: "p3", views: 40 },
    ],
    new Map([["p1", "Toallón"], ["p3", "Mantel"]]),
  );

  it("suma ventas, pedidos y visitas por día", () => {
    expect(stats.days).toEqual([
      { day: "2026-12-07", sales: 10000, orders: 1, visits: 30 },
      { day: "2026-12-08", sales: 5000.5, orders: 1, visits: 15 },
    ]);
  });
  it("ordena los orígenes y los más vendidos", () => {
    expect(stats.sources).toEqual([{ source: "instagram", visits: 40 }, { source: "google", visits: 5 }]);
    expect(stats.topProducts[0]).toEqual({ name: "Toallón", units: 3, revenue: 12000 });
    expect(stats.topProducts.map((p) => p.name)).not.toContain("No cuenta");
  });
  it("cruza lo más visto con lo vendido", () => {
    expect(stats.topViewed).toEqual([{ name: "Mantel", views: 40, units: 0 }, { name: "Toallón", views: 20, units: 3 }]);
  });
});
