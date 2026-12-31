// A separate, stateless market stream. Never consume the operating RNG.
// Category names are stable across catalogue migration and SKU insertion.
export function potentialDemand(
  companies: number,
  industrial: boolean,
  price: number,
  id: number,
) {
  return Math.round(
    (industrial ? 3.5 : 1) *
      (1 + (companies - 300) / 800) *
      (price >= 60 ? 13 : price < 25 ? 30 : 20) *
      (0.75 + ((id * 7) % 11) / 18),
  );
}

function hashText(value: string) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++)
    h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  return h;
}
function sample(seed: number, key: number, week: number, salt: number) {
  let x = seed ^ key ^ Math.imul(week, 0x9e3779b1) ^ salt;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
export function consumerVolatility(group: string, name: string) {
  if (group === "化学")
    return /コスメ|化粧|香水|リップ|整髪|クリーム/.test(name) ? 0.12 : 0.08;
  if (group === "アパレル") return 0.15;
  if (group === "情報機器" || group === "家電") return 0.18;
  if (group === "自動車") return 0.2;
  return 0.1;
}
export function consumerDemand(
  baseline: number,
  seed: number,
  week: number,
  category: string,
  group: string,
) {
  const key = hashText(category),
    sector = hashText(group);
  const shock = (k: number, w: number, salt: number) =>
    2 * sample(seed, k, w, salt) - 1;
  // A bounded symmetric shock: common sector movements plus short-lived
  // category-specific changes. No feedback from actual supply or sales.
  const variation =
    1 +
    consumerVolatility(group, category) *
      (0.55 * shock(key, week, 173) +
        0.15 * shock(key, week - 1, 173) +
        0.1 * shock(key, week - 2, 173) +
        0.15 * shock(sector, week, 927) +
        0.05 * shock(sector, week - 1, 927));
  const raw = Math.max(0, baseline) * variation;
  // Unbiased integer rounding preserves fluctuations in small markets.
  const floor = Math.floor(raw);
  return {
    factor: variation,
    demand: floor + Number(sample(seed, key, week, 431) < raw - floor),
  };
}
