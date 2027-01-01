import { offers } from "../src/engine/partners.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { world, apply, advance, restore } from "../src/engine/index.ts";
import { A, carrying, earnings, playerPost } from "../src/engine/accounting.ts";
import {
  orgForecast,
  previewOrgAllocation,
  contribution,
  orgPeople,
} from "../src/engine/orgManagement.ts";
function base() {
  let g = world("管理", 42, "org", { companies: 20 });
  for (let id = 0; id < 6; id++)
    g = apply(g, { type: "hire", id, job: id < 3 ? 1 : 3, salary: 9 });
  for (let i = 0; i < 3; i++) {
    g.people[i].skills[1] = 90;
    g = apply(g, { type: "team", role: 1, name: `生産${i}`, ids: [i] });
    g = apply(g, {
      type: "assign",
      index: i,
      task: { role: 1, item: 0, stock: 99, target: 6, label: "電子部品" },
      install: "small",
    });
  }
  g = apply(g, { type: "team", role: 3, name: "販売店", ids: [3] });
  g = apply(g, {
    type: "assign",
    index: 3,
    task: { role: 3, list: [5], name: "店舗", rate: 100, label: "販売" },
    install: "small",
  });
  g = apply(g, {
    type: "group",
    index: 0,
    group: { name: "製造部", division: false, children: [0, 1], manager: 4 },
  });
  g = apply(g, {
    type: "group",
    index: 1,
    group: { name: "営業部", division: false, children: [3], manager: null },
  });
  g = apply(g, {
    type: "group",
    index: 2,
    group: { name: "事業部", division: true, children: [0, 1], manager: 5 },
  });
  return g;
}
test("部署の目標を保存・能力配分し、在庫目標は全社共通。元状態と帳簿は不変", () => {
  const g = base(),
    before = structuredClone(g),
    goal = {
      people: 4,
      budget: 50,
      revenue: 100,
      production: [{ item: 0, quantity: 60, stock: 100 }],
    };
  const saved = apply(g, { type: "orgPlan", index: 0, plan: goal });
  assert.deepEqual(g, before);
  assert.equal(saved.units[0].task.target, 6);
  const p = previewOrgAllocation(g, 0, goal.production)[0];
  assert.equal(
    p.rows.reduce((n, r) => n + r.quantity, 0),
    p.allocated,
  );
  const next = apply(g, {
    type: "orgPlan",
    index: 0,
    plan: goal,
    allocate: true,
  });
  assert.deepEqual(g, before);
  assert.deepEqual(next.book, before.book);
  assert.equal(
    next.units[0].task.target + next.units[1].task.target,
    p.allocated,
  );
  assert.equal(next.units[2].task.target, 6);
  assert.deepEqual(
    next.units.slice(0, 3).map((u) => u.task.stock),
    [100, 100, 100],
  );
  assert.deepEqual(
    restore(JSON.parse(JSON.stringify(next))).economy.groups[0].plan,
    goal,
  );
  const excess = { production: [{ item: 0, quantity: 99999 }] };
  const a = previewOrgAllocation(next, 0, excess.production)[0];
  assert.ok(a.shortage > 0);
  assert.equal(a.allocated, a.capacity);
  assert.throws(
    () => apply(g, { type: "orgPlan", index: 0, plan: { budget: -1 } }),
    /組織目標/,
  );
  assert.throws(
    () =>
      apply(g, {
        type: "orgPlan",
        index: 0,
        plan: { production: [{ item: 5, quantity: 5 }] },
      }),
    /生産品目/,
  );
  assert.throws(
    () => apply(g, { type: "orgPlan", index: 2, plan: goal }),
    /部署/,
  );
  const edited = apply(saved, {
    type: "group",
    index: 0,
    group: { ...saved.economy.groups[0], name: "改名" },
  });
  assert.deepEqual(edited.economy.groups[0].plan, goal);
});
test("生産・店頭販売実績を記録し、部署の二重集計なしに会社の売上と粗利・営業利益を照合", () => {
  let g = base();
  const x = g.items[5];
  const v = x.price * 5;
  playerPost(g, A.Inventory, A.Cash, v);
  Object.assign(x, { qty: 5, book: v, value: x.price, cost: x.price });
  assert.deepEqual(
    orgPeople(g, 2).sort((a, b) => a - b),
    [0, 1, 3, 4, 5],
  );
  assert.equal(orgForecast(g, 2).wages, 45);
  const h = restore(JSON.parse(JSON.stringify(g)));
  advance(g);
  advance(h);
  assert.deepEqual(g.orgWeek, h.orgWeek);
  assert.deepEqual(g.economy.groups, h.economy.groups);
  const [manufacturing, sales, division] = g.economy.groups.map(
    (a) => a.actual,
  );
  const r = g.orgWeek;
  assert.equal(manufacturing.production[0], 12);
  assert.equal(r.unallocated.production[0], 6);
  assert.ok(sales.sales > 0);
  assert.equal(sales.sold[5], 5);
  assert.equal(division.sales, sales.sales);
  assert.equal(division.cost, sales.cost);
  assert.equal(division.wages, 45);
  assert.equal(r.unallocated.wages, 9);
  const row = g.book.weeks.at(-1);
  assert.equal(r.allocated.sales + r.unallocated.sales, -row[A.Sales]);
  assert.equal(r.allocated.cost + r.unallocated.cost, row[A.Cost]);
  assert.equal(r.allocated.wages + r.unallocated.wages, row[A.Wages]);
  assert.equal(r.operating, earnings(row).operating);
  assert.equal(
    contribution(r.allocated) + contribution(r.unallocated),
    contribution(r.company),
  );
  assert.equal(
    g.book.balance.reduce((s, n) => s + n, 0),
    0,
  );
  assert.equal(
    g.book.balance[A.Inventory],
    g.items.reduce((s, x) => s + carrying(x), 0),
  );
  const moved = apply(g, {
    type: "move",
    department: true,
    index: 0,
    parent: null,
  });
  assert.deepEqual(moved.orgWeek, r);
  assert.equal(moved.economy.groups[2].actual.wages, 45); // snapshot belongs to settled week
});

test("スポット卸売と契約履行を実績へ一度だけ計上し、研究活動費を予算に含める", () => {
  for (const contract of [false, true]) {
    let g = world("営業管理", 42, "org-trade", { companies: 20 });
    for (const [id, role] of [
      [0, 2],
      [1, 0],
    ])
      g = apply(g, { type: "hire", id, job: role, salary: 9 });
    const buyer = offers(g, 0, false, 100, 4).find(
      (q) => q.accepted && q.capacity >= 4,
    );
    assert.ok(buyer);
    g = apply(g, { type: "team", role: 2, name: "営業", ids: [0] });
    g = apply(g, {
      type: "assign",
      index: 0,
      task: {
        role: 2,
        item: 0,
        buy: false,
        company: buyer.company,
        count: 4,
        label: "卸売",
      },
      ...(contract
        ? { terms: { price: Math.max(1, buyer.price), term: 13 } }
        : {}),
    });
    if (contract) g.economy.contracts.at(-1).status = "pending";
    g = apply(g, { type: "team", role: 0, name: "開発", ids: [1] });
    g = apply(g, {
      type: "assign",
      index: 1,
      task: { role: 0, item: 5, name: "試作FIRM", label: "開発", effort: 1 },
    });
    g = apply(g, {
      type: "group",
      index: 0,
      group: { name: "部", division: false, children: [0, 1], manager: null },
    });
    playerPost(g, A.Inventory, A.Cash, 40);
    Object.assign(g.items[0], { qty: 10, book: 40, value: 4, cost: 4 });
    assert.equal(orgForecast(g, 0).activity, 12);
    advance(g);
    const a = g.economy.groups[0].actual,
      row = g.book.weeks.at(-1);
    assert.ok(a.sales > 0);
    assert.equal(a.sales, -row[A.Sales]);
    assert.equal(a.cost, row[A.Cost]);
    assert.equal(a.activity, row[A.Research]);
    assert.equal(a.activity, 12);
    assert.equal(a.sold[0], 4);
    assert.equal(g.orgWeek.unallocated.sales, 0);
  }
});
