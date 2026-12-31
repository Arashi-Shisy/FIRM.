import { seedWorld, startWorld } from "../src/engine/catalog.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { world, advance, apply, restore } from "../src/engine/index.ts";
import { A, openBook } from "../src/engine/accounting.ts";
import { listingFor } from "../src/engine/economy.ts";
import {
  initialListedCompanies,
  ipoReference,
  outstanding,
} from "../src/engine/stocks.ts";

test("500社の初期上場構成は規模別10・24・18・3社、非上場では創業者が全株を保有する", () => {
  const g = seedWorld("上場構成", 42, "capital");
  const e = g.economy;
  assert.equal(e.investors.filter((v) => v.profile.kind === "機関").length, 20);
  assert.equal(
    e.investors.filter((v) => v.profile.kind === "個人").length,
    300,
  );
  const counts = [0, 0, 0, 0];
  for (const [i, f] of e.firms.entries()) {
    const x = e.exchange[i];
    if (x.listed) {
      counts[f.plants >= 12 ? 0 : f.plants >= 6 ? 1 : f.plants >= 2 ? 2 : 3]++;
      assert.ok(f.business.listed != null);
      assert.equal(x.report, undefined);
    } else {
      assert.equal(x.founder, outstanding(x));
      assert.ok(x.funds.every((q) => q === 0));
      assert.equal(f.business.listed, undefined);
      assert.equal(x.bars.length, 0);
      assert.equal(x.report, undefined);
      assert.equal(x.publicUnits, undefined);
    }
    assert.equal(
      x.issued,
      x.founder + x.treasury + x.funds.reduce((n, q) => n + q, 0),
    );
  }
  assert.deepEqual(counts, [10, 24, 18, 3]);
  startWorld(g);
  for (const x of e.exchange) {
    if (x.listed) assert.ok(x.report);
    assert.equal(
      x.issued,
      x.founder +
        x.treasury +
        x.funds.reduce((n, q) => n + q, 0) +
        Object.values(x.holders).reduce((n, h) => n + h.qty, 0),
    );
  }
  assert.equal(listingFor(g)[0][1], 0);
  assert.equal(e.exchange.at(-1).listed, false);
  assert.equal(e.exchange.at(-1).founder, 10);
  assert.equal(e.exchange.at(-1).outlook, undefined);
  assert.ok(e.exchange.some((x) => x.outlook?.actuals.length >= 4));
  for (const x of e.exchange)
    for (const row of x.outlook?.actuals ?? [])
      assert.ok(row.published < g.week && row.last <= row.published);
  assert.deepEqual(
    restore(JSON.parse(JSON.stringify(g))).economy.exchange,
    e.exchange,
  );
  const seed = g.seed;
  const ranks = initialListedCompanies(g);
  assert.equal(ranks.size, 55);
  assert.equal(g.seed, seed);
  const privateId = e.exchange.findIndex(
    (x, i) => !x.listed && e.firms[i]?.history.at(-1)?.profit < 0,
  );
  assert.ok(privateId >= 0);
  assert.throws(
    () => apply(g, { type: "buy", target: privateId, qty: 1 }),
    /取引対象/,
  );
  advance(g);
  assert.equal(e.exchange[privateId].bars.length, 0);
});

test("IPOは発行企業の創業経過週と財務で判断、他社の株価を参照しない", () => {
  let g = world("IPO基盤", 19, "ipo-cap", { companies: 20 });
  const e = g.economy;
  const id = e.exchange.findIndex((x, i) => i < e.firms.length && !x.listed);
  assert.ok(id >= 0);
  const f = e.firms[id],
    x = e.exchange[id];
  g.week = 81;
  f.foundedWeek = g.week - 12;
  f.history = Array.from({ length: 13 }, (_, i) => ({
    week: g.week - 13 + i,
    sales: 100,
    profit: 0,
    price: f.price,
  }));
  f.book = openBook(5000, 0);
  const staff = e.profiles.filter((p) => p.employer === id).length;
  for (let i = 0; i < 5 - staff; i++) e.profiles[i].employer = id;
  g.controlledId = id;
  assert.equal(listingFor(g, id)[0][1], 12);
  assert.throws(() => apply(g, { type: "ipo", qty: 2 }), /上場条件/);
  f.foundedWeek--;
  const reference = ipoReference(g, id);
  g.stock = 999999;
  assert.equal(ipoReference(g, id), reference);
  assert.throws(
    () => apply(g, { type: "ipo", qty: 2, price: g.stock }),
    /発行価格/,
  );
  const dry = structuredClone(g);
  for (const v of dry.economy.investors) v.budget = 0;
  const before = structuredClone(dry);
  assert.throws(
    () => apply(dry, { type: "ipo", qty: 2, price: reference }),
    /余力/,
  );
  assert.deepEqual(dry, before);
  const oldCash = f.book.balance[A.Cash];
  const oldFundCash = e.investors.reduce((n, i) => n + i.budget, 0);
  g = apply(g, { type: "ipo", qty: 2, price: reference });
  const next = g.economy.exchange[id];
  assert.equal(next.founder, x.founder);
  assert.equal(next.issued, x.issued + 2);
  assert.equal(next.listed, true);
  assert.equal(
    g.economy.firms[id].book.balance[A.Cash],
    oldCash + reference * 2,
  );
  assert.equal(
    g.economy.investors.reduce((n, i) => n + i.budget, 0),
    oldFundCash - reference * 2,
  );
  assert.equal(g.economy.firms[id].business.listed, g.week);
  assert.equal(x.listed, false);
  assert.equal(next.bars[0].volume, 2);
});
