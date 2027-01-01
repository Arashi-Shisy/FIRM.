import { shares, yen, valuation, outstanding } from "../src/engine/stocks.ts";
import { seedWorld, startWorld } from "../src/engine/catalog.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { world, advance, materials, restore } from "../src/engine/index.ts";
import { indexFor } from "../src/engine/indexes.ts";
import { scale } from "../src/engine/management.ts";
import { incorporate } from "../src/engine/startups.ts";
import { A } from "../src/engine/accounting.ts";

test("標準世界の階層、旧ID、初期販路と多段階の供給網", () => {
  const g = seedWorld("標準", 42, "test"),
    old = world("旧", 42, "test", { companies: 20 });
  assert.deepEqual(
    g.items.slice(0, 56).map((p) => p.name),
    old.items.map((p) => p.name),
  );
  const pay = g.people.map((p) => p.salary * 52).sort((a, b) => a - b);
  const byAge = g.economy.profiles.map((p, i) => ({
    ...p,
    skill: g.people[i].skills[0],
  }));
  const young = byAge.filter((p) => p.age < 27),
    senior = byAge.filter((p) => p.age >= 50);
  const mean = (a, k) => a.reduce((v, p) => v + p[k], 0) / a.length;
  for (const k of ["skill", "management", "knowledge"])
    assert.ok(mean(senior, k) > mean(young, k) + 5);
  for (const k of ["sense", "aptitude", "growth", "diligence"])
    assert.ok(Math.abs(mean(senior, k) - mean(young, k)) < 5);
  assert.equal(pay[0], 260);
  assert.ok(pay.at(-1) >= 1000 && pay.at(-1) <= 1040);
  assert.ok(
    pay[Math.floor(pay.length / 2)] >= 400 &&
      pay[Math.floor(pay.length / 2)] < 600,
  );
  assert.equal(g.items.length, 150);
  assert.equal(new Set(g.items.map((p) => p.name)).size, 150);
  assert.equal(g.items.filter((p) => p.mat && !p.component).length, 15);
  assert.equal(g.items.filter((p) => p.component).length, 35);
  assert.equal(g.items.filter((p) => !p.mat).length, 100);
  assert.deepEqual(
    ["大企業", "中堅企業", "中小企業", "零細企業"].map(
      (s) => g.economy.firms.filter((f) => scale(f.plants) === s).length,
    ),
    [10, 40, 150, 300],
  );
  assert.equal(new Set(g.economy.firms.map((f) => f.ceo.strategy)).size, 5);
  const index = indexFor(g);
  const depth = (p, path = []) => {
    assert.ok(!path.includes(p.name));
    return Math.max(
      0,
      ...materials(p).map((m) => {
        assert.equal(m.name, g.items[m.id].name);
        assert.ok(index.sellers[m.id].length);
        return 1 + depth(g.items[m.id], [...path, p.name]);
      }),
    );
  };
  assert.ok(Math.max(...g.items.map((p) => depth(p))) >= 3);
  for (const [id, p] of g.items.entries()) {
    if (p.mat) assert.ok(index.sellers[id].length);
    else if (index.sellers[id].length)
      assert.ok(index.buyers[id].length, p.name);
  }
  assert.ok(
    g.economy.firms.some(
      (f) =>
        f.products.some((id) => !g.items[id].mat) &&
        !f.business.units.some((u) => u.role === 3),
    ),
  );
  startWorld(g);
  assert.equal(g.playerFoundedWeek, g.week);
  assert.equal(g.history.length, 0);
  assert.equal(g.book, undefined);
  assert.equal(g.controlledId, g.companies.length);
  assert.equal(g.economy.lastIntake, 53);
  assert.equal(g.economy.stockIndex.lastWeek, g.week - 1);
  assert.equal(g.news[0].week, g.week);
  assert.ok(g.economy.firms.some((f) => f.business.management.events.length));
  const listed = g.economy.exchange.filter((x) => x.listed);
  assert.equal(g.economy.firms[0].book.quarters.length, (g.week - 1) / 13);
  for (const x of listed) {
    assert.ok(
      [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000].includes(
        x.lot,
      ),
    );
    assert.ok(
      Math.abs(
        yen(x) * shares(x, outstanding(x)) - valuation(x, g.week).cap * 10000,
      ) < 1,
    );
  }
  assert.ok(new Set(listed.map((x) => x.lot)).size > 1);
  // Revenue scale and capitalization are independent: their leaders need not be the same firm.
  assert.ok(listed.some((x) => x.report.sales > 50000));
  assert.ok(listed.some((x) => valuation(x, g.week).cap > 50000));
  for (const id of [0, 1, 2, 3, 4, 23])
    assert.ok(g.economy.trades.some((t) => t.item === id));
  const distribution = g.companies.filter((c) => c.channel === "卸売");
  assert.ok(
    distribution.some(
      (c) =>
        g.economy.trades.some((t) => t.to === c.name) &&
        g.economy.trades.some((t) => t.from === c.name),
    ),
  );
});

test("独立後も自社株式・製品・担当歴・ニュースの参照を引き継ぐ", () => {
  const g = world("旧", 42, "test", { companies: 20 }),
    e = g.economy,
    home = g.controlledId;
  g.week = 65;
  Object.assign(e.profiles[0], {
    founder: "創業者",
    management: 80,
    knowledge: 70,
    sense: 80,
  });
  e.profiles[1].assignments = [{ company: home }];
  e.exchange[0].holders[home] = { qty: 2, cost: 40, realized: 0, income: 0 };
  const stock = e.exchange[home];
  e.exchange[0].capitalHistory = [{ week: 60, target: home, text: "公開買付" }];
  g.items[5].origins = [{ company: home, sku: 56, qty: 1 }];
  g.news[0].internal = home;
  g.news[0].product = { company: home, sku: 56 };
  e.markets[5].quantities = [[64, 200, 0]];
  e.markets[5].average = 50;
  indexFor(g);
  incorporate(g);
  assert.equal(g.controlledId, home + 1);
  assert.equal(g.companies.length, home + 1);
  assert.equal(e.exchange[home + 1], stock);
  assert.equal(e.exchange[0].capitalHistory[0].target, home + 1);
  assert.equal(e.exchange[home].funds.length, e.investors.length);
  assert.ok(e.exchange[home].funds.every((q) => !q));
  assert.equal(e.exchange[0].holders[home], undefined);
  assert.equal(e.exchange[0].holders[home + 1].qty, 2);
  assert.equal(g.items[5].origins[0].company, home + 1);
  assert.equal(g.news[0].internal, home + 1);
  assert.deepEqual(g.news[0].companies, [home + 1]);
  assert.equal(g.news[0].product.company, home + 1);
  assert.equal(e.profiles[1].assignments[0].company, home + 1);
  assert.equal(indexFor(g).staff.length, home + 1);
  assert.equal(e.firms[home].book.balance[A.Cash], 1000);
  assert.equal(e.firms[home].business.units.length, 0);
  incorporate(g);
  assert.equal(g.companies.length, home + 1);
});

test("四半期の開発費と設備、参入・撤退履歴をセーブ再開後も再現する", () => {
  const g = world("経営", 7, "test", { companies: 300 });
  for (let i = 0; i < 12; i++) advance(g);
  const firms = g.economy.firms;
  assert.ok(firms.every((f) => !f.business.management.events.length));
  advance(g);
  const development = firms.find((f) => f.business.management.project);
  assert.ok(development.book.weeks.at(-1)[A.Research] > 0);
  const project = development.business.management.project;
  assert.ok(!development.products.includes(project.market));
  assert.ok(
    firms.some(
      (f) =>
        f.book.weeks.at(-1)[A.Plant] + f.book.weeks.at(-1)[A.Depreciation] > 0,
    ),
  );
  const copy = restore(JSON.parse(JSON.stringify(g)));
  for (let i = 0; i < 14; i++) {
    advance(g);
    advance(copy);
  }
  const history = (f) => f.business.management.events;
  assert.deepEqual(copy.economy.firms.map(history), firms.map(history));
  assert.equal(g.seed, copy.seed);
  assert.ok(g.news.some((a) => a.key.startsWith("business:")));
  const events = firms.flatMap(history);
  assert.ok(events.some((a) => a.text.includes("参入") && a.sku != null));
  assert.ok(events.some((a) => a.text.includes("撤退")));
  for (const f of firms)
    for (const a of history(f)) {
      if (a.sku == null) continue;
      const p = f.business.inventory[a.sku];
      if (a.text.includes("撤退")) assert.equal(p.life.salesEnd, a.week);
      if (a.text.includes("参入"))
        assert.ok(
          p.life.events.some((e) => e.text === "開発完了" && e.week < a.week),
        );
    }
});
