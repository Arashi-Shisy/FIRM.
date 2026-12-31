import { staffCount } from "../src/engine/economy.ts";

export function cohort(g, initial, first) {
  const firms = g.economy.firms.slice(initial);
  const mature = firms.filter(
    (f) => f.book.failed == null && g.week - f.foundedWeek >= 104,
  );
  const dormant = mature.filter(
    (f) =>
      !staffCount(g, g.economy.firms.indexOf(f)) &&
      !f.history.some((h) => h.sales),
  );
  const times = [...first.values()].sort((a, b) => a - b);
  const modes = {};
  for (const f of firms) {
    const mode = f.business.management.entry?.plan?.mode ?? "未設定";
    modes[mode] = (modes[mode] ?? 0) + 1;
  }
  return {
    first: times.length,
    insolvent: firms.filter((f) => f.book.failed != null && !f.book.closed)
      .length,
    closed: firms.filter((f) => f.book.closed).length,
    rescued: firms.filter((f) => f.business.management.entry?.attempts).length,
    median: times[Math.floor(times.length / 2)],
    max: times.at(-1),
    mature: mature.length,
    dormant: dormant.length,
    modes,
  };
}
