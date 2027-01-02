import assert from "node:assert/strict";
import test from "node:test";
import {
  allocateRetail,
  retailUnitTicks,
} from "../src/engine/retailCoefficients.ts";
import { planExpansion } from "../src/engine/growth.ts";

function reference(points, lines) {
  const rows = lines.map((l) => ({
    ...l,
    available:
      l.available == null
        ? Infinity
        : Number.isFinite(l.available)
          ? l.available
          : 0,
    cost: retailUnitTicks(l.item),
    used: 0,
    count: 0,
  }));
  const work = new Map();
  let left = Math.floor(points * 24);
  for (;;) {
    let winner;
    for (const row of rows) {
      if (row.count >= row.available || row.cost > left) continue;
      const a = row.item.category,
        b = winner?.item.category;
      if (
        !winner ||
        (work.get(a) ?? 0) < (work.get(b) ?? 0) ||
        (a === b && row.used < winner.used)
      )
        winner = row;
    }
    if (!winner) break;
    const category = winner.item.category;
    winner.count++;
    winner.used += winner.cost;
    left -= winner.cost;
    work.set(category, (work.get(category) ?? 0) + winner.cost);
  }
  return {
    units: new Map(rows.map((r) => [r.key, r.count])),
    usedPoints: (Math.floor(points * 24) - left) / 24,
    unusedPoints: left / 24,
  };
}
test("大口小売の並び順・端数・欠品・同一カテゴリの配分は逐次処理と一致", () => {
  const names = [
    "スマートフォン",
    "スーパーカー",
    "モニター",
    "デスクトップPC",
    "電気自動車",
    "シャンプー",
    "ニット帽",
    "無線マウス",
    "外付けSSD",
  ];
  let seed = 42;
  const draw = (n) =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n;
  for (let i = 0; i < 500; i++) {
    const lines = Array.from({ length: 1 + draw(14) }, (_, k) => ({
      key: String(k),
      item: { name: "商品" + k, category: names[draw(names.length)] },
      available: [undefined, Infinity, 0, draw(400), draw(400)][draw(5)],
    }));
    const points = 128 + draw(10000) / 16;
    assert.deepEqual(allocateRetail(points, lines), reference(points, lines));
  }
  const result = allocateRetail(1_000_000_000, [
    { key: "a", item: { name: "スマートフォン" } },
    { key: "b", item: { name: "スーパーカー" } },
  ]);
  assert.deepEqual([...result.units.values()], [500_000_000, 125_000_000]);
});
test("大口増設で段階的な設備費・採用費・厳密な損益分岐と予算上限を維持", () => {
  for (const wage of [0, 3, 90])
    for (const unitMargin of [0, 0.5, 1, 10, 16])
      for (const spare of [0, 240, 1234, 91234]) {
        const e = {
          capacity: 10,
          existing: 8000,
          free: 7,
          maxCapacity: 10000,
          cost: 100,
          life: 20,
          fee: 1,
        };
        const x = {
          equipment: e,
          requested: 2000,
          staffCapacity: 7,
          existingTeams: 2000,
          wage,
          unitCost: 1,
          unitMargin,
          reserve: 5,
          spare,
        };
        let expected;
        for (let n = 1; n <= 2000; n++) {
          const hires = Math.ceil(n / 7),
            packages = Math.ceil(Math.max(0, n - 7) / 10);
          const fixed = hires * wage + packages * 6,
            investment = packages * 100 + fixed * 5 + 2 * n;
          if (investment <= spare && unitMargin * n > fixed)
            expected = { quantity: n, hires, packages, fixed, investment };
        }
        assert.deepEqual(planExpansion(x), expected);
      }
});
