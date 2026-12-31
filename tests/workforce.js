import { scale } from "../src/engine/management.ts";

export function workforce(g) {
  const alive = g.economy.firms.filter((f) => f.book.failed == null);
  const sizes = {},
    mix = {};
  let vacancies = 0,
    profit = 0;
  for (const f of alive) {
    const units = f.business.units;
    const size = scale(f.plants);
    sizes[size] = (sizes[size] ?? 0) + 1;
    const kind =
      [1, 2, 3].filter((r) => units.some((u) => u.task?.role === r)).join("") ||
      "idle";
    mix[kind] = (mix[kind] ?? 0) + 1;
    vacancies += units.filter(
      (u) => u.vacancy || (u.inbound != null && !u.ids.length),
    ).length;
    profit += f.history.slice(-13).reduce((n, h) => n + h.profit, 0);
  }
  return {
    sizes,
    mix,
    vacancies,
    profit,
    staff: g.economy.profiles.filter(
      (p) =>
        p.employer != null && g.economy.firms[p.employer].book.failed == null,
    ).length,
  };
}
