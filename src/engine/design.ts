import type { Item, Task } from "./types";
export type Effort = 0 | 1 | 2;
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
) {
  const d = budgets[effort];
  // Allocate a fixed performance × throughput budget for this team and effort.
  const strength = (40 + Math.round(ability * 0.6)) * d.strength;
  const ratio = 1.3 ** (focus / 5);
  const q = p.own
    ? p.q +
      Math.max(
        0,
        Math.round(
          ((ability * d.strength) / (10 + 3 * ((p.version ?? 1) - 1))) *
            Math.min(1, (160 - p.q) / 45),
        ),
      )
    : Math.max(1, Math.round(strength * ratio));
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
  return Math.max(
    1,
    Math.round(
      (3 + Math.floor(skill / 12) + 2 * equipment) * (p.efficiency ?? 1),
    ),
  );
}
export function forecast(
  p: Item,
  ability: number,
  focus = 0,
  effort: Effort = 1,
  task?: Extract<Task, { role: 0 }>,
) {
  const progress = task?.progress ?? 0;
  const previous = task?.abilityWork ?? progress * ability;
  const estimate = design(
    p,
    (previous + ability * (100 - progress)) / 100,
    focus,
    effort,
  );
  const step = design(p, ability, focus, effort).step;
  return {
    ...estimate,
    step,
    abilityWork: previous + ability * Math.min(step, 100 - progress),
  };
}
