import { install, keyFor } from "../src/engine/facilities.ts";
import { A, playerPost } from "../src/engine/accounting.ts";
import { apply, restore, nextWeek } from "../src/engine/index.ts";
import {
  world,
  assign,
  advance,
  materials,
  capacity,
} from "../src/engine/index.ts";
import test from "node:test";
import assert from "node:assert/strict";
function setup() {
  const g = world("テスト", 42, undefined, { companies: 20 });
  function add(role, t) {
    let id = g.units.length;
    Object.assign(g.economy.profiles[id], { employer: null, experience: 0 });
    Object.assign(g.people[id], {
      skills: Array(7).fill(84),
      hired: true,
      salary: 3,
    });
    let u = { ids: [id], role, name: "unit" + id };
    assign(g, u, { role, ...t });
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
    return u;
  }
  return { g, add };
}
test("素材生産 → 売却、二重割当を拒否", () => {
  let { g, add } = setup();
  g.economy.markets[0].average = 4;
  g.economy.markets[0].supply = g.economy.markets[0].demand;
  g.companies[0].rate = 100;
  let u = add(1, { item: 0 });
  assert.throws(() => assign(g, u, { item: 1 }));
  add(2, { item: 0, company: offers(g, 0, false)[0].company, count: 8 });
  advance(g);
  assert.equal(g.items[0].qty, 2);
  assert.ok(g.cash > 1000 - 78);
  assert.equal(
    g.book.balance[A.Plant] + g.book.weeks.at(-1)[A.Depreciation],
    78,
  );
});
test("製品開発 → 仕入 → 生産 → 卸売 → 自社店舗、改良", () => {
  let { g, add } = setup();
  let dev = add(0, { item: 5, name: "phone" });
  for (let i = 0; i < 3; i++) advance(g);
  assert.equal(g.history[2].sales, 0);
  let item = g.items.length - 1,
    p = g.items[item];
  assert.equal(p.name, "phone");
  // 生産と卸売の収支を基準相場で比較する。
  g.companies[0].rate = 100;
  g.companies[1].rate = 100;
  g.economy.markets.forEach((m) => {
    m.average = g.items[m.id].price;
    m.supply = m.demand;
  });
  add(6, {
    item: 0,
    company: offers(g, 0, true)[0].company,
    count: 10,
    buy: true,
  });
  add(1, { item: 4 });
  add(1, { item });
  add(2, { item, company: offers(g, item, false)[0].company, count: 5 });
  advance(g);
  assert.equal(p.qty, 5);
  assert.ok(g.history.at(-1).net > 0);
  add(3, { list: [item], rate: 120 });
  dev.task = null;
  assign(g, dev, { role: 0, item });
  for (let i = 0; i < 3; i++) advance(g);
  assert.equal(p.version, 2);
  assert.ok(p.qty < 5);
});
test("小売店で複数の商品を販売、調査・広告・IR", () => {
  let { g, add } = setup();
  for (let item of [5, 6])
    add(6, {
      item,
      company: offers(g, item, true)[0].company,
      buy: true,
      count: 4,
    });
  add(3, { list: [5, 6], rate: 130 });
  add(4, {});
  add(5, { mode: 0, item: 5 });
  add(5, { mode: 1 });
  add(5, { mode: 2, message: "増産" });
  advance(g);
  assert.equal(g.items[5].qty + g.items[6].qty, 0);
  assert.ok(g.history[0].sales > 150);
  assert.ok(g.people.some((p) => p.known));
  assert.ok(g.items[5].ad && g.publicity.fame > 0);
  assert.equal(g.brand, 0);
  assert.equal(g.stock, 100);
  assert.ok(g.history[0].log.some((x) => x.includes("発信対象なし")));
});
test("保存を復元して資金不足時の取引を確認", () => {
  let { g, add } = setup();
  add(6, {
    item: 5,
    company: offers(g, 5, true)[0].company,
    buy: true,
    count: 4,
  });
  g.cash = 3;
  let loaded = JSON.parse(JSON.stringify(g));
  advance(loaded);
  assert.equal(loaded.cash, 0);
  assert.equal(loaded.items[5].qty, undefined);
});
test("全50カテゴリの材料は自社製品と共通で旧入力に依存しない", () => {
  const g = world("", undefined, undefined, { companies: 20 });
  const cats = g.items.filter((p) => !p.mat);
  assert.equal(cats.length, 50);
  for (const p of cats) {
    const list = materials(p);
    assert.ok(list.length);
    for (const { id, count, name } of list) {
      assert.equal(g.items[id].name, name);
      assert.ok(
        (g.items[id].mat || name === "TV") &&
          Number.isInteger(count) &&
          count > 0,
      );
    }
    assert.deepEqual(
      materials({
        name: "旧製品",
        category: p.name,
        inputs: p.inputs,
        input: 3,
      }),
      list,
    );
  }
});
test("複数材料が揃うまで消費せず、最少の材料に合わせて生産", () => {
  const { g, add } = setup();
  let p = {
    price: 21,
    q: 60,
    name: "PC",
    category: "ノートPC",
    own: true,
    input: 3,
  };
  let item = g.items.push(p) - 1;
  add(1, { item });
  playerPost(g, A.Inventory, A.Cash, 5 * g.items[0].price);
  g.items[0].qty = 5;
  advance(g);
  assert.equal(g.items[0].qty, 5);
  playerPost(g, A.Inventory, A.Cash, 4 * g.items[4].price);
  g.items[4].qty = 4;
  assert.equal(capacity(g, p), 2);
  advance(g);
  assert.equal(p.qty, 2);
  assert.equal(g.items[0].qty, 1);
  assert.equal(g.items[4].qty, 2);
});
test("旧セーブを復元し、52週間を同じ状態から再現できる", () => {
  const { g, add } = setup();
  add(1, { item: 0 });
  add(2, {
    item: 0,
    company: offers(g, 0, false)[0].company,
    buy: false,
    count: 4,
  });
  delete g.seed;
  g.units.forEach((u) => delete u.task.role);
  const start = restore(g);
  const original = structuredClone(start);
  let a = start,
    b = restore(JSON.parse(JSON.stringify(start)));
  for (let i = 0; i < 52; i++) {
    a = nextWeek(a);
    advance(b);
    assert.deepEqual(a, b);
  }
  assert.deepEqual(start, original);
  assert.equal(a.history.length, 52);
});
test("編成・割当・改名・借入は前の状態に影響しない", () => {
  let g = world("", undefined, undefined, { companies: 20 });
  g = apply(g, { type: "hire", id: 0 });
  const team = { type: "team", role: 1, ids: [0], name: "工場" };
  const staffed = apply(g, team);
  assert.throws(() => apply(staffed, { ...team, name: "別部署" }));
  const working = apply(staffed, {
    type: "assign",
    index: 0,
    task: { role: 1, item: 0, label: "生産" },
  });
  assert.equal(staffed.units[0].task, undefined);
  const renamed = apply(working, { ...team, index: 0, name: "東工場" });
  assert.equal(renamed.people[0].unit, "東工場");
  assert.equal(working.people[0].unit, "工場");
  assert.equal(renamed.units[0].task.item, 0);
  assert.throws(() => apply(g, { type: "bank", amount: 5001 }));
  assert.equal(apply(g, { type: "bank", amount: 100 }).cash, 1100);
});
import { offers } from "../src/engine/partners.ts";
test("全品目の取引候補と自社製品の販路", () => {
  // seed 32 has a cheaper zero-capacity supplier (掃除機). Reproduce the
  // readiness-first ordering instead of depending on the random initial world.
  for (const seed of [42, 32]) {
    const g = world("", seed, "trade-candidates", { companies: 20 });
    for (const [i, p] of [...g.items].entries()) {
      const suppliers = offers(g, i, true);
      const buyers = offers(g, i, false);
      assert.ok(suppliers.length >= 2 && buyers.length >= 2);
      // 稼働可能な供給先が価格より優先され、同じ稼働可否の中で安い順。
      const ready = (o) => Number(o.capacity > 0 && o.staffing.candidates > 0);
      for (let k = 1; k < suppliers.length; k++) {
        const a = suppliers[k - 1],
          b = suppliers[k];
        assert.ok(ready(a) >= ready(b));
        if (ready(a) === ready(b)) assert.ok(a.price <= b.price);
      }
      for (let k = 1; k < buyers.length; k++)
        assert.ok(buyers[k - 1].price >= buyers[k].price);
      if (p.mat) continue;
      const own =
        g.items.push({
          ...p,
          name: "自社" + p.name,
          category: p.name,
          own: true,
        }) - 1;
      assert.deepEqual(offers(g, own, true), []);
      assert.deepEqual(offers(g, own, false), buyers);
    }
    assert.throws(
      () =>
        assign(
          g,
          { role: 6, ids: [0] },
          {
            role: 6,
            item: 4,
            company: g.companies.findIndex((c) => !c.makes.includes(4)),
            buy: true,
          },
        ),
      /取り扱っていません/,
    );
  }
});
test("割当編集は取引先を保持し、同じ開発対象の進捗を維持する", () => {
  const { g, add } = setup();
  const u = add(6, {
    item: 0,
    buy: true,
    company: offers(g, 0, true)[0].company,
    count: 7,
    credit: true,
  });
  const dev = add(0, { item: 5, name: "試作", progress: 42 });
  const updated = apply(g, {
    type: "editTask",
    index: 0,
    task: { ...u.task, count: 3 },
  });
  assert.deepEqual(updated.units[0].task, { ...u.task, count: 3 });
  assert.equal(u.task.count, 7);
  assert.throws(() =>
    apply(g, { type: "editTask", index: 0, task: { ...u.task, count: 0 } }),
  );
  const edit = (item) =>
    apply(g, {
      type: "editTask",
      index: 1,
      task: { ...dev.task, item, name: "改名" },
    }).units[1].task;
  assert.equal(edit(5).progress, 42);
  assert.equal(edit(6).progress, undefined);
});
test("識別属性の旧セーブ補完と品目別実績は週次決算に一致する", () => {
  const { g, add } = setup();
  add(1, { item: 0 });
  add(2, {
    item: 0,
    company: offers(g, 0, false)[0].company,
    buy: false,
    count: 4,
  });
  const old = structuredClone(g);
  for (const p of old.people) delete p.gender;
  const restored = restore(old);
  assert.deepEqual(restored.people, g.people);
  advance(restored);
  assert.equal(restored.items[0].weekly.sold, 4);
  assert.equal(
    restored.items.reduce((n, p) => n + p.weekly.revenue, 0),
    restored.history[0].sales,
  );
  assert.equal(restored.history[0].staff, 2);
  assert.equal(restored.history[0].units, 2);
  assert.deepEqual(restored.people[0].previousSkills, g.people[0].skills);
});
import { design, throughput } from "../src/engine/design.ts";
test("開発方針で生産効率と性能を配分し、開発力と投入量で両者の積が上がる", () => {
  const { g, add } = setup();
  const p = g.items[5];
  const value = (x) => x.q * x.efficiency;
  const low = design(p, 84, -5),
    mid = design(p, 84),
    high = design(p, 84, 5);
  assert.ok(
    throughput(low, 84, 0) > throughput(mid, 84, 0) &&
      throughput(mid, 84, 0) > throughput(high, 84, 0),
  );
  assert.ok(low.q < mid.q && mid.q < high.q && low.price < high.price);
  for (let i = -5; i <= 5; i++)
    assert.ok(Math.abs(value(design(p, 84, i)) - value(mid)) < 1e-8);
  assert.ok(
    value(design(p, 90)) > value(mid) &&
      value(design(p, 84, 0, 2)) > value(mid) &&
      value(mid) > value(design(p, 84, 0, 0)),
  );
  const u = add(0, { item: 5, name: "X", focus: 5, effort: 2 });
  advance(g);
  const edit = (focus) =>
    apply(g, { type: "editTask", index: 0, task: { ...u.task, focus } });
  assert.equal(edit(5).units[0].task.progress, u.task.progress);
  assert.equal(edit(-5).units[0].task.progress, u.task.progress);
  assert.throws(() => edit(6));
  const saved = restore(JSON.parse(JSON.stringify(g)));
  for (let i = 0; i < 6 && !saved.units[0].task.done; i++) advance(saved);
  const x = saved.items.at(-1);
  assert.equal(x.name, "X");
  assert.ok(x.q > mid.q && x.efficiency < 1);
});
test("開発能力は実際に進めた割合で加重し、完成直前の増員で過去分が変わらない", () => {
  const { g, add } = setup();
  const t = add(0, { item: 5, name: "累積" }).task;
  execute(g, t, 40);
  const progress = t.progress;
  while (!t.done) execute(g, t, 100);
  const ability = (progress * 40 + (100 - progress) * 100) / 100;
  assert.equal(g.items.at(-1).q, design(g.items[5], ability).q);
});
import { execute } from "../src/engine/index.ts";
