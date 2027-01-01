import { recordSectorIndex } from "../src/engine/sectorIndex.ts";
import { indexPosition } from "../src/engine/stockIndex.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {
  world,
  apply,
  advance,
  restore,
  execute,
} from "../src/engine/index.ts";
import {
  A,
  post,
  openBook,
  closeBook,
  statements,
} from "../src/engine/accounting.ts";
import { access, directView } from "../src/engine/groupControl.ts";
import { closeGroup } from "../src/engine/consolidation.ts";
import { recordSegmentActivity } from "../src/engine/companySegments.ts";
import { companiesForWeek, transfer } from "../src/engine/business.ts";
import { facility } from "../src/engine/facilities.ts";
import { votingRatio } from "../src/engine/ownership.ts";
const act = (g, action, data = {}) =>
  apply(g, { type: "groupAction", action, id: 20, ...data });
const split = (g, options = {}, allocation) =>
  act(g, "reorganize", {
    draft: {
      kind: "establish",
      source: g.companies.length,
      name: "新会社",
      capital: 400,
      mode: "direct",
      selected: [0, 1, 2].map((i) => g.companies.length + ":person:" + i),
      ceo: 0,
      placement: {},
      ...options,
    },
    allocation,
  });
function root() {
  let g = world("親", 42, "group-execution", { companies: 20 });
  for (let i = 0; i < 6; i++) g = apply(g, { type: "hire", id: i });
  g.book = openBook(1000, 0);
  return g;
}
function check(g) {
  for (const b of [g.book, ...g.economy.firms.map((f) => f.book)]) {
    assert.equal(
      b.balance.reduce((n, v) => n + v, 0),
      0,
    );
    assert.ok(b.balance[A.Cash] >= 0);
  }
  for (const x of g.economy.exchange) {
    assert.equal(
      x.issued,
      x.treasury +
        x.founder +
        x.funds.reduce((n, v) => n + v, 0) +
        Object.values(x.holders).reduce((n, h) => n + h.qty, 0),
    );
  }
  for (const [i, f] of g.economy.firms.entries()) {
    for (const u of f.business.units)
      for (const id of u.ids) {
        assert.equal(g.economy.profiles[id].employer, i);
        assert.equal(g.economy.profiles[id].executive, undefined);
        assert.ok(!g.people[id].hired);
      }
  }
}
test("新設・代表交代・直接経営・一括週送り・再開・出向満了", () => {
  let g = split(root());
  check(g);
  assert.equal(g.cash, 600);
  assert.equal(g.book.balance[A.Securities], 400);
  assert.equal(votingRatio(g.economy.exchange[20], 21), 1);
  assert.equal(g.economy.profiles[0].executive, 20);
  assert.throws(() => act(g, "transfer", { reverse: true, person: 0 }));
  g = act(g, "ceo", { person: 2 });
  assert.equal(g.economy.profiles[0].executive, undefined);
  g = act(g, "focus");
  g = apply(g, { type: "team", role: 0, ids: [1], name: "設計" });
  g = apply(g, {
    type: "assign",
    index: 0,
    task: { role: 0, item: 5, label: "設計", name: "新型" },
  });
  assert.equal(g.units.length, 0);
  assert.equal(directView(g).units.length, 1);
  g = act(g, "research", { person: 3, term: 1, unit: 0 });
  assert.throws(() => act(g, "ceo", { person: 3 }));
  const loaded = restore(JSON.parse(JSON.stringify(g)));
  for (const state of [g, loaded]) {
    advance(state);
    advance(state);
    check(state);
  }
  assert.deepEqual(g.group, loaded.group);
  assert.deepEqual(g.economy.firms[20].book, loaded.economy.firms[20].book);
  assert.equal(g.people[3].hired, true);
  assert.equal(g.economy.firms[20].book.weeks.length, 2);
  assert.ok(g.economy.firms[20].book.weeks[0][A.Research] > 0);
  assert.ok(
    g.economy.firms[20].business.units[0].task.contributors.includes(3),
  );
});
test("間接支配の売却で操作を停止し50%境界と少数株主を保護", () => {
  let g = split(root());
  g = split(g, {
    source: 20,
    name: "孫",
    capital: 100,
    ceo: 1,
    selected: ["20:person:1"],
  });
  assert.ok(access(g, 21).mayDirect);
  assert.equal(g.economy.exchange[20].holders[22].qty, 100);
  g = act(g, "focus", { id: 21 });
  g = act(g, "sell", { amount: 40 });
  check(g);
  assert.equal(g.group.focus, undefined);
  assert.ok(access(g, 21).maySupervise);
  assert.throws(() => act(g, "mode", { direct: true, id: 21 }));
  assert.throws(() => act(g, "loan", { amount: 10 }));
  g = act(g, "policy", { policy: "成長投資", reserve: 400 });
  advance(g);
  assert.ok(g.group.rows.at(-1).minority > 0);
  g = act(g, "sell", { amount: 10 });
  assert.equal(access(g, 20).maySupervise, false);
  assert.throws(() => act(g, "policy", { policy: "成長投資", reserve: 100 }));
  assert.deepEqual(g.group.basis, {});
});
test("連結は貸付・返済・増資・内部配当を消去し現金と帳簿を保存", () => {
  let g = split(root());
  advance(g);
  const start = g.group.rows.at(-1);
  g = act(g, "loan", { amount: 100 });
  g = act(g, "repay", { amount: 40 });
  g = act(g, "fund", { amount: 100 });
  assert.throws(() => act(g, "repay", { amount: 61 }));
  const b = g.economy.firms[20].book;
  post(b, A.Cash, A.Sales, 300);
  advance(g);
  const r = g.group.rows.at(-1);
  assert.equal(r.loans, 60);
  assert.equal(r.financingCF, 0);
  assert.equal(r.investingCF, 0);
  assert.equal(r.cash, start.cash + r.operatingCF);
  assert.equal(r.assets, r.liabilities + r.equity + r.minority);
  g = act(g, "dividend", { amount: g.economy.exchange[20].issued });
  advance(g);
  check(g);
  const last = g.group.rows.at(-1);
  assert.equal(last.income, 125);
  assert.equal(last.financingCF, 0);
  assert.equal(last.investingCF, 0);
  assert.equal(last.cash - r.cash, last.operatingCF);
});
test("内部掛販売の売上・債権・未実現利益を消去し13週を超えて記録する", () => {
  const g = split(root()),
    all = companiesForWeek(g, 1),
    seller = all[21],
    buyer = all[20];
  Object.assign(g.items[5], { qty: 10, book: 50, cost: 5 });
  post(g.book, A.Inventory, A.Cash, 50);
  assert.ok(transfer(seller, buyer, 5, 5, 10, true));
  assert.equal(transfer(seller, buyer, 5, 6, 10, true), false);
  g.economy.firms[20].business.inventory[5] = buyer.state.items[5];
  closeBook(g.book, 1);
  closeBook(buyer.state.book, 1);
  closeGroup(g, 1);
  const r = g.group.rows[0];
  assert.equal(r.sales, 0);
  assert.equal(r.internalSales, 50);
  assert.equal(r.deferred, 25);
  assert.equal(r.credit, 50);
  assert.equal(r.net, -5);
  assert.equal(r.assets, 995);
  g.week = 2;
  g.cash = g.book.balance[A.Cash];
  for (let i = 0; i < 14; i++) advance(g);
  assert.equal(g.group.rows[0].internalSales, 50);
  assert.equal(g.group.rows.at(-1).credit, 0);
});
test("資産・組織の個別移管と吸収を原子的に反映し原産参照を保持", () => {
  let g = root();
  const dev = { role: 0, item: 5, name: "試作", focus: 0 };
  while (!dev.done) execute(g, dev, 80, []);
  const sku = g.items.length - 1;
  const item = g.items[sku];
  item.qty = 3;
  item.book = 60;
  const revision = {
    version: item.version,
    performance: item.q,
    quality: 77,
    referencePrice: item.price,
    efficiency: item.efficiency,
  };
  item.quality = 77;
  item.batches = [{ qty: 3, revision, manufacturer: "home" }];
  recordSegmentActivity(g, sku, "produced", 3);
  post(g.book, A.Inventory, A.Cash, 60);
  const key = facility(item);
  g.book.equipment.push([
    80,
    104,
    { key, capacity: 10, fee: 1, cost: 80, life: 104, used: 0 },
  ]);
  post(g.book, A.Plant, A.Cash, 80);
  g.cash = g.book.balance[A.Cash];
  g.units = [
    {
      name: "工場",
      ids: [1, 2],
      role: 1,
      task: { role: 1, item: sku, label: "製造" },
    },
  ];
  g.economy.groups = [
    { division: false, name: "製造部", manager: null, children: [0] },
  ];
  g.items[5].origins = [
    {
      company: 20,
      sku,
      qty: 1,
      revision: { ...revision },
      manufacturer: "home",
    },
  ];
  const opt = {
    selected: ["20:department:0", "20:unit:0", "20:person:1", "20:person:0"],
    capital: 100,
  };
  const before = structuredClone(g);
  assert.throws(() => split(g, opt, { equipment: [0, 0], products: [sku] }));
  assert.deepEqual(g, before);
  g = split(g, opt, { equipment: [0], products: [sku] });
  check(g);
  const f = g.economy.firms[20];
  assert.equal(f.book.balance[A.Inventory], 60);
  assert.equal(f.book.segments, undefined);
  assert.equal(f.book.equipmentCash.pending.noncash, true);
  assert.equal(g.book.equipmentCash.pending.noncash, true);
  assert.equal(
    g.book.segments.current.lines["category:" + g.items[5].name].produced,
    true,
  );
  assert.equal(f.book.equipment.length, 1);
  assert.equal(g.book.equipment.length, 0);
  assert.equal(g.items[5].origins[0].company, 20);
  assert.deepEqual(g.items[5].origins[0].revision, revision);
  assert.equal(g.items[5].origins[0].manufacturer, "home");
  assert.deepEqual(
    Object.values(f.business.inventory).find((p) => p.name === "試作").batches,
    [{ qty: 3, revision, manufacturer: "home" }],
  );
  assert.deepEqual(f.business.units[0].ids, [1]);
  assert.ok(g.people[2].hired);
  const absorb = {
    source: 20,
    kind: "absorb",
    placement: { "20:unit:0": "dissolve" },
    selected: [],
    capital: 0,
    name: "",
    mode: "autonomous",
  };
  // Actual absorption of a fully held listed company removes its sector cap neutrally.
  const x = g.economy.exchange[20];
  x.listed = true;
  const sectorRecord = [
    {
      first: 1,
      last: 13,
      published: 13,
      sales: 100,
      lines: [{ category: "A", field: "家電", wholesaleOwn: 100 }],
    },
  ];
  x.publicSegments = sectorRecord;
  for (const y of g.economy.exchange
    .filter((y, i) => i !== 20 && y.listed)
    .slice(0, 3))
    y.publicSegments = sectorRecord;
  g.week = 14;
  delete g.economy.sectorIndex;
  recordSectorIndex(g, 13);
  const level = (s) =>
    Object.entries(s.economy.sectorIndex.adopted)
      .filter(([, v]) => v === "家電")
      .reduce((n, [k]) => {
        const p = indexPosition(
          s,
          k === "home" ? s.companies.length : Number(k.slice(5)),
        );
        return n + (p.listed ? p.qty * p.price : 0);
      }, 0) / s.economy.sectorIndex.sectors.家電.divisor;
  const beforeSector = level(g);
  g = act(g, "reorganize", { draft: absorb });
  assert.ok(Math.abs(level(g) - beforeSector) < 1e-9);
  check(g);
  assert.equal(g.units.length, 0);
  assert.ok(g.people[1].hired);
  assert.equal(g.items[5].origins[0].company, 21);
  assert.deepEqual(g.items[5].origins[0].revision, revision);
  assert.equal(g.items[5].origins[0].manufacturer, "home");
  assert.deepEqual(g.items.find((p) => p.name === "試作").batches, [
    { qty: 3, revision, manufacturer: "home" },
  ]);
  assert.equal(g.book.equipment.length, 1);
  assert.equal(g.book.balance[A.Securities], 0);
  assert.ok(g.economy.firms[20].business.absorbed);
  assert.equal(g.book.equipmentCash.pending.noncash, true);
  assert.equal(g.economy.profiles[0].executive, undefined);
  assert.throws(() => act(g, "reorganize", { draft: absorb }));
  assert.ok(statements(g.book, 1, g.week).length);
  advance(g);
  check(g);
});

test("内部契約は実際の両担当と管理枠・商品・資金を使う", () => {
  let g = split(root());
  const f = g.economy.firms[20],
    id = 5;
  g.units = [
    {
      name: "卸",
      role: 2,
      ids: [3],
      task: {
        role: 2,
        buy: false,
        company: 20,
        item: id,
        count: 2,
        label: "販売",
      },
    },
  ];
  f.business.units = [
    {
      name: "仕入",
      role: 6,
      ids: [1],
      task: {
        role: 6,
        buy: true,
        company: 0,
        item: id,
        count: 2,
        label: "仕入",
      },
    },
  ];
  Object.assign(g.items[id], { qty: 100, book: 200, value: 2, cost: 2 });
  post(g.book, A.Inventory, A.Cash, 200);
  g.cash -= 200;
  const terms = {
    unit: 0,
    line: 0,
    count: 2,
    term: 13,
    reverse: false,
    pricing: "cost",
    price: 10,
  };
  g = act(g, "contract", terms);
  const d = g.economy.contracts.at(-1);
  assert.equal(d.price, 2);
  assert.equal(d.buyer, 20);
  assert.throws(() => act(g, "contract", terms));
  for (let i = 0; i < 4; i++) advance(g);
  assert.equal(d.status, "active", d.reason);
  assert.ok(d.delivered > 0);
  assert.equal(d.amount, d.delivered * d.price);
  assert.ok(g.group.rows.at(-1).internalSales >= d.price * d.count);
  assert.ok(g.units[0].managed > 0);
  check(g);
});
test("吸収で株式・貸付・資金と子会社を承継し現金を二重計上しない", () => {
  let g = split(root());
  g = split(g, {
    source: 20,
    name: "孫",
    capital: 100,
    ceo: 1,
    selected: ["20:person:1"],
  });
  advance(g);
  g = act(g, "loan", { amount: 150 });
  advance(g);
  const start = g.group.rows.at(-1).cash;
  g = act(g, "reorganize", {
    draft: {
      source: 20,
      kind: "absorb",
      placement: {},
      selected: [],
      capital: 0,
      name: "",
      mode: "autonomous",
    },
  });
  assert.equal(g.economy.exchange[21].holders[22].qty, 100);
  assert.equal(g.group.loans[0].amount, 0);
  advance(g);
  check(g);
  const end = g.group.rows.at(-1);
  assert.equal(end.cash - start, end.operatingCF);
  assert.equal(end.financingCF, 0);
  assert.equal(end.investingCF, 0);
});

import { seeking } from "../src/engine/recruitment.ts";
test("社外CEOで空の会社を設立し同週の貸付と吸収を連結CFから除外", () => {
  const start = root(),
    i = start.people.findIndex((_, i) => seeking(start, i));
  assert.ok(i >= 0);
  const opts = { selected: [], ceo: undefined, externalCEO: i };
  assert.throws(() => split(start, { ...opts, externalCEO: 0 }));
  let g = split(start, opts);
  assert.equal(g.economy.firms[20].ceo.person, i);
  g = act(g, "loan", { amount: 50 });
  g = act(g, "reorganize", {
    draft: {
      source: 20,
      kind: "absorb",
      placement: {},
      selected: [],
      capital: 0,
      name: "",
      mode: "autonomous",
    },
  });
  advance(g);
  check(g);
  const r = g.group.rows.at(-1);
  assert.equal(r.cash - 1000, r.operatingCF);
  assert.equal(r.investingCF, 0);
  assert.equal(r.financingCF, 0);
});

test("同種の専用設備は移管するラインだけに追随し、吸収後も稼働枠を維持", () => {
  let g = root();
  for (const i of [0, 1]) {
    g = apply(g, { type: "team", role: 1, name: "工場" + i, ids: [i + 1] });
    g = apply(g, {
      type: "assign",
      index: i,
      task: { role: 1, item: 0, label: "製造" },
      install: "small",
    });
  }
  const opt = {
    selected: ["20:unit:1", "20:person:2", "20:person:0"],
    capital: 100,
  };
  assert.throws(() => split(g, opt, { equipment: [0] }));
  g = split(g, opt);
  assert.equal(g.book.equipment.length, 1);
  const b = g.economy.firms[20];
  assert.equal(b.book.equipment.length, 1);
  assert.equal(b.business.units[0].facilityLine, "small");
  g = act(g, "reorganize", {
    draft: {
      source: 20,
      kind: "absorb",
      placement: {},
      selected: [],
      capital: 0,
      name: "",
      mode: "autonomous",
    },
  });
  check(g);
  assert.equal(g.book.equipment.length, 2);
  assert.equal(g.units.filter((u) => u.facilityLine === "small").length, 2);
});

test("完全子会社での未発表発売予約は自社に混入せず、週送りで一度だけ公開される", () => {
  let g = split(root(), { capital: 700 });
  g = act(g, "focus");
  g = apply(g, { type: "team", role: 0, ids: [1, 2], name: "子会社開発" });
  g = apply(g, {
    type: "assign",
    index: 0,
    task: {
      role: 0,
      item: 5,
      label: "子会社開発",
      name: "子会社予約製品",
      prepareLaunch: true,
    },
  });
  for (
    let i = 0;
    i < 20 && !g.economy.firms[20].business.units[0].task.done;
    i++
  )
    advance(g);
  const b = g.economy.firms[20].business;
  const entry = Object.entries(b.inventory).find(
    ([, p]) => p.name === "子会社予約製品",
  );
  assert.ok(entry);
  const sku = Number(entry[0]),
    due = g.week + 1;
  g = apply(g, { type: "product", action: "schedule", item: sku, week: due });
  assert.equal(
    g.economy.firms[20].business.inventory[sku].life.launch.scheduled,
    due,
  );
  assert.ok(!g.items.some((p) => p.name === "子会社予約製品"));
  const loaded = restore(JSON.parse(JSON.stringify(g)));
  for (const state of [g, loaded]) {
    advance(state);
    advance(state);
    check(state);
    const item = state.economy.firms[20].business.inventory[sku];
    assert.equal(item.launched, due);
    assert.equal(item.life.events.filter((e) => e.text === "発売").length, 1);
    assert.ok(!item.life.launch.scheduled);
    assert.ok(!state.items.some((p) => p.name === "子会社予約製品"));
    assert.equal(
      state.economy.profiles[1].career.filter((s) =>
        s.includes("子会社予約製品"),
      ).length,
      1,
    );
    assert.ok(
      state.news.some(
        (n) =>
          n.title.includes("子会社予約製品を発売") && n.product.company === 20,
      ),
    );
  }
  assert.deepEqual(
    JSON.parse(JSON.stringify(g.economy.firms[20].business.inventory)),
    JSON.parse(JSON.stringify(loaded.economy.firms[20].business.inventory)),
  );
});
