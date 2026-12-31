import test from "node:test";
import assert from "node:assert/strict";
import { world, apply, advance, restore } from "../src/engine/index.ts";
import { A, cashPlan } from "../src/engine/accounting.ts";
import {
  facility,
  holdings,
  packageFor,
  retail,
  upkeep,
} from "../src/engine/facilities.ts";
import { productionPlan } from "../src/engine/planning.ts";

test("設備の種類・規模に応じた維持費は標準取得額基準で、大型の能力・償却期間は不変", () => {
  for (const [key, small, large] of [
    [retail, 1, 3],
    ["鉄生産設備", 1, 2],
    ["電子部品組立設備", 1, 3],
    ["家電製造設備", 1, 3],
    ["自動車製造設備", 2, 4],
  ]) {
    assert.equal(packageFor(key).fee, small);
    assert.equal(packageFor(key, true).fee, large);
    assert.equal(packageFor(key).capacity, 10);
    assert.equal(packageFor(key, true).capacity, 30);
    assert.equal(packageFor(key).life, 104);
    assert.equal(packageFor(key, true).life, 208);
  }
});

test("遊休・償却済み設備も固定維持費を一度だけ計上し、売却すると将来の費用が消える", () => {
  let g = world("設備維持", 42, "test", { companies: 20 });
  const key = retail;
  g = apply(g, { type: "invest", key, large: true });
  const fee = packageFor(key, true).fee;
  const lot = g.book.equipment.at(-1);
  // Fully depreciated facility: preserve capacity and maintenance, not carrying value.
  g.book.balance[A.Retained] += lot[0];
  g.book.balance[A.Plant] -= lot[0];
  lot[0] = lot[1] = 0;
  g.book.delta.fill(0);
  assert.equal(cashPlan(g).maintenance, fee);
  assert.equal(productionPlan(g).maintenance, fee);
  const before = g.cash;
  advance(g);
  assert.equal(g.book.weeks.at(-1)[A.Admin], fee);
  assert.equal(g.book.weeks.at(-1)[A.Depreciation], 0);
  assert.equal(g.cash, before - fee);
  assert.equal(holdings(g.book).get(key).capacity, 30);
  assert.equal(upkeep(g.book), fee);
  g = apply(g, { type: "dispose", key, large: true });
  assert.equal(upkeep(g.book), 0);
});

test("旧セーブは簿価・既存履歴・能力・乱数を維持して将来の費用だけ移行", () => {
  let g = world("旧設備", 42, "test", { companies: 20 });
  const key = facility(g.items[5]);
  g = apply(g, { type: "invest", key, large: true });
  const b = g.book;
  b.equipment[0][2].fee = 2;
  const npc = g.economy.firms.find((f) =>
    f.book.equipment.some(
      (l) => l[2] && packageFor(l[2].key, l[2].capacity > 10).fee > 1,
    ),
  );
  const npcLot = npc.book.equipment.find(
    (l) => l[2] && packageFor(l[2].key, l[2].capacity > 10).fee > 1,
  );
  npcLot[2].fee = 1;
  const original = structuredClone(g);
  const loaded = restore(g);
  assert.deepEqual(g, original);
  assert.deepEqual(loaded.book.balance, original.book.balance);
  assert.deepEqual(loaded.book.weeks, original.book.weeks);
  assert.equal(loaded.seed, original.seed);
  assert.deepEqual(
    loaded.book.equipment[0].slice(0, 2),
    original.book.equipment[0].slice(0, 2),
  );
  assert.equal(loaded.book.equipment[0][2].fee, packageFor(key, true).fee);
  for (const f of loaded.economy.firms)
    for (const [, , s] of f.book.equipment)
      if (s) assert.equal(s.fee, packageFor(s.key, s.capacity > 10).fee);
  assert.deepEqual(restore(loaded).book, loaded.book);
});
