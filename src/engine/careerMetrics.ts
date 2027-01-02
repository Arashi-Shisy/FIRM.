import type { YenObservationPatch } from "./yenTradeObservations";
import type { Game, Unit, Item } from "./types";
import { recordCareerFact, achievementTag } from "./careerMilestones";
import { publicProduct } from "./lifecycle";

type Window = { weeks: number; quantity: number; weighted: number };
/** One small rolling record per productive line/store. No all-employee history,
 * no fabricated prior baseline, no use by economic or selection logic. */
export type CareerMetricWindow = {
  key: string;
  week: number;
  current: Window;
  previous?: Window;
  reported?: number;
};
const empty = (): Window => ({ weeks: 0, quantity: 0, weighted: 0 });
const roster = (u: Unit) => [...new Set(u.ids)].sort((a, b) => a - b).join(",");

function window(
  g: Game,
  u: Unit,
  key: string,
  quantity: number,
  weighted: number,
):
  | { progress: CareerMetricWindow; completed: Window; previous: Window }
  | undefined {
  if (
    g.week < 1 ||
    !u.ids.length ||
    quantity < 0 ||
    weighted < 0 ||
    !Number.isFinite(quantity) ||
    !Number.isFinite(weighted)
  )
    return;
  let row = u.milestoneMetric;
  if (row?.week === g.week && row.key === key) return; // once per actual week and unit
  if (!row || row.key !== key || row.week !== g.week - 1)
    row = u.milestoneMetric = { key, week: g.week - 1, current: empty() };
  row.week = g.week;
  row.current.weeks++;
  row.current.quantity += quantity;
  row.current.weighted += weighted;
  if (row.current.weeks !== 13) return;
  const completed = row.current,
    previous = row.previous;
  row.previous = completed;
  row.current = empty();
  if (!previous) return;
  return { progress: row, completed, previous };
}

/** Measured new batch quality, not the design performance or old inventory.
 * Same product version, line and actual roster; compare adjacent 13-week windows.
 * A skipped production week breaks comparability. Materials and other inputs
 * can contribute; it is intentionally described as a team-period result. */
export function recordProductionMetric(
  g: Game,
  u: Unit,
  quantity: number,
  quality: number,
) {
  const t = u.task;
  if (t?.role !== 1 || quantity <= 0 || quality < 0 || quality > 100) return;
  const p = g.items[t.item];
  if (!p || (p.own && !publicProduct(p))) return;
  const key = JSON.stringify([
    "production",
    g.name,
    u.name,
    p.name,
    p.version ?? null,
    roster(u),
  ]);
  const result = window(g, u, key, quantity, quantity * quality);
  if (!result) return;
  const { progress, completed, previous } = result;
  if (!previous.quantity || !completed.quantity) return;
  const before = previous.weighted / previous.quantity,
    after = completed.weighted / completed.quantity;
  if (after >= Math.max(before, progress.reported ?? 0) + 5) {
    recordCareerFact(
      g,
      u.ids,
      g.name,
      `「${p.name}」新規生産ロット平均品質 ${before.toFixed(1)}→${after.toFixed(1)}（各13実働週、担当ライン・素材等も含む実測）`,
    );
    progress.reported = after;
  }
}

/** Prepare the exact legacy 13-week production milestone against a local
 * unit row, including any real achievement text, before stock/ledger commit. */
export function prepareYenProductionMetric(
  g: Game, u: Unit, p: Item, quantity: number, quality: number,
): YenObservationPatch | undefined {
  if (g.week < 1 || !u.ids.length || (p.own && !publicProduct(p))) return;
  const key = JSON.stringify(["production",g.name,u.name,p.name,p.version ?? null,roster(u)]);
  const prior = u.milestoneMetric;
  if (prior?.week === g.week && prior.key === key) return;
  const snapshot = JSON.stringify(prior);
  const draft: Unit = { ...u, milestoneMetric: prior ? structuredClone(prior) : undefined };
  const result = window(g,draft,key,quantity,quantity*quality);
  const row = draft.milestoneMetric;
  if (!row) return;
  for (const w of [row.current,row.previous]) if (w &&
      (!Number.isSafeInteger(w.weeks) || w.weeks < 0 ||
       !Number.isSafeInteger(w.quantity) || w.quantity < 0 ||
       !Number.isFinite(w.weighted) || w.weighted < 0))
    throw Error("生産品質実績の累計が不正です");
  const achievements: {profile: Game["economy"]["profiles"][number]; previous: string[] | undefined; line: string}[]=[];
  if (result && result.previous.quantity && result.completed.quantity) {
    const before = result.previous.weighted / result.previous.quantity,
      after = result.completed.weighted / result.completed.quantity;
    if (!Number.isFinite(before) || !Number.isFinite(after)) throw Error("生産品質実績が不正です");
    if (after >= Math.max(before,result.progress.reported ?? 0)+5) {
      const line = `第${g.week}週 ${achievementTag}${g.name} 「${p.name}」新規生産ロット平均品質 ${before.toFixed(1)}→${after.toFixed(1)}（各13実働週、担当ライン・素材等も含む実測）`;
      for (const id of new Set(u.ids)) {
        const profile = g.economy.profiles[id];
        if (!profile || !Array.isArray(profile.career) ||
            (profile.achievements !== undefined && !Array.isArray(profile.achievements)))
          throw Error("生産実績の人材所属が不正です");
        if (profile.career.includes(line) || profile.achievements?.includes(line)) continue;
        if ((profile.achievements?.length ?? 0) >= 0xffffffff) throw Error("人材実績の履歴上限です");
        achievements.push({profile,previous:profile.achievements,line});
      }
      result.progress.reported=after;
    }
  }
  return {
    check() {
      if (u.milestoneMetric !== prior || JSON.stringify(prior)!==snapshot ||
          achievements.some((a)=>a.profile.achievements!==a.previous))
        throw Error("生産品質実績の計画が古くなりました");
    },
    apply() {
      u.milestoneMetric=row;
      for (const a of achievements) (a.profile.achievements ??= []).push(a.line);
    },
  };
}

/** Store sales growth uses settled sales, not planned sales. Compare adjacent
 * 13-week periods with the same store, product assortment and roster. */
export function recordRetailMetric(g: Game, u: Unit, week: number) {
  const t = u.task,
    r = u.retailSales;
  if (t?.role !== 3 || r?.week !== week || week !== g.week) return;
  const items = [...new Set(t.list)]
    .map((id) => g.items[id]?.name ?? String(id))
    .sort();
  const key = JSON.stringify([
    "retail",
    g.name,
    u.name,
    t.name,
    items,
    roster(u),
  ]);
  const sales = Object.values(r.items);
  const q = sales.reduce((n, x) => n + x.qty, 0),
    amount = sales.reduce((n, x) => n + x.amount, 0);
  const result = window(g, u, key, q, amount);
  if (!result) return;
  const { progress, completed, previous } = result;
  if (
    previous.quantity > 0 &&
    previous.weighted > 0 &&
    completed.quantity >= previous.quantity * 1.1 &&
    completed.weighted >=
      Math.max(previous.weighted, progress.reported ?? 0) * 1.2
  ) {
    recordCareerFact(
      g,
      u.ids,
      g.name,
      `店舗「${t.name}」13週売上 ${previous.weighted}→${completed.weighted}万円、実売${previous.quantity}→${completed.quantity}個（同じ担当チーム・取扱品目）`,
    );
    progress.reported = completed.weighted;
  }
}
