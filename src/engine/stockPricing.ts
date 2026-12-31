// Stock settlement stays in whole trading units and integer 万円.
// The displayed share count is a separate scale, not a source of cash or equity.
const limit = (value: number, low: number, high: number) =>
  Math.max(low, Math.min(high, value));
const lots = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000];

export function initialStockTerms(
  bookEquity: number,
  units: number,
  premium = 1,
) {
  // Pick a familiar share-price scale around 1,000円 at book value. Use
  // logarithmic distance so the relative scaling error is balanced.
  const desired = (Math.max(1, bookEquity) * 10000) / Math.max(1, units) / 1000;
  const lot = lots.reduce((best, next) =>
    Math.abs(Math.log(next / desired)) < Math.abs(Math.log(best / desired))
      ? next
      : best,
  );
  const price = limit(
    Math.round(
      (Math.max(0, bookEquity) / Math.max(1, units)) * limit(premium, 0.8, 1.3),
    ),
    1,
    1000000,
  );
  return { lot, price };
}

// All terms are 万円 per trading unit; blend published estimates only when available.
// A loss discounts positive book equity rather than subtracting an unbounded
// multiple of negative earnings. Insolvent firms can still approach the floor.
export function fairStockPrice(
  bps: number,
  eps: number,
  growth: number,
  forecast?: { eps: number; weight: number },
) {
  if (forecast) eps += (forecast.eps - eps) * limit(forecast.weight, 0, 0.65);
  let value: number;
  if (bps > 0) {
    value =
      eps >= 0
        ? bps * 0.75 + eps * 4
        : bps * limit(0.75 - 0.55 * (-eps / bps), 0.1, 0.75);
  } else {
    // Positive earnings may support a turnaround, but with a risk discount.
    value = Math.max(0, eps) * 2;
  }
  return limit(value * (1 + limit(growth, -0.5, 0.5) * 0.3), 1, 1000000);
}

// A percentage-only band plus Math.round traps integer quotes at 5.
// Allow one integer tick on low-priced shares without changing cash precision.
export function stockOrderTarget(reference: number, target: number) {
  const move = Math.max(1, reference * 0.08);
  return limit(target, Math.max(1, reference - move), reference + move);
}

export function stockAuctionPrice(reference: number, bid: number, ask: number) {
  const move = Math.max(1, reference * 0.1);
  return limit(
    Math.round((bid + ask) / 2),
    Math.max(1, Math.ceil(reference - move)),
    Math.min(1000000, Math.floor(reference + move)),
  );
}
