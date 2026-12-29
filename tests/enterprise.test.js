import { statements, A } from "../src/engine/accounting.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { world, apply, advance, restore, skill } from "../src/engine/index.ts";
import { calendar, limit, multiplier } from "../src/engine/economy.ts";
function staffed() {
  let g = world("自社", 22);
  for (let i = 0; i < 8; i++) g = apply(g, { type: "hire", id: i });
  return g;
}
test("世界生成、事前取引、四半期、年度、旧セーブ移行", () => {
  const g = world("自社", 42);
  assert.equal(calendar(13), "2026年 Q1");
  assert.equal(calendar(14), "2026年 Q2");
  assert.equal(calendar(53), "2027年 Q1");
  assert.ok(
    g.economy.firms.every(
      (f) => f.history.length === 13 && f.sold.some((n) => n > 0),
    ),
  );
  assert.ok(g.economy.trades.length);
  const old = structuredClone(g);
  delete old.economy;
  old.people.length = 48;
  const loaded = restore(old);
  assert.equal(loaded.people.length, g.people.length);
  advance(loaded);
  assert.equal(loaded.economy.firms[0].history.length, 14);
});
test("部署・事業部の管理補正、重複拒否、異動・退職", () => {
  let g = staffed();
  for (let i = 0; i < 5; i++)
    g = apply(g, { type: "team", name: "工場" + i, ids: [i], role: 1 });
  const group = (index, children, manager, division = false) => ({
    type: "group",
    index,
    group: { name: "組織" + index, children, manager, division },
  });
  const base = skill(g, g.units[0]);
  Object.assign(g.economy.profiles[5], {
    management: 20,
    aptitude: 100,
    personality: "指導型",
  });
  g = apply(g, group(0, [0, 1], 5));
  assert.ok(skill(g, g.units[0]) > base);
  const ratio = multiplier(g, g.economy.groups[0]);
  assert.equal(limit(g.economy.profiles[5]), 2);
  g = apply(g, group(0, [0, 1, 2], 5));
  assert.ok(multiplier(g, g.economy.groups[0]) < ratio);
  assert.throws(() => apply(g, group(1, [2, 3], 6)));
  g = apply(g, group(1, [3, 4], 6));
  g = apply(g, group(2, [0, 1], 7, true));
  g = apply(g, { type: "person", id: 0, action: "異動", value: 4 });
  assert.equal(skill(g, g.units[0]), 0);
  g.economy.profiles[7].age = 65;
  advance(g);
  assert.equal(g.economy.groups[2].manager, null);
  assert.ok(g.economy.profiles[7].former);
  assert.match(g.economy.profiles[7].career.at(-1), /引退/);
});
test("IPO条件・資金調達・二重上場防止", () => {
  const g = staffed();
  assert.throws(() => apply(g, { type: "ipo" }));
  for (let i = 0; i < 13; i++) advance(g);
  const before = g.cash;
  g.history[12].sales = 300;
  const listed = apply(g, { type: "ipo" });
  assert.equal(listed.cash, before + listed.economy.proceeds);
  assert.ok(listed.cash > before);
  const [statement] = statements(listed.book, 1, listed.week);
  assert.equal(statement.financingCF, listed.economy.proceeds);
  assert.equal(statement.d[A.Capital], -listed.economy.proceeds);
  assert.equal(statement.sales, 0);
  assert.equal(statement.net, 0);
  assert.throws(() => apply(listed, { type: "ipo" }));
});
test("引き抜き、評価、昇給、再ロード", () => {
  let g = world("自社", 3);
  assert.throws(() => apply(g, { type: "hire", id: 48, salary: 1 }));
  g = apply(g, { type: "hire", id: 48, salary: 15, job: 2 });
  assert.equal(g.economy.profiles[48].employer, null);
  g = apply(g, { type: "person", action: "評価", id: 48 });
  g = apply(g, { type: "person", action: "昇給", id: 48 });
  assert.equal(g.people[48].salary, 16);
  assert.ok(g.people[48].known);
  assert.deepEqual(restore(JSON.parse(JSON.stringify(g))), g);
});
