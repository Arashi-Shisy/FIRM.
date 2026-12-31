import test from "node:test";
import assert from "node:assert/strict";
import { world, apply, advance, restore } from "../src/engine/index.ts";
import { A, carrying } from "../src/engine/accounting.ts";
import {
  facility,
  facilityAllocation,
  facilityAccess,
  lineChoice,
  recordUse,
  retail,
} from "../src/engine/facilities.ts";
import { productionPlan } from "../src/engine/planning.ts";

function setup(role = 1) {
  let g = world("専用設備", 42, "test", { companies: 20 });
  for (let i = 0; i < 3; i++) {
    g = apply(g, { type: "hire", id: i, salary: 9, job: role });
    g.people[i].skills[role] = 90;
    g = apply(g, { type: "team", role, name: "ライン" + i, ids: [i] });
    g = apply(g, {
      type: "assign",
      index: i,
      task:
        role === 1
          ? { role: 1, item: 0, label: "電子部品", stock: 100 }
          : { role: 3, name: "店" + i, list: [0], rate: 100, label: "店舗" },
    });
  }
  return g;
}
test("専用ラインは一つの設備を独占し、共用設備との重複使用がない", () => {
  let g = setup();
  const key = facility(g.items[0]);
  g = apply(g, { type: "invest", key });
  g = apply(g, { type: "invest", key, large: true });
  const before = structuredClone(g);
  g = apply(g, { type: "facilityLine", index: 0, size: "small" });
  assert.deepEqual(g.book, before.book);
  assert.equal(before.units[0].facilityLine, undefined);
  assert.equal(lineChoice(g, g.units[1], "small").available, 0);
  assert.throws(
    () => apply(g, { type: "facilityLine", index: 1, size: "small" }),
    /割当可能/,
  );
  assert.throws(() => apply(g, { type: "dispose", key }), /専用設備/);
  const plan = productionPlan(g);
  assert.deepEqual(facilityAccess(plan.facilities, g.units[0]), [0]);
  assert.deepEqual(facilityAccess(plan.facilities, g.units[1]), [1]);
  assert.equal(plan.capacity.get(0), 30);
  const old = restore(JSON.parse(JSON.stringify(g)));
  advance(g);
  advance(old);
  assert.deepEqual(g, old);
  assert.equal(g.items[0].qty, 30);
  assert.equal(g.book.balance[A.Inventory], carrying(g.items[0]));
  assert.deepEqual(
    g.book.equipment.map((l) => l[2].used),
    [10, 20],
  );
});
test("設備購入・割当・大型化を既存帳簿に記録し、解体すると共用に戻る", () => {
  let g = setup();
  const key = facility(g.items[0]);
  const cash = g.cash;
  g = apply(g, { type: "facilityLine", index: 0, size: "small", buy: true });
  const small = g.book.equipment[0][0];
  assert.equal(g.cash, cash - small);
  assert.equal(g.book.balance[A.Plant], small);
  g = apply(g, { type: "facilityLine", index: 0, size: "large", buy: true });
  assert.equal(g.book.equipment.length, 2);
  assert.equal(g.units[0].facilityLine, "large");
  assert.deepEqual(facilityAccess(facilityAllocation(g), g.units[0]), [1]);
  g = apply(g, { type: "deleteTeam", index: 0 });
  assert.equal(facilityAllocation(g).shared, undefined);
  g = apply(g, { type: "dispose", key, large: true });
  assert.equal(g.book.equipment.length, 1);
});
test("専用店舗と共用店舗は独立した設備を使い、割当解除で戻せる", () => {
  let g = setup(3);
  g = apply(g, { type: "invest", key: retail });
  g = apply(g, { type: "invest", key: retail, large: true });
  g = apply(g, { type: "facilityLine", index: 1, size: "large" });
  const p = productionPlan(g);
  assert.deepEqual(facilityAccess(p.facilities, g.units[1]), [1]);
  assert.deepEqual(facilityAccess(p.facilities, g.units[0]), [0]);
  recordUse(g.book, retail, 5, facilityAccess(p.facilities, g.units[1]));
  assert.deepEqual(
    g.book.equipment.map((l) => l[2].used),
    [0, 5],
  );
  g = apply(g, { type: "facilityLine", index: 1, size: null });
  assert.equal(productionPlan(g).facilities.shared, undefined);
});
test("設備が移管・売却され不足した専用ラインは共用設備を借りない", () => {
  let g = setup();
  const key = facility(g.items[0]);
  g = apply(g, { type: "facilityLine", index: 0, size: "small", buy: true });
  g = apply(g, { type: "invest", key, large: true });
  // Simulate an equipment-only transfer. The line setting remains valid but unserved.
  g.book.equipment.shift();
  const p = productionPlan(g);
  assert.deepEqual(facilityAccess(p.facilities, g.units[0]), []);
  assert.equal(p.limits.get(g.units[0]), 0);
  assert.ok(p.limits.get(g.units[1]) > 0);
});
