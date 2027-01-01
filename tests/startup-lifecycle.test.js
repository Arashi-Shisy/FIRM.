import { recordSectorIndex } from "../src/engine/sectorIndex.ts";
import { indexPosition } from "../src/engine/stockIndex.ts";
import { internalDeal } from "../src/engine/contracts.ts";
import { materials } from "../src/engine/catalog.ts";
import { redeploy } from "../src/engine/workforce.ts";
import { statements, windDown } from "../src/engine/accounting.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { world, advance, restore } from "../src/engine/index.ts";
import { A, openBook, post } from "../src/engine/accounting.ts";
import { join } from "../src/engine/careers.ts";
import { closeVoluntarily } from "../src/engine/closure.ts";
import { candidates } from "../src/engine/entryPlan.ts";
import { finance } from "../src/engine/groupControl.ts";
import { incorporate } from "../src/engine/startups.ts";
import { companiesForWeek, firmState } from "../src/engine/business.ts";
import { visibleCatalogue } from "../src/engine/lifecycle.ts";
import { issuerLaunchSignal } from "../src/engine/launchPlanning.ts";
import { reviewLaunches } from "../src/engine/npcLaunchOperations.ts";
import { install, retail } from "../src/engine/facilities.ts";

function startup() {
  const g = world("本社", 42, "test", { companies: 20 });
  g.week = 65;
  Object.assign(g.economy.profiles[0], {
    founder: "独立社",
    management: 80,
    knowledge: 75,
    sense: 72,
  });
  incorporate(g);
  const f = g.economy.firms[20];
  assert.ok(f);
  return { g, f, m: f.business.management, x: g.economy.exchange[20] };
}

test("創業予算の範囲で調達・設備・人員・開発期間を確保し、実在の従業員と初売上を保存再現", () => {
  const { g, f, m } = startup();
  const p = m.entry.plan,
    b = p.budget;
  assert.equal(
    b.total,
    b.plant + b.hiring + b.development + b.purchases + b.wages + b.reserve,
  );
  assert.ok(b.total <= 1000 && p.profit > 0 && p.volume > 0);
  assert.ok(p.sources.every((s) => g.economy.firms[s.company]));
  assert.equal(candidates(g, 1).length, 0);
  assert.ok(
    candidates(g, 1000).some(
      (o) => o.mode === "製品製造" && o.budget.development > 0,
    ),
  );
  advance(g);
  assert.ok(f.business.units.some((u) => u.vacancy));
  assert.equal(f.history[0].sales, 0);
  const loaded = restore(JSON.parse(JSON.stringify(g)));
  for (let n = 0; n < 30 && !m.entry.firstSale; n++) {
    advance(g);
    advance(loaded);
  }
  assert.ok(m.entry.firstSale);
  assert.ok(f.history.some((h) => h.week === m.entry.firstSale && h.sales > 0));
  assert.equal(m.events.filter((r) => r.text.includes("初売上")).length, 1);
  assert.ok(
    f.business.units.some((u) =>
      u.ids.some((i) => g.economy.profiles[i].employer === 20),
    ),
  );
  assert.deepEqual(loaded.economy.firms[20].book, f.book);
  assert.deepEqual(loaded.economy.firms[20].business.management.entry, m.entry);
  assert.equal(loaded.seed, g.seed);
});

test("旧セーブの無人企業は現在の条件で再建し、過去の初売上を作らない", () => {
  const { g, m } = startup();
  delete m.entry;
  g.week = 130;
  const saved = restore(JSON.parse(JSON.stringify(g)));
  const f = saved.economy.firms[20];
  assert.equal(f.business.management.entry, undefined);
  advance(saved);
  const a = f.business.management.entry;
  assert.ok(a.rebuilding && a.plan);
  assert.equal(a.firstSale, undefined);
  assert.ok(
    f.business.management.events.some(
      (r) => r.week === 130 && r.text.includes("事業転換"),
    ),
  );
});

test("再建を重ねてから自主廃業。社歴とIDを残し創業者は退任、再雇用・再稼働なし", () => {
  const { g, f, m, x } = startup();
  f.book = openBook(40, 0);
  delete m.entry;
  g.week = 130;
  while (g.week <= 169) advance(g);
  assert.equal(f.book.failed, undefined);
  assert.ok(m.entry.attempts >= 3);
  while (g.week <= 184) advance(g);
  assert.ok(f.book.closed);
  assert.equal(f.book.failed, 183);
  assert.equal(x.founderCash, 40);
  assert.equal(g.economy.profiles[0].executive, undefined);
  assert.match(g.economy.profiles[0].career.at(-1), /自主廃業/);
  assert.equal(f.business.units.length, 0);
  assert.equal(f.book.weeks.at(-1)[A.Count], 183);
  assert.equal(m.entry.stage, "自主廃業");
  assert.equal(g.book.failed, undefined);
});

test("存続契約・返済不能・操作対象は清算しない。債務を完済し株主別に現金と投資簿価を精算", () => {
  const { g, f, m, x } = startup();
  const id = 20,
    home = g.companies.length;
  m.entry.closing = true;
  assert.equal(closeVoluntarily(g, home), false);
  g.controlledId = id;
  assert.equal(closeVoluntarily(g, id), false);
  g.controlledId = home;
  const b = f.book;
  g.economy.contracts.push({ buyer: id, seller: 1, status: "active" });
  assert.equal(closeVoluntarily(g, id), false);
  g.economy.contracts.pop();
  post(b, A.Admin, A.Loan, 1100);
  assert.equal(closeVoluntarily(g, id), false);
  assert.equal(b.balance[A.Loan], -1100);
  post(b, A.Loan, A.Admin, 1100);
  finance(g, home, id, "loan", 100);
  post(b, A.Cash, A.Loan, 60);
  post(b, A.Receivable, A.Cash, 40);
  post(b, A.Inventory, A.Payable, 20);
  f.business.inventory[0] = { ...g.items[0], qty: 1, book: 20 };
  install(firmState(g, id), retail);
  x.founder = 5;
  x.holders[home] = { qty: 3, cost: 200, income: 0, realized: 0 };
  post(g.book, A.Securities, A.Cash, 200);
  x.funds[0] = 2;
  const fund = g.economy.investors[0],
    cash = fund.budget;
  const person = g.economy.profiles.findIndex(
    (p, i) =>
      !p.founder &&
      p.executive == null &&
      p.employer == null &&
      !p.retired &&
      !g.people[i].hired,
  );
  join(g, person, 30, 1, id);
  // A listed closing company belongs to the previous public sector only.
  const sectorRecord = [
    {
      first: 52,
      last: 64,
      published: 64,
      sales: 100,
      lines: [{ category: "A", field: "家電", wholesaleOwn: 100 }],
    },
  ];
  x.listed = true;
  x.publicSegments = sectorRecord;
  for (const y of g.economy.exchange
    .filter((y, i) => i !== id && y.listed)
    .slice(0, 3))
    y.publicSegments = sectorRecord;
  recordSectorIndex(g, 64);
  assert.equal(g.economy.sectorIndex.adopted["firm:20"], "家電");
  const cap = () =>
    Object.entries(g.economy.sectorIndex.adopted)
      .filter(([, s]) => s === "家電")
      .reduce((n, [k]) => {
        const i = k === "home" ? g.companies.length : Number(k.slice(5)),
          p = indexPosition(g, i);
        return n + (p.listed ? p.qty * p.price : 0);
      }, 0);
  const level = () => cap() / g.economy.sectorIndex.sectors.家電.divisor;
  const beforeSector = level();
  assert.ok(closeVoluntarily(g, id));
  assert.ok(Math.abs(level() - beforeSector) < 1e-9);
  assert.equal(fund.budget - cash, 192);
  advance(g);
  assert.ok(b.closed);
  assert.ok(b.balance.every((v) => v === 0));
  assert.equal(g.group.loans[0].amount, 0);
  assert.equal(g.economy.profiles[person].employer, null);
  assert.equal(x.holders[home].qty, 0);
  assert.equal(x.holders[home].realized, 89);
  assert.equal(x.founderCash, 483);
  assert.equal(f.business.inventory[0].qty, 0);
  assert.equal(b.equipment.length, 0);
});

test("製造は先に開発担当を募集し、実費で完成してから設備と仕入を用意する", () => {
  const { g, f, m } = startup();
  const p = candidates(g, 1000).find((o) => o.mode === "製品製造");
  m.entry.plan = p;
  advance(g);
  assert.equal(m.entry.stage, "開発");
  assert.equal(f.book.equipment.length, 0);
  assert.ok(f.business.units.some((u) => u.vacancy?.role === 0));
  for (let n = 0; n < 24 && m.entry.stage === "開発"; n++) advance(g);
  assert.ok(f.book.weeks.some((r) => r[A.Research] > 0));
  assert.ok(
    Object.values(f.business.inventory).some(
      (x) => x.own && x.category === g.items[p.item].name,
    ),
  );
  assert.equal(f.book.equipment.length, p.equipment.length);
  assert.deepEqual(
    g.companies[20].buys,
    p.sources.map((s) => s.item),
  );
  assert.ok(!m.entry.attempts);
});

test("製造創業は準備中に実生産し、発表・予約を復元して発売週に初売上を得る", () => {
  const { g, f, m } = startup();
  const b = f.business;
  m.entry.plan = candidates(g, 1000).find(
    (o) => o.mode === "製品製造" && o.item === 7,
  );
  const product = () => Object.values(b.inventory).find((p) => p.own);
  for (let i = 0; i < 20 && !product()?.qty; i++) advance(g);
  const p = product();
  assert.ok(p.qty > 0 && p.life.launch.completed < g.week);
  assert.equal(p.batches[0].revision.version, 1);
  assert.equal(p.weekly.sold, 0);
  assert.equal(visibleCatalogue(g, 20).length, 0);
  assert.equal(companiesForWeek(g, g.week)[20].output.has(7), false);
  const person = p.life.events.find((e) => e.text === "開発完了").people[0];
  const credits = () =>
    g.economy.profiles[person].career.filter((row) => row.includes(p.name));
  assert.equal(credits().length, 0);
  assert.ok(!g.news.some((a) => a.title.includes(p.name)));
  assert.equal(issuerLaunchSignal([p], g.week), 0);
  const direct = structuredClone(g);
  const stock = direct.economy.exchange[20];
  Object.assign(stock, {
    founder: 0,
    holders: {
      [g.companies.length]: {
        qty: stock.issued - stock.treasury,
        cost: 0,
        realized: 0,
        income: 0,
      },
    },
    funds: stock.funds.map(() => 0),
  });
  direct.economy.firms[20].business.direct = true;
  advance(direct);
  assert.equal(
    Object.values(direct.economy.firms[20].business.inventory).find(
      (x) => x.own,
    ).life.launch.scheduled,
    undefined,
  );
  advance(g);
  const { sku } = visibleCatalogue(g, 20)[0];
  const plan = product().life.launch;
  assert.equal(plan.announced, g.week - 1);
  assert.equal(plan.scheduled, g.week);
  assert.equal(product().launched, undefined);
  assert.equal(credits().length, 1);
  assert.ok(issuerLaunchSignal([product()], g.week) > 0);
  assert.equal(g.news.filter((a) => a.key === "announce:20/" + sku).length, 1);
  assert.equal(b.units.filter((u) => u.task?.role === 1).length, 1);
  const loaded = restore(JSON.parse(JSON.stringify(g)));
  advance(g);
  advance(loaded);
  assert.equal(product().launched, plan.scheduled);
  assert.equal(m.entry.firstSale, product().launched);
  assert.ok(product().weekly.sold > 0);
  assert.equal(credits().length, 1);
  assert.equal(g.news.filter((a) => a.key === "launch:20/" + sku).length, 1);
  assert.deepEqual(
    loaded.economy.firms[20].business.inventory[sku],
    JSON.parse(JSON.stringify(product())),
  );
});

test("発売前の欠員・材料切れは架空の予約や再編成を生まない", () => {
  const { g, f, m } = startup();
  m.entry.plan = candidates(g, 1000).find(
    (o) => o.mode === "製品製造" && o.item === 7,
  );
  for (let i = 0; i < 8; i++) {
    advance(g);
    if (Object.values(f.business.inventory).some((x) => x.own && x.qty)) break;
  }
  const c = companiesForWeek(g, g.week)[20],
    a = c.state;
  const sku = a.items.findIndex((x) => x.own);
  const original = structuredClone(a.items[sku]);
  const shop = a.units.find((u) => u.role === 3);
  const n = a.units.length;
  redeploy(c);
  assert.ok(shop.task && shop.ids.length);
  const staff = shop.ids;
  shop.ids = [];
  reviewLaunches(c, m, 6);
  assert.equal(m.entry.reason, "販路不足");
  assert.deepEqual(a.items[sku], original);
  shop.ids = staff;
  a.items[sku] = { ...original, qty: 0, book: 0, batches: [] };
  for (const part of materials(original))
    a.items[part.id] = { ...a.items[part.id], qty: 0 };
  reviewLaunches(c, m, 6);
  assert.equal(m.entry.reason, "調達困難");
  assert.equal(a.items[sku].life.launch.scheduled, undefined);
  assert.equal(a.units.length, n);
});

test("赤字と13週分の給与不足が重なると縮小するが、単発の赤字で廃業しない", () => {
  const { g, f, m } = startup();
  g.week = 78;
  m.entry.stage = "営業中";
  f.history = [{ week: 77, sales: 1, profit: -12, price: f.price }];
  f.book = openBook(100, 0);
  const person = g.economy.profiles.findIndex(
    (p, i) =>
      !p.founder &&
      p.executive == null &&
      p.employer == null &&
      !p.retired &&
      !g.people[i].hired,
  );
  join(g, person, 30, 1, 20);
  advance(g);
  assert.equal(m.entry.stage, "休眠");
  assert.equal(m.entry.reason, "資金不足");
  assert.equal(m.entry.attempts, 1);
  assert.equal(f.book.balance[A.Cash], 100);
  assert.equal(f.book.failed, undefined);
  assert.equal(g.economy.profiles[person].employer, null);
});

test("内部契約は同じ品目の先頭が3社で満杯でも、既に相手を担当する別の調達枠を使う", () => {
  const { g, f } = startup();
  const purchase = (company, backups, person) => ({
    role: 6,
    ids: [person],
    task: { role: 6, buy: true, item: 5, count: 4, company, backups },
  });
  f.business.units = [purchase(1, [2, 3], 1), purchase(4, [5, 6], 2)];
  const before = structuredClone(f.business.units);
  const sale = { role: 2, buy: false, item: 5, count: 4, company: 20 };
  const d = internalDeal(g, 4, 20, sale, 5, 30, 3, 13);
  assert.equal(d.seller, 4);
  assert.equal(d.buyer, 20);
  assert.equal(sale.contractId, d.id);
  assert.deepEqual(f.business.units, before);
  assert.throws(
    () =>
      internalDeal(g, 7, 20, { ...sale, contractId: undefined }, 5, 30, 3, 13),
    /取引先枠/,
  );
  assert.deepEqual(f.business.units, before);
});

test("倒産後に株主として受け取った入金を決算し、休止中の費用や重複計上は発生しない", () => {
  const b = openBook(0, 20);
  b.failed = 32;
  post(b, A.Cash, A.Income, 7);
  windDown(b, 35);
  windDown(b, 36);
  assert.equal(b.weeks.length, 1);
  assert.equal(b.balance[A.Cash], 7);
  assert.equal(b.balance[A.Loan], -20);
  assert.equal(b.failed, 32);
  assert.doesNotThrow(() => statements(b, 13));
});
