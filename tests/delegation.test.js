import assert from "node:assert/strict";
import test from "node:test";
import { world, apply, advance, restore } from "../src/engine/index.ts";
import { planDelegation } from "../src/engine/commands.ts";
import { companiesForWeek } from "../src/engine/business.ts";
import { reviewOrganization } from "../src/engine/npcOrganization.ts";
import { policyOf } from "../src/engine/delegation.ts";
import { organizationTip } from "../src/features/advice.ts";
import { A, openBook } from "../src/engine/accounting.ts";
import { directView } from "../src/engine/groupControl.ts";
import { previewOrgAllocation } from "../src/engine/orgManagement.ts";
import { offers } from "../src/engine/partners.ts";
import { recruitment } from "../src/engine/recruitment.ts";
const source = world("本社", 42, "org-c", { companies: 20 });
function setup() {
  let g = structuredClone(source);
  for (let id = 0; id < 5; id++)
    g = apply(g, { type: "hire", id, salary: 9, job: 1 });
  for (let index = 0; index < 2; index++) {
    g = apply(g, { type: "team", role: 1, name: "製造" + index, ids: [index] });
    g = apply(g, {
      type: "assign",
      index,
      task: { role: 1, item: 0, label: "生産", target: 6, stock: 60 },
      install: "small",
    });
  }
  g = apply(g, {
    type: "group",
    index: 0,
    group: { division: false, name: "工場", children: [0, 1], manager: 2 },
  });
  g = apply(g, {
    type: "group",
    index: 1,
    group: { division: true, name: "事業部", children: [0], manager: 3 },
  });
  return apply(g, {
    type: "orgPlan",
    index: 0,
    plan: { production: [{ item: 0, quantity: 4 }] },
  });
}
const set = (g, mode, index = 0, exclude = [], options = {}) =>
  apply(g, {
    type: "delegation",
    index,
    exclude,
    policy: { mode, ...options },
  });
const proposal = (g) => g.economy.groups[0].proposal;
const review = (g, approve = true, key = proposal(g)?.key) =>
  apply(g, { type: "orgReview", index: 0, key, approve });
test("旧セーブと明示手動は業務・会計・取引・乱数を維持", () => {
  const old = restore(JSON.parse(JSON.stringify(setup()))),
    manual = set(structuredClone(old), "manual");
  assert.equal(policyOf(old, 0).mode, "manual");
  advance(old);
  advance(manual);
  assert.deepEqual(old.book, manual.book);
  assert.deepEqual(old.economy.trades, manual.economy.trades);
  assert.deepEqual(old.items, manual.items);
  assert.equal(old.seed, manual.seed);
  assert.equal(manual.units[0].task.target, 6);
  assert.equal(proposal(manual), undefined);
});
test("提案は承認まで不変・却下・期限切れ・二重承認を防止", () => {
  const g = set(setup(), "proposal");
  advance(g);
  const p = proposal(g);
  assert.ok(p);
  assert.match(organizationTip(g), /提案/);
  const rejected = review(g, false);
  assert.deepEqual(g.units, rejected.units);
  const yes = review(g);
  assert.equal(yes.units[0].task.target + yes.units[1].task.target, 4);
  assert.equal(g.units[0].task.target, 6);
  assert.throws(() => review(yes, true, p.key));
  advance(g);
  assert.throws(() => review(g, true, p.key));
  assert.equal(g.economy.groups[0].decisions[0].result, "期限切れ");
});
test("事業部継承は部署長だけが実行・配下手動と対象外を優先", () => {
  const g = set(set(setup(), "auto", 1), "inherit", 0, [1]);
  advance(g);
  assert.equal(g.units[1].task.target, 6);
  assert.equal(g.units[0].task.target, 0);
  assert.equal(g.economy.groups[0].decisions.length, 1);
  assert.equal(g.economy.groups[1].decisions, undefined);
  const manual = set(set(setup(), "auto", 1), "manual");
  advance(manual);
  assert.equal(manual.units[0].task.target, 6);
});
test("管理職の異動・ユニットの転出後に旧案を実行しない", () => {
  const g = set(setup(), "proposal");
  planDelegation(g);
  for (const c of [
    { type: "person", id: 2, action: "異動", value: 0 },
    { type: "move", department: false, index: 0, parent: null },
  ]) {
    const h = apply(g, c);
    assert.throws(() => review(h, true, proposal(g).key));
    assert.deepEqual(h.units[0].task, g.units[0].task);
  }
  const h = apply(g, { type: "person", id: 2, action: "異動", value: 0 });
  advance(h);
  assert.equal(proposal(h), undefined);
});
test("予算超過では実行しない。次週の提案・承認は保存復元で再現", () => {
  const g = set(setup(), "proposal");
  advance(g);
  const h = restore(JSON.parse(JSON.stringify(g)));
  const a = review(g),
    b = review(h);
  advance(a);
  advance(b);
  assert.equal(a.seed, b.seed);
  assert.deepEqual(a.book, b.book);
  assert.deepEqual(a.economy.groups, b.economy.groups);
  const poor = apply(set(setup(), "auto"), {
    type: "orgPlan",
    index: 0,
    plan: { budget: 1, production: [{ item: 0, quantity: 1 }] },
  });
  advance(poor);
  assert.equal(poor.units[0].task.target, 6);
  assert.match(organizationTip(poor), /予算/);
});
test("既存募集の採用は目標・給与・追加支出の全権限と運転資金が必要", () => {
  let g = setup();
  g = apply(g, { type: "team", role: 4, ids: [4], name: "人事", parent: 0 });
  g.units[2].task = recruitment(g, 0, 1, 1, 15);
  g.units[2].task.campaign.offers = [5];
  g = apply(g, { type: "orgPlan", index: 0, plan: { people: 5 } });
  const allowed = { hires: 1, pay: 15, spend: 15 };
  for (const option of [{ pay: 14 }, { hires: 0 }, { spend: 0 }]) {
    const h = set(g, "auto", 0, [0, 1], { ...allowed, ...option });
    planDelegation(h);
    assert.ok(proposal(h));
    assert.ok(!h.people[5].hired);
    h.cash = h.book.balance[A.Cash] = 1;
    assert.throws(() => review(h));
  }
  const h = set(g, "auto", 0, [0, 1], allowed);
  planDelegation(h);
  assert.ok(h.people[5].hired, JSON.stringify(h.economy.groups[0]));
});
test("専用ラインの大型化は上限内でのみ自律。購入と仕訳を一度だけ確定", () => {
  const g = setup(),
    plan = { production: [{ item: 0, quantity: 999, stock: 60 }] };
  const allocation = previewOrgAllocation(g, 0, plan.production)[0];
  for (const r of allocation.rows) g.units[r.index].task.target = r.quantity;
  g.economy.groups[0].plan = plan;
  g.economy.groups[0].actual = {
    sold: {},
    production: { 0: allocation.capacity },
  };
  const check = set(g, "auto", 0, [], { spend: 100 });
  planDelegation(check);
  const price = proposal(check).investment;
  assert.ok(price > 0);
  assert.deepEqual(check.book, g.book);
  const h = set(g, "auto", 0, [], { spend: 100, equipment: price });
  planDelegation(h);
  assert.equal(h.units[0].facilityLine, "large");
  assert.equal(h.cash, g.cash - price);
  assert.equal(h.book.equipment.length, g.book.equipment.length + 1);
  assert.equal(
    h.book.balance.reduce((s, v) => s + v, 0),
    0,
  );
  assert.equal(h.economy.groups[0].decisions[0].result, "自律");
});
test("子会社の委任は直接経営下に限定し、自律経営に戻すと提案と権限を解除", () => {
  let g = structuredClone(source);
  for (let id = 0; id < 3; id++) g = apply(g, { type: "hire", id });
  g.book = openBook(1000, 0);
  const act = (action, params = {}) =>
    apply(g, { type: "groupAction", id: 20, action, ...params });
  g = act("reorganize", {
    draft: {
      kind: "establish",
      source: 20,
      name: "子会社",
      capital: 400,
      mode: "direct",
      selected: [0, 1, 2].map((i) => "20:person:" + i),
      ceo: 0,
      placement: {},
    },
  });
  g = act("focus");
  g = apply(g, { type: "team", role: 1, ids: [1], name: "工場" });
  g = apply(g, {
    type: "assign",
    index: 0,
    task: { role: 1, item: 0, target: 5, stock: 10, label: "製造" },
    install: "small",
  });
  g = apply(g, {
    type: "group",
    index: 0,
    group: { name: "製造部", manager: 2, division: false, children: [0] },
  });
  g = apply(g, {
    type: "orgPlan",
    index: 0,
    plan: { production: [{ item: 0, quantity: 1 }] },
  });
  g = set(g, "proposal");
  planDelegation(g);
  const key = proposal(directView(g)).key;
  const yes = review(g, true, key);
  assert.equal(directView(yes).units[0].task.target, 1);
  assert.equal(g.units.length, 0);
  g = act("mode", { direct: false });
  const a = g.economy.firms[20].business.groups[0];
  assert.equal(a.delegation, undefined);
  assert.equal(a.proposal, undefined);
  assert.throws(() => review(g, true, key));
});
test("事業部の異動を先に決め、同一週に部署長の指示を重ねない", () => {
  let g = setup();
  g = apply(g, { type: "move", department: false, index: 1, parent: null });
  g = apply(g, {
    type: "group",
    index: 2,
    group: { name: "第2工場", manager: 4, division: false, children: [1] },
  });
  g = apply(g, { type: "move", department: true, index: 2, parent: 1 });
  g = apply(g, { type: "person", id: 1, action: "異動", value: 0 });
  g = set(
    set(set(g, "auto", 1, [], { staffing: true }), "inherit"),
    "inherit",
    2,
  );
  const locked = set(structuredClone(g), "manual", 2);
  planDelegation(locked);
  assert.equal(locked.units[1].ids.length, 0);
  planDelegation(g);
  assert.equal(g.units[0].ids.length, 1);
  assert.equal(g.units[1].ids.length, 1);
  assert.equal(g.economy.groups[1].decisions[0].result, "自律");
  assert.ok(!g.economy.groups[0].decisions);
  assert.equal(g.units[0].task.target, 6);
});
test("事業部から継承した追加支出枠を部署間で共有し、手動承認時も資金を再検証", () => {
  let g = setup();
  g = apply(g, { type: "move", department: false, index: 1, parent: null });
  g = apply(g, {
    type: "group",
    index: 2,
    group: { name: "第2工場", manager: 4, division: false, children: [1] },
  });
  g = apply(g, { type: "move", department: true, index: 2, parent: 1 });
  for (const index of [0, 2]) {
    g = apply(g, {
      type: "orgPlan",
      index,
      plan: { production: [{ item: 0, quantity: 10 }] },
    });
    g = set(g, "inherit", index);
  }
  g = set(g, "auto", 1, [], { spend: 10 });
  planDelegation(g);
  assert.equal(g.units[0].task.target, 10);
  assert.equal(g.units[1].task.target, 6);
  const offer = g.economy.groups[2].proposal;
  assert.equal(offer.cost, 8);
  const approved = apply(g, {
    type: "orgReview",
    index: 2,
    key: offer.key,
    approve: true,
  });
  assert.equal(approved.units[1].task.target, 10);
  g.cash = g.book.balance[A.Cash] = 1;
  assert.throws(() =>
    apply(g, { type: "orgReview", index: 2, key: offer.key, approve: true }),
  );
  assert.equal(g.units[1].task.target, 6);
});
function activityDepartment(task, terms) {
  let g = structuredClone(source);
  for (let id = 0; id < 2; id++)
    g = apply(g, { type: "hire", id, job: task.role, salary: 9 });
  g = apply(g, { type: "team", role: task.role, name: "担当", ids: [0] });
  g = apply(g, { type: "assign", index: 0, task, terms });
  g = apply(g, {
    type: "group",
    index: 0,
    group: { division: false, name: "部署", manager: 1, children: [0] },
  });
  return set(g, "auto");
}
test("調達の大幅変更は要承認。契約行と在庫・帳簿は変更しない", () => {
  const company = offers(source, 0, true, 100)[0].company;
  const task = {
    role: 6,
    item: 0,
    label: "調達",
    buy: true,
    company,
    count: 100,
    safety: 3,
  };
  const g = activityDepartment(task);
  planDelegation(g);
  assert.equal(g.units[0].task.count, 100);
  const h = review(g);
  assert.equal(h.units[0].task.count, 3);
  assert.deepEqual(h.items, g.items);
  assert.deepEqual(h.book, g.book);
  const locked = activityDepartment(task, { price: 3, term: 13 });
  const before = structuredClone(locked);
  planDelegation(locked);
  assert.deepEqual(locked.units, before.units);
  assert.deepEqual(locked.economy.contracts, before.economy.contracts);
  assert.ok(!proposal(locked));
});
test("開発の予算調整で進捗を保持し、店舗の売上未達と在庫超過に売価で対応", () => {
  let g = activityDepartment({
    role: 0,
    item: 5,
    name: "初号",
    label: "開発",
    effort: 1,
  });
  g.units[0].task.progress = 30;
  g = apply(g, { type: "orgPlan", index: 0, plan: { budget: 26 } });
  planDelegation(g);
  assert.equal(g.units[0].task.investment, 8);
  assert.equal(g.units[0].task.progress, 30);
  const h = activityDepartment({
    role: 3,
    list: [5],
    name: "本店",
    label: "小売",
    rate: 115,
  });
  h.units[0].retailSales = { week: h.week - 1, store: "本店", items: {} };
  h.items[5].qty = 10;
  h.economy.groups[0].actual = { sales: 0 };
  h.economy.groups[0].plan = { revenue: 100 };
  planDelegation(h);
  assert.equal(h.units[0].task.rate, 112);
  assert.equal(h.items[5].qty, 10);
});
test("NPCは余力のある社員を登用し、事業縮小時に統合", () => {
  const g = structuredClone(source),
    c = companiesForWeek(g, 26).sort(
      (a, b) => b.employees.length - a.employees.length,
    )[0],
    s = c.state;
  s.economy.firms[c.id].business.management = {
    events: [],
    observations: Array(13).fill({}),
  };
  s.units.length = 0;
  for (const id of c.employees) g.economy.profiles[id].management = 90;
  for (let j = 0; j < 10; j++)
    s.units.push({
      role: j < 5 ? 2 : 6,
      ids: [c.employees[j]],
      inbound: j,
      name: "取引" + j,
    });
  c.output.set(1, 1);
  c.output.set(2, 2);
  s.cash = s.book.balance[A.Cash] = 1e6;
  const log = [],
    run = (tight) => reviewOrganization(c, tight, 1e5, 10, (t) => log.push(t));
  run(false);
  const chart = s.economy.groups;
  assert.equal(chart.length, 3);
  assert.equal(new Set(chart.map((a) => a.manager)).size, 3);
  assert.ok(
    chart.every((a) => !s.units.some((u) => u.ids.includes(a.manager))),
  );
  run(false);
  assert.equal(log.length, 3);
  run(true);
  assert.equal(chart.length, 0);
});
