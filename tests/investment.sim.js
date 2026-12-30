import { world, advance } from "../src/engine/index.ts";
import { A, carrying } from "../src/engine/accounting.ts";
import assert from "node:assert/strict";
for (const seed of [42, 7]) {
  const g = world("技術投資", seed);
  const firms = g.economy.firms;
  const original = firms.map((f) => ({
    brand: f.business.brand,
    tech: JSON.stringify(f.business.technology),
  }));
  let research = 0,
    ads = 0,
    competitive = 0;
  const start = performance.now();
  for (let t = 0; t < 156; t++) {
    advance(g);
    const markets = new Map();
    for (const f of firms) {
      const b = f.business;
      const row = f.book.weeks.at(-1);
      if (row?.[A.Count] === t + 1) {
        research += row[A.Research];
        ads += row[A.Ads];
      }
      for (const u of b.units) {
        const a = u.task;
        if (a?.role === 5 && a.mode === 0 && a.lastRun === t + 1) {
          const key = b.inventory[a.item].category;
          if (markets.has(key)) competitive++;
          markets.set(key, true);
        }
      }
      if (t % 13 === 12) {
        assert.equal(
          f.book.balance.reduce((a, b) => a + b, 0),
          0,
        );
        assert.equal(
          f.book.balance[A.Inventory],
          Object.values(b.inventory).reduce((n, x) => n + carrying(x), 0),
        );
      }
    }
  }
  const ms = Math.round((performance.now() - start) / 156);
  const entries = firms
    .flatMap((f) => f.business.management?.events ?? [])
    .filter((a) => a.text.includes("参入")).length;
  const tech = firms.filter(
    (f, i) => JSON.stringify(f.business.technology) !== original[i]?.tech,
  ).length;
  const up = firms.filter(
    (f, i) => f.business.brand > original[i]?.brand,
  ).length;
  const down = firms.filter(
    (f, i) => f.business.brand < original[i]?.brand,
  ).length;
  const failed = firms.filter((f) => f.book.failed != null).length;
  console.log({
    seed,
    entries,
    research,
    ads,
    competitive,
    tech,
    up,
    down,
    failed,
    ms,
  });
  assert.ok(entries && research && ads && competitive && tech && up && down);
}
