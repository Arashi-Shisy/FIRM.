import { field } from "./catalog";
import type { Game, Item } from "./types";
import { fame } from "./publicity";

export interface LaunchPlan {
  completed: number;
  announced?: number;
  scheduled?: number;
  attention?: number; // announcement snapshot, 0–1; not brand or recognition
  publicity?: number; // earned through paid pre-launch advertising, 0–0.25
  materiality?: number; // public market opportunity relative to public issuer sales
  delays?: number;
  delayedAt?: number;
  revision?: number;
}

const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n));
export function launchCategory(p: Item) {
  if (p.mat) return { sensitivity: 0.12, weeks: 1, label: "低" };
  const group = field(p),
    category = p.category ?? p.name;
  if (
    group === "自動車" ||
    /スマートフォン|PC|ゲーム機|スマートグラス/.test(category)
  )
    return { sensitivity: 1, weeks: 2, label: "高" };
  if (
    /洗剤|漂白|消臭|ハンドソープ|ティッシュ|トイレットペーパー/.test(category)
  )
    return { sensitivity: 0.25, weeks: 1, label: "低" };
  if (["情報機器", "家電", "アパレル", "化学"].includes(group))
    return { sensitivity: 0.55, weeks: 1, label: "中" };
  return { sensitivity: 0.25, weeks: 1, label: "低" };
}

// Only information available at announcement (public design, issuer recognition,
// public category figures and published quarterly sales). No inventory, costs or forecast draft.
export function announcementSnapshot(
  g: Game,
  p: Item,
  company = g.controlledId ?? g.companies.length,
) {
  const id = g.items.findIndex((x) => !x.own && x.name === p.category);
  const market = g.economy.markets[id];
  const reference = Math.max(1, market?.average ?? p.price);
  const performance = clamp(0.65 + (p.q - (market?.tech ?? 60)) / 60, 0.15, 1);
  const affordability = clamp(
    1.2 - Math.max(0, p.price / reference - 1),
    0.2,
    1,
  );
  const recognition = 0.2 + 0.8 * clamp((g.brand + fame(g)) / 200);
  const issuer = g.economy.exchange?.[company];
  const sales =
    issuer?.report && issuer.report.week <= g.week
      ? issuer.report.sales
      : undefined;
  const opportunity = (market?.demand ?? 0) * reference * 13 * 0.05;
  return {
    attention:
      launchCategory(p).sensitivity * recognition * performance * affordability,
    materiality:
      sales && sales > 0 ? clamp(Math.sqrt(opportunity / sales), 0, 1) : 0.5,
  };
}

// During preparation, interest peaks on announcement; after launch it fades faster.
// Announcements are optional and may never be repeated. A postponement permanently
// attenuates the campaign; advertising cannot reset its age or recreate the event.
export function launchInterest(p: Item, week: number) {
  const l = p.life?.launch;
  if (l?.announced == null || l.announced > week) return 0;
  const elapsed = week - l.announced;
  const sinceRelease = p.launched != null ? Math.max(0, week - p.launched) : 0;
  if (
    elapsed >= 13 ||
    sinceRelease >= 6 ||
    (p.life?.salesEnd != null && p.life.salesEnd <= week)
  )
    return 0;
  return clamp(
    ((l.attention ?? 0) + (l.publicity ?? 0) * launchCategory(p).sensitivity) *
      Math.max(0, 1 - elapsed / 13) *
      Math.max(0, 1 - sinceRelease / 6) *
      0.65 ** (l.delays ?? 0),
  );
}

export const launchChoiceBonus = (p: Item, week: number) =>
  p.launched == null || p.launched > week ? 0 : 0.08 * launchInterest(p, week);

export function addLaunchPublicity(p: Item, gain: number) {
  const l = p.life?.launch;
  if (l?.announced == null || p.launched != null || gain <= 0) return;
  l.publicity = clamp((l.publicity ?? 0) + gain / 100, 0, 0.25);
}

// Public expectations affect only the issuer's valuation, not actual earnings.
// Sum of product signals is capped so a wave of tiny announcements is not a stock-price exploit.
export function issuerLaunchSignal(items: Iterable<Item>, week: number) {
  let signal = 0;
  for (const p of items) {
    const l = p.life?.launch;
    if (!p.own || l?.announced == null || l.announced > week) continue;
    const delay =
      l.delayedAt != null && l.delayedAt <= week
        ? Math.max(0, 1 - (week - l.delayedAt) / 4) *
          Math.min(0.55, (l.attention ?? 0) * 0.75 + 0.15)
        : 0;
    signal += (launchInterest(p, week) - delay) * (l.materiality ?? 0.5);
  }
  return Math.round(clamp(signal, -1, 1) * 1000) / 1000 || 0;
}
