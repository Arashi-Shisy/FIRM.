import type { Market } from "./exchange";

export function marketStage(ratio: number | null) {
  if (ratio == null) return "需要なし";
  return ratio < 0.5
    ? "未開拓"
    : ratio < 0.85
      ? "品薄"
      : ratio < 1
        ? "均衡"
        : "成熟競争";
}

// Read-only consumer-market diagnostics. Quantities are actual shop listings,
// not inferred production capacity, and a storefront is not a manufacturer.
export function consumerMarketMetrics(m: Market) {
  const sold = m.products.reduce((n, p) => n + p.sold, 0);
  const revenue = m.products.reduce((n, p) => n + p.sold * p.price, 0);
  const sellers = new Set(
    m.products.filter((p) => p.supply > 0).map((p) => p.maker),
  );
  const producers = new Set(
    m.products.flatMap((p) => (p.supply > 0 && p.ref ? [p.ref.company] : [])),
  );
  return {
    demand: m.demand,
    supply: m.supply,
    sold,
    revenue,
    supplyRatio: m.demand > 0 ? m.supply / m.demand : null,
    sellThrough: m.supply > 0 ? sold / m.supply : null,
    unavailable: Math.max(0, m.demand - m.supply),
    overlappingUnpurchased: Math.max(0, Math.min(m.demand, m.supply) - sold),
    unsold: Math.max(0, m.supply - sold),
    sellers: sellers.size,
    knownProducers: producers.size,
    unknownOrigin: m.products.some((p) => p.supply > 0 && !p.ref),
  };
}

export function variationCoefficient(values: readonly number[]) {
  if (values.length < 2) return null;
  const mean = values.reduce((sum, n) => sum + n, 0) / values.length;
  if (!mean) return null;
  return (
    Math.sqrt(
      values.reduce((sum, n) => sum + (n - mean) ** 2, 0) / values.length,
    ) / mean
  );
}
