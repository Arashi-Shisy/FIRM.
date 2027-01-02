import { advertisingFee } from "./activityCosts";
import { requirePlayableMoneyWorld } from "./money";
import { recordProductAdvertisement } from "./productProfitCapture";
import { recordCareerFact } from "./careerMilestones";
import { observeOrgOperation } from "./orgManagement";
import { A, earnings, playerPost } from "./accounting";
import { skill } from "./catalog";
import {
  PUBLICITY_WEEKS,
  historyGroups,
  periodStart,
  type HistorySpan,
} from "./history";
import type { Company } from "./business";
import type { Game, Task, Item } from "./types";
import { available, preparing } from "./lifecycle";
import { addLaunchPublicity } from "./launchPlanning";

export type Campaign = {
  budget?: number;
  duration?: number;
  elapsed?: number;
  spent?: number;
  initial?: number;
  sales?: number;
  recordIndex?: number;
  lastRun?: number;
};
type Media = Extract<Task, { role: 5 }>;
export type PublicityWeek = [number, number, number, number, number];
export type PublicityPeriod = {
  first: number;
  last: number;
  weeks: number;
  spent: number;
  fame: number;
  brand: number;
  sales: number;
};
export type Publicity = {
  fame: number;
  released?: Record<string, number>;
  history?: PublicityWeek[];
  quarters?: PublicityPeriod[];
  campaigns?: {
    week: number;
    label: string;
    weeks: number;
    spent: number;
    start: number;
    end: number;
    sales: number;
  }[];
};
export const fame = (g: Pick<Game, "brand" | "publicity">) =>
  g.publicity?.fame ?? g.brand;
export const awareness = (x: Item) =>
  Math.round(Math.min(100, 35 + (x.ad ?? 0) * 2));
export const finished = (t: Media) =>
  (t.elapsed ?? 0) >= (t.mode === 2 ? 1 : (t.duration ?? 13));
export function releases(g: Game) {
  const rows: { key: string; text: string; week: number; impact: number }[] =
    [];
  const b = g.book;
  if (!b) return rows;
  const ended = (b.quarters.at(-1)?.[A.Count + 1] ?? 0) % 13 === 0 ? -1 : -2;
  const q = b.quarters.at(ended);
  if (q && q[A.Count + 1] < g.week) {
    const now = earnings(q),
      prior = b.quarters.at(ended - 1);
    const change = now.net - (prior ? earnings(prior).net : 0);
    rows.push({
      week: q[A.Count + 1],
      key: "q" + q[A.Count + 1],
      text: "四半期決算・純利益 " + now.net + "万円",
      impact: Math.sign(change + now.net * 0.25) * 3,
    });
  }
  for (const [i, x] of g.items.entries()) {
    if (!x.own || !x.launched || x.launched < 1 || x.launched < g.week - 12)
      continue;
    const id = g.items.findIndex((p) => p.name === x.category);
    const tech = g.economy.markets[id]?.tech ?? 60;
    const entry = !g.items.some(
      (y) =>
        y !== x &&
        y.own &&
        y.category === x.category &&
        !preparing(y) &&
        (y.launched ?? 0) < x.launched!,
    );
    rows.push({
      week: x.launched,
      key: "launch" + i,
      text: (entry ? "市場参入・" : "新製品・") + x.name + " 発売",
      impact: Math.max(-2, Math.min(3, (x.q - tech) / 12)),
    });
  }
  for (const row of b.weeks.slice(-12))
    if (row[A.Plant] + row[A.Depreciation] > 0)
      rows.push({
        week: row[A.Count],
        key: "plant" + row[A.Count],
        text: "設備投資 " + (row[A.Plant] + row[A.Depreciation]) + "万円",
        impact: earnings(row).net > 0 ? 1 : -1,
      });
  if (b.delta[A.Plant] > 0)
    rows.push({
      week: g.week,
      key: "plant" + g.week,
      text: "設備投資 " + b.delta[A.Plant] + "万円",
      impact: g.cash > 260 ? 1 : -1,
    });
  return rows.filter(
    (r) =>
      r.week >= 1 &&
      g.week - r.week < 13 &&
      g.publicity?.released?.[r.key] == null,
  );
}
function profile(g: Game): Publicity {
  return (g.publicity ??= { fame: g.brand });
}
export function publicize(g: Game, t: Media, ability: number, competition = 0) {
  requirePlayableMoneyWorld(g);
  if (finished(t)) return "完了・解除待ち";
  const fee = advertisingFee(t.budget, g.moneyUnit);
  if (g.cash < fee) return "広報費不足";
  const pr = profile(g);
  let message = "";
  if (t.mode === 2) {
    const event = releases(g).find((r) => r.key === t.message);
    if (!event || g.economy.announcement) return "発信対象なし・再選択";
    const used = (pr.released ??= {});
    for (const k in used) if (g.week - used[k] >= 13) delete used[k];
    used[event.key] = g.week;
    message = "IR発信「" + event.text + "」";
    const clarity = Math.min(1, ability / 80) * Math.min(1, Math.sqrt(fee / 5));
    g.economy.announcement = {
      message: event.text,
      clarity,
      impact: event.impact * clarity,
    };
  } else {
    const x = t.mode === 0 ? g.items[t.item] : undefined;
    if (x && !available(x, t))
      return preparing(x) ? "発表前・広告不可" : "終了済み";
    const category = x
      ? g.items.findIndex((p) => p.name === (x.category ?? x.name))
      : -1;
    const size = x
      ? (g.economy.markets[category]?.size ?? 100)
      : g.companies.length;
    const current = x ? Math.min(100, 35 + 2 * (x.ad ?? 0)) : pr.fame;
    t.initial ??= Math.round(current);
    const reach =
      (1 - Math.exp((-Math.sqrt(fee) * (ability + 20)) / 1200)) /
      (1 + Math.sqrt(size / 400) + Math.sqrt(competition / 100));
    const next = Math.min(100, current + (100 - current) * reach);
    if (x) {
      x.ad = (next - 35) / 2;
      addLaunchPublicity(x, next - current);
    } else pr.fame = next;
    message = (x ? "製品認知度 " : "企業知名度 ") + Math.round(next);
  }
  playerPost(g, A.Ads, A.Cash, fee);
  if (t.mode === 0) recordProductAdvertisement(g, t.item, fee);
  t.spent = (t.spent ?? 0) + fee;
  t.elapsed = (t.elapsed ?? 0) + 1;
  t.lastRun = g.week;
  return (
    message +
    " ・ " +
    t.elapsed +
    "/" +
    (t.mode === 2 ? 1 : (t.duration ?? 13)) +
    "週 ・ " +
    t.spent +
    "万円" +
    (finished(t) ? " 完了" : "")
  );
}
// Reserve funded campaigns together before calculating each category's competition.
export function runMedia(all: Company[]) {
  for (const { state } of all) requirePlayableMoneyWorld(state);
  const totals = new Map<string, number>();
  const actions: (() => void)[] = [],
    announcements: (() => void)[] = [];
  for (const { state: g } of all) {
    if (g.book?.failed != null) continue;
    let room = g.cash;
    const own = new Map<string, number>();
    for (const u of g.units) {
      const t = u.task;
      if (t?.role !== 5 || !u.ids.length) continue;
      if (finished(t)) {
        u.status = "実施終了 ・ " + t.elapsed + "週 ・ " + t.spent + "万円";
        continue;
      }
      const x = t.mode === 0 ? g.items[t.item] : undefined;
      if (x && !available(x, t)) {
        u.status = preparing(x) ? "発表前・広告不可" : "終了済み";
        continue;
      }
      const key = x?.category ?? x?.name ?? "";
      const fee = advertisingFee(t.budget, g.moneyUnit);
      if (t.mode === 2) {
        announcements.push(() => {
          u.status = observeOrgOperation(g, u, () =>
            publicize(g, t, skill(g, u)),
          );
        });
        continue;
      }
      if (room < fee) {
        u.status = "広報費不足";
        continue;
      }
      room -= fee;
      own.set(key, (own.get(key) ?? 0) + fee);
      totals.set(key, (totals.get(key) ?? 0) + fee);
      actions.push(() => {
        u.status = observeOrgOperation(g, u, () =>
          publicize(g, t, skill(g, u), totals.get(key)! - own.get(key)!),
        );
      });
    }
  }
  for (const action of actions) action();
  for (const announce of announcements) announce();
}
function publicityPeriod(rows: PublicityWeek[]): PublicityPeriod {
  const end = rows.at(-1)!;
  return {
    first: rows[0][0],
    last: end[0],
    weeks: rows.length,
    spent: rows.reduce((sum, r) => sum + r[1], 0),
    fame: end[2],
    brand: end[3],
    sales: rows.reduce((sum, r) => sum + r[4], 0),
  };
}
export function migratePublicityHistory(pr?: Publicity) {
  if (!pr?.history?.length || pr.quarters) return;
  pr.quarters = historyGroups(pr.history ?? [], (r) => r[0], 13).map(
    publicityPeriod,
  );
}
export function publicityHistory(
  pr: Publicity | undefined,
  span: HistorySpan,
): PublicityPeriod[] {
  if (!pr) return [];
  if (span === 1) return (pr.history ?? []).map((r) => publicityPeriod([r]));
  const quarters =
    pr.quarters ??
    historyGroups(pr.history ?? [], (r) => r[0], 13).map(publicityPeriod);
  if (span === 13) return quarters;
  return historyGroups(quarters, (r) => r.last, 52).map((group) => {
    const end = group.at(-1)!;
    return {
      first: group[0].first,
      last: end.last,
      weeks: group.reduce((sum, r) => sum + r.weeks, 0),
      spent: group.reduce((sum, r) => sum + r.spent, 0),
      fame: end.fame,
      brand: end.brand,
      sales: group.reduce((sum, r) => sum + r.sales, 0),
    };
  });
}
export function results(g: Game, sales: number, ads: number, player: boolean) {
  const pr = profile(g);
  if (player) {
    const history = (pr.history ??= []);
    migratePublicityHistory(pr);
    history.push([g.week, ads, Math.round(pr.fame), g.brand, sales]);
    const start = periodStart(g.week, 13);
    const row = publicityPeriod(
      history.filter((r) => r[0] >= start && r[0] <= g.week),
    );
    const quarters = (pr.quarters ??= []);
    if (quarters.length && periodStart(quarters.at(-1)!.last, 13) === start)
      quarters[quarters.length - 1] = row;
    else quarters.push(row);
    if (history.length > PUBLICITY_WEEKS) history.shift();
  }
  for (const u of g.units) {
    const t = u.task;
    if (t?.role !== 5 || t.lastRun !== g.week) continue;
    const x = t.mode === 0 ? g.items[t.item] : undefined;
    t.sales = (t.sales ?? 0) + (x ? (x.weekly?.revenue ?? 0) : sales);
    const ending = x ? awareness(x) : Math.round(pr.fame);
    if (
      t.mode !== 2 &&
      finished(t) &&
      t.initial != null &&
      ending - t.initial >= 5
    )
      recordCareerFact(
        g,
        u.ids,
        g.name,
        `${x ? x.name + "認知度" : "企業知名度"} ${t.initial}→${ending}（広報終了時担当・期間中の成果）`,
      );
    if (player && t.mode !== 2) {
      const history = (pr.campaigns ??= []);
      const row = {
        week: g.week,
        label: t.label,
        weeks: t.elapsed!,
        spent: t.spent!,
        start: t.initial!,
        end: x ? awareness(x) : Math.round(pr.fame),
        sales: t.sales,
      };
      if (t.recordIndex != null && history[t.recordIndex] && t.elapsed! > 1)
        history[t.recordIndex] = row;
      else {
        t.recordIndex = history.length;
        history.push(row);
      }
    }
  }
  for (const x of g.items) if (x.ad) x.ad = Math.max(0, x.ad * 0.95 - 0.15);
  if (g.week > 0) pr.fame = Math.max(0, pr.fame * 0.993);
}
