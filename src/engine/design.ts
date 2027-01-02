import { nativeActivityFee } from "./activityCosts";
import { addMoney } from "./money";
import { productionCoefficient } from "./productionCoefficients";
import { field, materials } from "./catalog";
import type { Game, Item, Task } from "./types";
export type Effort = 0 | 1 | 2;
export const maxPerformance = 200;
const maxDesignAbility = 100;
const limitDesignAbility = (n: number) =>
  Math.max(0, Math.min(maxDesignAbility, n));

// Unit skill includes a sqrt(headcount) throughput advantage. For the design
// result use average effective individual skill, not total team throughput.
export function designAbility(ability: number, members = 1) {
  return limitDesignAbility(ability / Math.sqrt(Math.max(1, members)));
}
export const budgets = [
  { name: "短期", fee: 8, speed: 1.35, strength: 0.85 },
  { name: "標準", fee: 12, speed: 1, strength: 1 },
  { name: "重点", fee: 18, speed: 0.65, strength: 1.18 },
] as const;
export const direction = (focus: number) =>
  focus < 0 ? "生産効率重視" : focus > 0 ? "性能重視" : "バランス";
export function design(
  p: Item,
  ability: number,
  focus = 0,
  effort: Effort = 1,
  weight: number = budgets[effort].strength,
) {
  const d = budgets[effort];
  // Allocate a fixed performance × throughput budget for this team and effort.
  const quality = limitDesignAbility(ability);
  const strength = (40 + Math.round(quality * 0.6)) * weight;
  const ratio = 1.3 ** (focus / 5);
  const q = p.own
    ? Math.max(
        p.q,
        Math.min(
          maxPerformance,
          p.q +
            Math.max(
              0,
              Math.round(
                ((quality * weight) / (10 + 3 * ((p.version ?? 1) - 1))) *
                  Math.min(1, (maxPerformance - p.q) / 45),
              ),
            ),
        ),
      )
    : Math.max(1, Math.min(maxPerformance, Math.round(strength * ratio)));
  const efficiency = p.own ? (p.efficiency ?? 1) : strength / q;
  return {
    fee: d.fee,
    efficiency,
    price: p.own ? p.price : Math.max(1, Math.round(p.price * ratio)),
    q,
    step: Math.max(1, Math.round((10 + ability * 0.38) * d.speed)),
  };
}
export function throughput(p: Item, skill: number, equipment: number) {
  return Math.floor(
    productionCoefficient(p) *
      Math.max(
        1,
        Math.round(
          (3 + Math.floor(skill / 12) + 2 * equipment) * (p.efficiency ?? 1),
        ),
      ),
  );
}

type Project = Extract<Task, { role: 0 }>;
export type Technology = {
  categories: Record<string, number>;
  fields: Record<string, number>;
};
export type Work = {
  kind: string;
  base: number;
  cost: number;
  focus: number;
  strength: number;
  weeks: number;
  units: number;
  bonus: number;
};
export function expertise(g: Game, p: Item) {
  const lab = g.technology;
  if (!lab) return 0;
  const direct = lab.categories[p.category ?? p.name] ?? 0;
  const related = lab.fields[field(p)] ?? 0;
  // Existing components can also transfer knowledge across product families.
  const common = materials(p).reduce(
    (v, m) => Math.max(v, lab.categories[m.name] ?? 0),
    0,
  );
  return Math.min(100, direct + related * 0.55 + common * 0.2);
}
export function learn(g: Pick<Game, "technology">, p: Item) {
  const lab = (g.technology ??= { categories: {}, fields: {} });
  const key = p.category ?? p.name,
    area = field(p);
  const add = (table: Record<string, number>, key: string, n: number) => {
    const old = table[key] ?? 0;
    table[key] = Math.min(100, old + Math.ceil((n * (100 - old)) / 100));
  };
  add(lab.categories, key, p.own ? 5 : 12);
  add(lab.fields, area, p.own ? 3 : 7);
}
// Rebuild only from milestones actually present in legacy saves.
export function restoreTechnology(
  company: Pick<Game, "technology">,
  products: Item[],
) {
  if (company.technology) return;
  for (const p of products) {
    if (!p.own || !p.category) continue;
    for (const event of p.life?.events ?? []) {
      if (event.text === "開発完了") learn(company, { ...p, own: false });
      else if (event.text.startsWith("改良 v")) learn(company, p);
    }
  }
}
export const stage = (n = 0) =>
  n >= 100 ? "完成" : n >= 75 ? "検証" : n >= 20 ? "設計・試作" : "企画";
export function difficulty(p: Item) {
  const parts = materials(p);
  return Math.min(
    200,
    32 +
      parts.length * 12 +
      parts.reduce((n, m) => n + 4 * m.count, 0) +
      ((
        { 情報機器: 16, 家電: 10, 自動車: 42, 化学: 6 } as Record<
          string,
          number
        >
      )[field(p)] ?? 0),
  );
}
export function forecast(g: Game, t: Project, ability: number, members = 1) {
  const p = g.items[t.item],
    tech = expertise(g, p),
    d = budgets[t.effort ?? 1];
  const kind = p.own
    ? "マイナー改良"
    : t.predecessor != null
      ? "後継製品"
      : tech
        ? "新規開発"
        : "未経験分野";
  const base = Math.round(
    difficulty(p) *
      (p.own ? 0.65 : t.predecessor != null ? 0.85 : tech ? 1 : 1.25),
  );
  const fee = nativeActivityFee(t.investment, d.fee, g.moneyUnit);
  const boost = Math.sqrt(fee / nativeActivityFee(undefined, d.fee, g.moneyUnit));
  const focus = t.focus ?? 0;
  const progress = t.progress ?? 0;
  const old = t.project ?? {
    kind,
    base,
    cost: 0,
    focus: focus * progress,
    strength: d.strength * progress,
    weeks: 0,
    units: (progress * base) / 100,
    bonus: 0,
  };
  const ambition =
    t.goal == null ? 0 : Math.max(p.own ? 0 : -25, t.goal - (p.own ? p.q : 80));
  const required = old.base + Math.round(ambition * 0.85);
  const pace = Math.max(
    1,
    Math.round((10 + ability * 0.38) * d.speed * boost * (1 + tech / 150)),
  );
  const remaining = Math.max(1, required - old.units);
  const step = Math.min(
    100 - progress,
    pace >= remaining
      ? 100 - progress
      : Math.min(
          99 - progress,
          Math.max(1, Math.round(((100 - progress) * pace) / remaining)),
        ),
  );
  const gain = tech * 0.18 + Math.min(25, ambition * 0.45) + 12 * (boost - 1);
  const qualityAbility = designAbility(ability, members);
  // Legacy saves accumulated team throughput as abilityWork. Preserve the
  // completed work but bound its design contribution; historical team sizes
  // are not available and must not be invented.
  const previous = Math.max(
    0,
    Math.min(
      progress * maxDesignAbility,
      t.abilityWork ?? progress * qualityAbility,
    ),
  );
  const avg = (previous + qualityAbility * (100 - progress)) / 100;
  const extra = (old.bonus + gain * (100 - progress)) / 100;
  const direction = (old.focus + focus * (100 - progress)) / 100;
  const strength = (old.strength + d.strength * (100 - progress)) / 100;
  const weighted = design(p, avg, direction, 1, strength);
  const q = p.own
    ? Math.max(
        p.q,
        Math.min(
          maxPerformance,
          p.q +
            Math.max(
              0,
              Math.round(
                (weighted.q - p.q) * (1 + direction * 0.09) +
                  (extra * 0.13 * (maxPerformance - p.q)) / 100,
              ),
            ),
        ),
      )
    : Math.max(1, Math.min(maxPerformance, Math.round(weighted.q + extra)));
  const efficiency = p.own
    ? Math.max(
        p.efficiency ?? 1,
        Math.min(
          1.65,
          (p.efficiency ?? 1) *
            (1 + Math.max(0, -direction) * 0.012 + Math.min(0.02, tech / 3000)),
        ),
      )
    : weighted.efficiency * (1 + tech / 450);
  const next: Work = {
    ...old,
    cost: g.moneyUnit === "JPY" ? addMoney(old.cost, fee) : old.cost + fee,
    weeks: old.weeks + 1,
    units: old.units + Math.min(pace, remaining),
    focus: old.focus + step * focus,
    strength: old.strength + step * d.strength,
    bonus: old.bonus + step * gain,
  };
  return {
    ...weighted,
    fee,
    q,
    efficiency,
    step,
    tech,
    kind: old.kind,
    required,
    pace,
    next,
    weeks: Math.ceil(remaining / pace),
    qualityAbility,
    abilityWork: previous + qualityAbility * step,
  };
}
