import assert from "node:assert/strict";
import test from "node:test";
import { world, restore, advance } from "../src/engine/index.ts";
import { companiesForWeek } from "../src/engine/business.ts";
import {
  availableCash,
  activity,
  blocked,
  quarterly,
  staffPlan,
  redeploy,
  recruiting,
} from "../src/engine/workforce.ts";
import { facility, packageFor, retail } from "../src/engine/facilities.ts";
import { A } from "../src/engine/accounting.ts";
import { recruitment, recruitingRound } from "../src/engine/recruitment.ts";

const original = world("計画", 42, "test", { companies: 20 });
function setup(kind, changes = {}) {
  const g = structuredClone(original);
  g.week = 26;
  const c = companiesForWeek(g, 26)[0],
    s = c.state,
    f = g.economy.firms[0],
    b = f.business;
  const id = f.products[0],
    sku = kind === "factory" ? c.output.get(id) : id;
  const m = (b.management = { specialty: "製造", events: [] });
  s.cash = s.book.balance[A.Cash] = 1000000;
  s.units.length = 0;
  c.output.clear();
  g.companies[0].buys = kind === "factory" ? [] : [id];
  let n = 0;
  function add(role, task) {
    const i = c.employees[n++];
    g.people[i].salary = 6;
    g.people[i].skills[role] = 60;
    s.units.push({
      name: "担当" + role,
      role,
      ids: [i],
      task: { ...task, role, label: "担当" },
    });
  }
  if (kind === "factory") {
    add(1, { item: sku });
    c.output.set(id, sku);
  } else add(6, { item: id, buy: true, company: 1, count: 10 });
  if (kind === "shop") add(3, { list: [id], rate: 120, name: "本店" });
  else {
    add(2, { item: sku, buy: false, company: 2, count: 10 });
    c.output.set(id, sku);
  }
  const key = kind === "shop" ? retail : facility(s.items[sku]);
  const lot = packageFor(key);
  s.book.equipment = [[lot.cost, lot.life, { ...lot, used: 5 }]];
  g.economy.markets[id].demand = 99999;
  const row = {
    ...activity(c, id),
    sold: 8,
    revenue: 400,
    gross: 240,
    planned: 8,
    made: 8,
    capacity: 8,
    stock: 0,
    ...changes,
  };
  m.observations = Array.from({ length: 13 }, (_, i) => ({
    week: 13 + i,
    lines: { [id]: { ...row } },
  }));
  const review = () =>
    quarterly(c, 10, (text) => m.events.push({ text, week: g.week }));
  return { g, c, s, m, id, sku, review };
}
test("追加粗利12万円、固定費10万円なら設備と運転資金を含め244万円を確保して着手", () => {
  for (const room of [243, 244]) {
    const { s, c, m, sku, id, review } = setup("factory", {
      gross: 24,
      revenue: 64,
    });
    s.economy.wage = 8;
    s.items[sku].group = "家電";
    const pkg = packageFor(facility(s.items[sku]));
    s.book.equipment = [[pkg.cost, pkg.life, { ...pkg, used: 8 }]];
    s.cash += room - availableCash(c, 10);
    review();
    assert.equal(s.book.equipment.length, room === 244 ? 2 : 1);
    assert.equal(m.targets[id].volume, room === 244 ? 12 : 8);
  }
});
test("専業メーカーは人員制約なら生産増員、設備制約なら増設、材料不足なら保留", () => {
  const a = setup("factory");
  a.review();
  assert.ok(a.s.units.some((u) => u.vacancy?.role === 1));
  assert.ok(!a.s.units.some((u) => u.role === 3));
  assert.ok(a.m.targets[a.id].volume <= 14);
  const b = setup("factory", { capacity: 16, made: 10, planned: 10, sold: 10 });
  b.s.book.equipment[0][2].used = 10;
  b.review();
  assert.equal(b.s.book.equipment.length, 2);
  assert.equal(b.s.units.length, 2);
  const d = setup("factory", { material: 1, planned: 14 });
  d.review();
  assert.equal(d.s.units.length, 2);
  assert.equal(d.s.book.equipment.length, 1);
});
test("卸売は数量枠だけを拡大し、自社の管理不足が続くと営業・調達を増員する", () => {
  const a = setup("trade");
  a.review();
  assert.equal(a.s.units.length, 2);
  assert.equal(a.s.units[0].task.count, 12);
  for (const role of [2, 6]) {
    const b = setup("trade", {
      salesPoints: 6,
      buyPoints: 6,
      suppliers: 3,
      clients: 3,
      need: 14,
      bought: 8,
      stock: 1,
    });
    blocked(b.c, b.id, role, true);
    for (const r of b.m.observations)
      Object.assign(
        r.lines[b.id],
        role === 2 ? { peerSales: 1 } : { peerBuy: 1 },
      );
    b.review();
    assert.equal(b.s.units.length, 2);
    for (const r of b.m.observations)
      Object.assign(
        r.lines[b.id],
        role === 2 ? { salesBlocked: 1 } : { buyBlocked: 1 },
      );
    b.review();
    assert.equal(b.s.units.at(-1).role, role);
    assert.equal(b.s.units.length, 3);
  }
});
test("小売の増店は継続的な販売、仕入余力、資金を要求する", () => {
  const a = setup("shop", { retail: 8, slots: 8, bought: 8 });
  a.review();
  assert.equal(a.s.units.at(-1).vacancy.role, 3);
  const b = setup("shop", { retail: 8, slots: 8, bought: 8 });
  b.s.cash = 0;
  b.review();
  assert.equal(b.s.units.length, 2);
  const d = setup("shop", {
    retail: 0,
    slots: 8,
    bought: 0,
    sold: 0,
    gross: 0,
  });
  d.review();
  assert.equal(d.s.units.length, 2);
  d.review();
  assert.ok(d.s.units.every((u) => !u.task));
});
test("再配置でCEOと管理職を除外し、長期余剰だけを離職させる", () => {
  const { s, c, g, m } = setup("factory");
  const [ceo, manager, free, other] = c.employees.slice(2, 6);
  c.employees = c.employees.slice(0, 6);
  g.economy.profiles[ceo].executive = 0;
  s.economy.groups = [{ manager }];
  s.units.push({ name: "補充", role: 6, inbound: 1, ids: [] });
  redeploy(c);
  const assigned = s.units.at(-1).ids[0];
  assert.ok([free, other].includes(assigned));
  staffPlan(c, false);
  s.week += 26;
  staffPlan(c, false);
  assert.equal(c.employees.length, 5);
  assert.equal(
    g.economy.profiles[other === assigned ? free : other].employer,
    null,
  );
  assert.equal(m.staffing[6].gap, 0);
  assert.ok(c.employees.includes(ceo) && c.employees.includes(manager));
});
test("中途募集が不成立なら欠員を残して募集を終了し、重複募集を防ぐ", () => {
  const { g, s, c, m } = setup("factory");
  staffPlan(c, false);
  const task = recruitment(g, 0, 6, 1, 5);
  task.campaign.weeks = 13;
  s.units.push(
    { name: "採用戦略室", role: 4, ids: [c.employees[2]], task },
    { name: "調達", role: 6, inbound: 1, ids: [] },
  );
  g.week = 28;
  for (const [i, p] of g.economy.profiles.entries())
    if (p.employer == null) g.people[i].salary = 80;
  assert.ok(recruiting(s.units, 6));
  recruitingRound(g);
  assert.equal(m.failures, 1);
  assert.equal(s.units.at(-1).ids.length, 0);
  assert.ok(!recruiting(s.units, 6));
});
test("旧セーブに架空の稼働履歴を作らず、直近13週を復元し再現する", () => {
  const g = structuredClone(original);
  for (const f of g.economy.firms) delete f.business.management;
  const h = restore(JSON.parse(JSON.stringify(g)));
  assert.equal(h.seed, g.seed);
  for (let i = 0; i < 15; i++) advance(h);
  const k = restore(JSON.parse(JSON.stringify(h)));
  advance(h);
  advance(k);
  assert.equal(h.seed, k.seed);
  assert.equal(h.economy.firms[0].business.management.observations.length, 13);
  assert.deepEqual(
    k.economy.firms.map((f) => f.business.management),
    h.economy.firms.map((f) => f.business.management),
  );
});

test("垂直統合は長引く原料不足と内製の採算を確認し、供給が足りる場合は見送る", () => {
  for (const bought of [1, 8]) {
    const { s, c, m, review } = setup("factory", { material: 1 });
    s.companies[0].buys = [1];
    s.items[1] = { ...s.items[1], cost: 20 };
    s.units.push({
      role: 6,
      name: "鋼材",
      ids: [c.employees[2]],
      task: {
        role: 6,
        item: 1,
        count: 8,
        company: 1,
        buy: true,
        label: "仕入",
      },
    });
    for (const row of m.observations)
      row.lines[1] = { ...activity(c, 1), need: 8, bought };
    review();
    assert.equal(
      s.units.some((u) => u.vacancy?.role === 1 && u.vacancy.item === 1),
      bought === 1,
    );
  }
});

test("翌年度の新卒募集は退職予定の職種別に配分し年内に入社させない", () => {
  const { g, s, c, m } = setup("factory");
  for (const u of s.units) g.economy.profiles[u.ids[0]].age = 64;
  staffPlan(c, false);
  const before = g.people.length;
  g.week = 27;
  recruitingRound(g);
  const hr = s.units.find((u) => u.name === "採用戦略室");
  assert.equal(hr.task.campaign.goal, 2);
  assert.deepEqual(hr.task.campaign.shares, [0, 50, 50, 0, 0, 0, 0]);
  assert.equal(hr.task.campaign.mode, 1);
  assert.equal(hr.task.campaign.hires.length, 0);
  assert.equal(m.staffing[4].people, 1);
  assert.ok(g.people.length <= before + 1);
});

test("1週の欠品・赤字では増減せず、販売好調でも自社の運転資金がなければ投資しない", () => {
  const { c, s, m, id, review } = setup("factory", { stock: 20 });
  m.observations.at(-1).lines[id].stock = 0;
  m.observations.at(-1).lines[id].gross = -100;
  review();
  assert.equal(m.targets[id].action, "維持");
  for (const r of m.observations) r.lines[id].stock = 0;
  s.book.balance[A.Payable] = -s.cash;
  review();
  assert.equal(c.state.units.length, 2);
});

test("卸売在庫が多いメーカーは直営の採算が合う場合だけ店を増やす", () => {
  for (const cost of [5, 1000]) {
    const { s, m, sku, id, review } = setup("factory", {
      sold: 1,
      stock: 7,
      made: 2,
      planned: 2,
      gross: 15,
    });
    s.items[sku].cost = cost;
    s.items[sku].price = s.economy.markets[id].average = 40;
    review();
    assert.equal(
      s.units.some((u) => u.vacancy?.role === 3),
      cost === 5,
    );
    assert.equal(m.targets[id].action === "拡大", cost === 5);
  }
});

import { hiringGoal } from "../src/engine/recruitment.ts";
import { invalidateIndex } from "../src/engine/indexes.ts";
import { openingsByLoss } from "../src/engine/workforce.ts";
test("中途目標は欠員・採用能力・給与余力で制限し、契約履行の欠員を優先", () => {
  assert.equal(hiringGoal(5, 60, 500, 10, 10), 3);
  assert.equal(hiringGoal(5, 60, 200, 10, 10), 2);
  assert.equal(hiringGoal(5, 60, 99, 10, 10), 0);
  const { g, c, s, id } = setup("factory");
  const pending = [
    { role: 4, vacancy: { role: 4 }, ids: [] },
    { role: 2, inbound: id, ids: [] },
  ];
  g.economy.contracts.push({
    status: "active",
    seller: c.id,
    buyer: 1,
    item: id,
    sku: id,
    count: 100,
    price: 20,
  });
  const copy = structuredClone(g);
  assert.equal(openingsByLoss(copy, c.id, pending)[0].role, 2);
  invalidateIndex(s);
  s.units.push(...pending);
  redeploy(c, [c.employees[2]]);
  assert.equal(pending[1].ids.length, 1);
});

import { updateStaffing } from "../src/engine/workforce.ts";
test("新卒募集を維持し別担当で複数欠員を中途募集。資金不足なら着手しない", () => {
  const { g, s, c } = setup("factory");
  const staff = c.employees.filter(
    (i) => g.economy.profiles[i].executive == null,
  );
  const graduate = recruitment(g, 1, 1, 1, 8);
  const recruiter = staff.pop();
  for (const i of staff) g.people[i].skills[4] = 80;
  s.units.splice(
    0,
    s.units.length,
    { name: "採用戦略室", role: 4, ids: [recruiter], task: graduate },
    { role: 1, ids: staff, task: { role: 1, item: 0 } },
    ...Array.from({ length: 3 }, () => ({ role: 6, inbound: 1, ids: [] })),
  );
  g.week = 29;
  updateStaffing(c, false);
  const low = structuredClone(g);
  low.economy.firms[0].book.balance[A.Cash] = 0;
  recruitingRound(low);
  assert.equal(
    low.economy.firms[0].business.units.filter((u) => u.role === 4).length,
    1,
  );
  recruitingRound(g);
  const hr = s.units.filter((u) => u.role === 4);
  assert.equal(hr.length, 2);
  assert.equal(hr[0].task.campaign.mode, 1);
  assert.equal(hr[1].task.campaign.mode, 0);
  assert.equal(hr[1].task.campaign.goal, 3);
  assert.notEqual(hr[0].ids[0], hr[1].ids[0]);
  recruitingRound(g);
  assert.equal(s.units.filter((u) => u.role === 4).length, 2);
});

test("大規模な生産ラインは採算と実能力に応じた複数の増員計画を立てる", () => {
  const a = setup("factory", {
    sold: 80,
    revenue: 4000,
    gross: 2400,
    planned: 80,
    made: 80,
    capacity: 80,
  });
  for (let i = 2; i < 9; i++)
    a.s.units.push({
      role: 1,
      name: "ライン" + i,
      ids: [a.c.employees[i]],
      task: { role: 1, item: a.sku, label: "生産" },
    });
  const key = facility(a.s.items[a.sku]),
    lot = packageFor(key);
  a.s.book.equipment = Array.from({ length: 8 }, () => [
    lot.cost,
    lot.life,
    { ...lot, used: lot.capacity },
  ]);
  const priorCash = a.s.cash;
  a.review();
  const vacancies = a.s.units.filter((u) => u.vacancy?.role === 1);
  assert.equal(vacancies.length, 2);
  assert.ok(vacancies.every((u) => u.ids.length === 0));
  assert.ok(a.m.targets[a.id].volume > 86 && a.m.targets[a.id].volume <= 96);
  const added = a.s.book.equipment.length - 8;
  assert.ok(added >= 1 && added <= 2);
  assert.equal(a.s.cash, priorCash - added * lot.cost);
  assert.equal(
    a.s.units.find((u) => u.role === 2).task.count,
    a.m.targets[a.id].volume,
  );
});

test("発売初期の赤字から既存縮小へ移るまでの猶予は13週、短期損失だけで縮小しない", () => {
  for (const [launched, expected] of [
    [14, 0],
    [13, 1],
  ]) {
    const { s, m, sku, id, review } = setup("factory", {
      gross: 0,
      revenue: 0,
      sold: 0,
      stock: 0,
    });
    s.items[sku].launched = launched;
    review();
    assert.equal(m.targets[id]?.losses, expected);
  }
});
