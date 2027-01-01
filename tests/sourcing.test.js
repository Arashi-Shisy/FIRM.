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

const purchase = (item, count = 10) => ({
  role: 6,
  buy: true,
  item,
  count,
  company: item,
  label: "調達" + item,
});
const standardStaff = (g, id = 0) => {
  g.people[id].salary = 16;
  g.people[id].skills[6] = 60;
  g.economy.profiles[id].experience = 0;
  g.economy.profiles[id].familiarity = {
    6: { 電子部品: 100, 鋼材: 100, 繊維: 100 },
  };
};
test("複数品目の調達担当は副品目でも再利用し、給与を管理負荷で配賦する", () => {
  const g = restore(initial);
  standardStaff(g);
  g.units = [
    {
      role: 6,
      ids: [0],
      name: "調達ポートフォリオ",
      task: { ...purchase(0), more: [purchase(1)] },
    },
  ];
  const quote = { company: 0, price: 10, capacity: 10 };
  const before = structuredClone(g);
  const a = buyCost(g, 0, 10, undefined, quote);
  const b = buyCost(g, 1, 10, undefined, quote);
  for (const c of [a, b]) {
    assert.equal(c.newWorkers, 0);
    assert.equal(c.unitName, "調達ポートフォリオ");
    assert.equal(c.totalPoints, 6);
    assert.equal(c.reservedPoints, 2);
    assert.equal(c.points, 4);
    assert.equal(c.usedPoints, 2);
    assert.equal(c.teamWages, 16);
    assert.equal(c.wages, 8);
    assert.equal(c.labor, 0.8);
    assert.equal(c.total, 10.8);
    assert.equal(c.additional, 10);
  }
  assert.equal(a.wages + b.wages, 16);
  assert.deepEqual(g, before);
});

test("他品目の契約・スポット併用と直近実績の管理枠を確保する", () => {
  const g = restore(initial);
  standardStaff(g);
  const unit = {
    role: 6,
    ids: [0],
    name: "調達",
    task: { ...purchase(0), contractId: 1, more: [purchase(1)] },
  };
  g.units = [unit];
  g.economy.contracts = [
    { id: 1, buyer: g.controlledId, item: 0, status: "active", count: 4 },
  ];
  const quote = { company: 0, price: 10, capacity: 10 };
  const minimum = buyCost(g, 1, 10, unit, quote);
  assert.equal(minimum.reservedPoints, 3);
  assert.equal(minimum.points, 3);
  unit.usage = { 0: 4, 1: 2 };
  const recent = buyCost(g, 1, 10, unit, quote);
  assert.equal(recent.reservedPoints, 4);
  assert.equal(recent.points, 2);
  assert.equal(recent.usedPoints, 2);
  assert.equal(recent.wages, (16 * 2) / 6);
  assert.equal(recent.additional, 10);
  // Once the other line's contract has expired it does not reserve
  // hypothetical future management work.
  g.economy.contracts[0].status = "expired";
  assert.equal(buyCost(g, 1, 10, unit, quote).reservedPoints, 0);
});

test("他品目で共有管理枠を使い切った担当を使わず、明示した担当なら不足を表示する", () => {
  const g = restore(initial);
  standardStaff(g);
  const unit = {
    role: 6,
    ids: [0],
    name: "飽和",
    task: { ...purchase(0), more: [purchase(1), purchase(2), purchase(3)] },
  };
  g.units = [unit];
  const quote = { company: 0, price: 10, capacity: 10 };
  const explicit = buyCost(g, 3, 10, unit, quote);
  assert.equal(explicit.reservedPoints, 6);
  assert.equal(explicit.points, 0);
  assert.equal(explicit.covered, 0);
  assert.equal(explicit.total, undefined);
  assert.equal(explicit.newWorkers, 0);
  assert.match(
    sourcingRecommendation(sourcingCost(g, 3, 10, unit, quote), g.cash),
    /他品目の管理枠/,
  );
  const fresh = buyCost(g, 3, 10, undefined, quote);
  assert.equal(fresh.newWorkers, 1);
  assert.equal(fresh.total, 10 + g.economy.wage / 10);
  standardStaff(g, 1);
  g.units.push({ role: 6, ids: [1], name: "待機" });
  const idle = buyCost(g, 3, 10, undefined, quote);
  assert.equal(idle.unitName, "待機");
  assert.equal(idle.newWorkers, 0);
  assert.equal(idle.total, 11.6);
  // An explicitly selected staffed desk is never silently replaced by
  // another unit, even when the alternative would be more convenient.
  assert.equal(buyCost(g, 3, 10, unit, quote).covered, 0);
});
