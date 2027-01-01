import assert from "node:assert/strict";
import { seedWorld, startWorld } from "../src/engine/catalog.ts";
import { advance } from "../src/engine/week.ts";
const g = startWorld(seedWorld("検証", 42, "test", { companies: 500 }));
const start = performance.now();
for (let i = 0; i < 52; i++) advance(g);
const ms = (performance.now() - start) / 52;
const depth = [0, 0, 0];
for (const [i, f] of g.economy.firms.entries()) {
  if (f.book.failed != null) continue;
  const { units, groups, orgWeek } = f.business;
  depth[groups.some((a) => a.division) ? 2 : groups.length ? 1 : 0]++;
  const people = new Set(units.flatMap((u) => u.ids)),
    departments = new Set(),
    teams = new Set();
  for (const a of groups) {
    for (const j of a.children) {
      const assigned = a.division ? departments : teams;
      assert.ok(!assigned.has(j));
      assert.ok(a.division ? groups[j]?.division === false : units[j]);
      assigned.add(j);
    }
    if (a.manager == null) continue;
    assert.equal(g.economy.profiles[a.manager].employer, i);
    assert.ok(!people.has(a.manager));
    people.add(a.manager);
  }
  if (orgWeek?.week === g.week - 1)
    for (const k of ["wages", "activity", "sales", "cost", "purchases"])
      assert.equal(
        orgWeek.company[k],
        orgWeek.allocated[k] + orgWeek.unallocated[k],
      );
}
const firms = g.economy.firms.filter((f) => f.book.failed == null),
  units = firms.flatMap((f) => f.business.units),
  groups = firms.flatMap((f) => f.business.groups);
const employees = g.economy.profiles.filter((p) => p.employer != null).length;
console.log({
  firms: firms.length,
  employees,
  units: units.length,
  departments: groups.filter((a) => !a.division).length,
  divisions: groups.filter((a) => a.division).length,
  managers: groups.filter((a) => a.manager != null).length,
  frontline: units.flatMap((u) => u.ids).length / employees,
  profit: firms.reduce(
    (s, f) => s + f.history.slice(-13).reduce((n, h) => n + h.profit, 0),
    0,
  ),
  markets: g.economy.markets.filter((m) => m.products.some((p) => p.sold))
    .length,
  vacancies: units.filter((u) => u.vacancy).length,
  depth,
  ms,
});
