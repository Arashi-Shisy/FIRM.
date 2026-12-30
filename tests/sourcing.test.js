import { test } from "node:test";
import assert from "node:assert/strict";
import { world, restore } from "../src/engine/index.ts";
import { install, facility, loadFor } from "../src/engine/facilities.ts";
import {
  makeCost,
  buyCost,
  sourcingCost,
  sourcingRecommendation,
} from "../src/engine/sourcing.ts";

const initial = world("費用比較", 42, "fixed", { companies: 20 });
test("大口調達は個数で要員を増やさず、実給与または新規採用費を一度加える", () => {
  const g = restore(initial);
  const quote = { company: 0, price: 10, capacity: 80 };
  const fresh = buyCost(g, 0, 80, undefined, quote);
  assert.equal(fresh.newWorkers, 1);
  assert.equal(fresh.total, 10 + g.economy.wage / 80);
  assert.equal(fresh.additional, fresh.total);
  g.people[0].salary = 16;
  g.units.push({ role: 6, ids: [0], name: "調達" });
  const current = buyCost(g, 0, 80, undefined, quote);
  assert.equal(current.newWorkers, 0);
  assert.equal(current.total, 10.2);
  assert.equal(current.additional, 10);
  const partial = buyCost(g, 0, 81, undefined, quote);
  assert.equal(partial.covered, 80);
  assert.equal(partial.total, undefined);
  assert.equal(partial.additional, undefined);
  g.units[0].task = {
    role: 6,
    buy: true,
    item: 1,
    count: 4,
    company: 1,
    label: "別品目",
  };
  assert.equal(buyCost(g, 0, 80, undefined, quote).newWorkers, 1);
});
test("内製の共有設備と既存人員は二重に使用せず、取得額と費用を分離する", () => {
  const g = restore(initial);
  // Pick two separate SKUs using the same equipment.
  const id = g.items.findIndex(
    (p, i) =>
      !p.mat &&
      g.items.some((q, j) => j !== i && !q.mat && facility(q) === facility(p)),
  );
  const key = facility(g.items[id]);
  const other = g.items.findIndex((p, i) => i !== id && facility(p) === key);
  install(g, key);
  g.people[0].skills[1] = 60;
  g.people[1].skills[1] = 60;
  g.units = [
    {
      role: 1,
      ids: [0],
      name: "別製品",
      task: { role: 1, item: other, label: "別製品", target: 6 },
    },
    { role: 1, ids: [1], name: "生産" },
  ];
  const load = loadFor(g, g.units[0]);
  assert.ok(load > 0);
  const a = makeCost(g, id, 10);
  assert.ok(a.investment > 0);
  assert.ok(a.total > a.additional);
  assert.ok(a.labor > 0);
  assert.ok(a.fixed > 0);
  const before = structuredClone(g);
  const compare = sourcingCost(g, id, 10, undefined, {
    company: 0,
    price: 9,
    capacity: 10,
  });
  assert.equal(compare.buy.total, 9 + g.economy.wage / 10);
  assert.equal(compare.make.investment, a.investment);
  assert.deepEqual(g, before);
});
test("不完全な見積と既存契約では断定しない", () => {
  const g = restore(initial);
  const c = sourcingCost(g, 0, 8, undefined, {
    company: 0,
    price: 5,
    capacity: 3,
  });
  assert.match(sourcingRecommendation(c, g.cash), /保留/);
  g.economy.contracts.push({
    buyer: g.controlledId,
    item: 0,
    status: "active",
    count: 4,
  });
  const d = sourcingCost(g, 0, 8, undefined, {
    company: 0,
    price: 5,
    capacity: 8,
  });
  assert.match(sourcingRecommendation(d, g.cash), /既存の仕入契約/);
});

test("供給見込みがあっても営業担当不在の会社は外部調達総コストの候補から除く", async () => {
  const { offers } = await import("../src/engine/partners.ts");
  const g = restore(initial);
  const id = 0;
  const providers = offers(g, id, true);
  assert.ok(providers.some((q) => q.capacity > 0 && q.staffing.candidates > 0));
  for (const q of providers)
    for (const u of g.economy.firms[q.company].business.units)
      if (u.role === 2) u.ids = [];
  assert.ok(offers(g, id, true).some((q) => q.capacity > 0));
  const cost = buyCost(g, id, 1);
  assert.equal(cost.covered, 0);
  assert.equal(cost.total, undefined);
});
