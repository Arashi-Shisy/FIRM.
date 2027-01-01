import {
  retailUnitTicks,
  retailTicksPerPoint,
} from "../src/engine/retailCoefficients.ts";
import { install, keyFor } from "../src/engine/facilities.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { apply, skill } from "../src/engine/index.ts";
import { A, carrying } from "../src/engine/accounting.ts";
import { productionPlan, purchaseRoom } from "../src/engine/planning.ts";
import { firmState } from "../src/engine/business.ts";
import { design } from "../src/engine/design.ts";
import { world, advance, assign, restore } from "../src/engine/index.ts";

function setup(seed) {
  const g = world("Firm", seed, "fixed", { companies: 20 });
  function add(role, t) {
    const id = g.units.length;
    Object.assign(g.people[id], {
      hired: true,
      skills: Array(7).fill(84),
      salary: 9,
    });
    const u = { role, name: "U" + id, ids: [id] };
    assign(g, u, { role, label: "plan", ...t });
    // The fixture's stated abilities refer to fully familiar workers in the assigned category.
    const ids = t.list ?? (t.item != null ? [t.item] : []);
    if (ids.length && role !== 4)
      g.economy.profiles[id].familiarity = {
        [role]: Object.fromEntries(
          ids.map((i) => [g.items[i].category ?? g.items[i].name, 100]),
        ),
      };
    const key = keyFor(g, u.task);
    if (key) install(g, key);
    g.units.push(u);
  }
  add(0, { item: 5, name: "Phone" });
  for (let i = 0; i < 3; i++) advance(g);
  g.units[0].task = null;
  const item = g.items.length - 1;
  add(1, { item: 0 });
  add(1, { item: 4 });
  add(1, { item });
  add(3, { name: "Store", list: [item], rate: 120 });
  return g;
}
function run(initial, rate, target) {
  // Keep financing and outlet expansion identical across the three scenarios.
  const g = apply(restore(initial), { type: "bank", amount: 1000 });
  g.people[4].skills[3] = 60;
  g.units[4].task.rate = rate;
  g.units[3].task.target = target;
  const results = [];
  let profit = 0;
  for (let i = 1; i <= 26; i++) {
    if (i === 5) {
      const shop = {
        role: 3,
        name: "支店",
        ids: [5],
        facilityLine: "small",
        task: { ...g.units[4].task, name: "支店" },
      };
      g.people[5].skills[3] = 60;
      g.economy.profiles[5].familiarity = { 3: { スマートフォン: 100 } };
      g.people[5].salary = 9;
      g.people[5].hired = true;
      install(g, keyFor(g, shop.task));
      g.units.push(shop);
    }
    advance(g);
    profit += g.history.at(-1).net;
    if ([4, 13, 26].includes(i))
      results.push([profit, g.cash, g.items.at(-1).qty]);
  }
  assert.ok(g.units.every((u) => u.ids.length));
  return results;
}

test("同じ開発完了セーブから価格・週産を変え、短期と中期で利益順位が変わる", () => {
  // Compare the first four weeks with the first half year.
  // 専門性導入後のseed3では立ち上がりの在庫負担と半年後の数量効果を両方観測できる。
  // 旧seed7・140%の結果はbenchmarks/career-experience-b2.mdに記録する。比較の不等式は維持。
  const g = setup(3);
  const lean = run(g, 145, 8),
    volume = run(g, 145, 10),
    premium = run(g, 150, 10);
  assert.ok(
    lean[0][0] > volume[0][0] &&
      lean[0][1] > volume[0][1] &&
      lean[0][2] < volume[0][2],
  );
  assert.ok(volume[2][0] > lean[2][0] && volume[2][0] > premium[2][0]);
  assert.deepEqual(run(JSON.parse(JSON.stringify(g)), 145, 8), lean);
  assert.equal(g.week, 4);
});
test("目標在庫・休止を仕入枠に反映し、掛金と現金を超えない", () => {
  const g = setup(3),
    u = g.units[3],
    x = g.items.at(-1);
  const before = g.units[3].task;
  const edit = (target, stock) =>
    apply(g, {
      type: "editTask",
      index: 3,
      task: { ...before, target, stock },
    });
  assert.throws(() => edit(-1, 4));
  assert.throws(() => edit(1, 0.5));
  assert.equal(productionPlan(edit(0, 8)).needs.get(0), 0);
  const draft = structuredClone(edit(6, 4));
  assert.equal(u.task.target, undefined);
  const plan = productionPlan(draft);
  assert.equal(plan.limits.get(draft.units[3]), 4);
  assert.equal(purchaseRoom(draft, plan, 0, 4), 4);
  draft.items[0] = { ...draft.items[0], qty: 3 };
  assert.equal(purchaseRoom(draft, plan, 0, 4), 1);
  draft.book.balance[A.Payable] = -draft.cash;
  assert.equal(purchaseRoom(draft, plan, 0, 4), 0);
  const loaded = restore(JSON.parse(JSON.stringify(edit(6, 4))));
  advance(loaded);
  assert.equal(loaded.items.at(-1).weekly.made, 4);
  assert.equal(
    loaded.book.balance[A.Inventory],
    loaded.items.reduce((s, p) => s + carrying(p), 0),
  );
  assert.equal(x.qty, 0);
});
test("同一工程は能力を共有し増設時に維持費を計上、改良の伸びは逓減", () => {
  const g = setup(3);
  g.units[1].task.stock = 200; // Isolate shared machinery from automatic restocking.
  g.units.push({ ...g.units[1], name: "追加", ids: [5] });
  g.economy.profiles[5].familiarity = { 1: { 電子部品: 100 } };
  const invested = apply(g, {
    type: "invest",
    key: keyFor(g, g.units[1].task),
  });
  const sum = (a) =>
    [...productionPlan(a).limits.values()].reduce((x, y) => x + y);
  assert.equal(
    sum(invested) - sum(g),
    (Math.floor(skill(g, g.units.at(-1)) / 12) + 3) * 4,
  );
  advance(invested);
  assert.equal(invested.book.weeks.at(-1)[A.Admin], 5);
  const x = g.items.at(-1);
  assert.ok(design(x, 80).q > design({ ...x, version: 10 }, 80).q);
});
test("旧セーブの潜在需要は設備数に依存せず復元され、店舗枠は全商品で共有", () => {
  const g = setup(3);
  for (const m of g.economy.markets) {
    delete m.trend;
    delete m.potential;
    delete m.driver;
  }
  const a = restore(g),
    b = restore(g);
  for (const f of b.economy.firms) f.plants *= 2;
  advance(a);
  advance(b);
  assert.deepEqual(
    a.economy.markets.filter((m) => m.preference.length).map((m) => m.size),
    b.economy.markets.filter((m) => m.preference.length).map((m) => m.size),
  );
  const shops = a.economy.firms.flatMap((f, i) =>
    f.business.units.flatMap((u) =>
      u.task?.role === 3 && u.task.list.length > 1 ? [{ i, u }] : [],
    ),
  );
  assert.ok(shops.length);
  for (const { i, u } of shops) {
    const name = a.companies[i].name + " / " + u.task.name;
    const supply =
      a.economy.markets.reduce(
        (sum, m) =>
          sum +
          m.products
            .filter((p) => p.maker === name)
            .reduce((n, p) => n + p.supply * retailUnitTicks(a.items[m.id]), 0),
        0,
      ) / retailTicksPerPoint;
    const prior = g.economy.firms[i].business.units.find(
      (t) => t.name === u.name,
    );
    assert.ok(supply <= 3 + Math.floor(skill(firmState(g, i), prior) / 12));
  }
});
test("NPCは販売・在庫に応じて店舗構成と価格を変え、改良を再開する", () => {
  const g = setup(3);
  const shops = () =>
    g.economy.firms.flatMap((f) =>
      f.business.units.filter((u) => u.role === 3).map((u) => u.task),
    );
  const before = structuredClone(shops());
  const products = g.economy.firms.flatMap((f) =>
    Object.values(f.business.inventory).filter((x) => x.own),
  );
  const versions = products.map((x) => x.version);
  for (let i = 0; i < 13; i++) advance(g);
  const after = shops();
  assert.ok(after.some((t, i) => t && before[i] && t.rate !== before[i].rate));
  assert.ok(
    after.some(
      (t, i) => t && before[i] && t.list.length !== before[i].list.length,
    ),
  );
  assert.ok(products.some((p, i) => p.version > versions[i]));
  assert.ok(
    g.economy.firms.some((f) =>
      f.business.units.some((u) => u.task?.role === 1 && u.task.target === 0),
    ),
  );
});
test("前週価格の差は同条件に戻った後も潜在需要に残る", () => {
  const g = setup(3);
  const a = restore(g),
    b = restore(g);
  const price = g.items[5].price;
  a.economy.markets[5].average = price * 0.8;
  b.economy.markets[5].average = price * 2;
  for (let i = 0; i < 2; i++) {
    advance(a);
    advance(b);
    const x = a.economy.markets[5],
      y = b.economy.markets[5];
    assert.ok(x.trend > y.trend && x.potential > y.potential);
    x.average = y.average = price;
  }
});
