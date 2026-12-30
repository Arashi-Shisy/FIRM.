import { install, facility } from "../src/engine/facilities.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { advance, world, apply, restore } from "../src/engine/index.ts";
import { offers } from "../src/engine/partners.ts";
import {
  A,
  assets,
  equity,
  metrics,
  statements,
  carrying,
  openBook,
  invest,
  closeBook,
} from "../src/engine/accounting.ts";

function check(b, span) {
  const rows = statements(b, span);
  for (const [i, r] of rows.entries()) {
    const v = r.end;
    assert.equal(assets(v), equity(v) - v[A.Loan] - v[A.Payable] - v[A.Unpaid]);
    assert.equal(
      v[A.Cash],
      r.start[A.Cash] + r.operatingCF + r.investingCF + r.financingCF,
    );
    assert.equal(v[A.Cash] - r.start[A.Cash], r.d[A.Cash]);
    if (rows[i + 1]) assert.deepEqual(r.start, rows[i + 1].end);
    assert.equal(r.start[A.Retained] - r.net + r.d[A.Dividend], v[A.Retained]);
  }
  return rows;
}
function team(g, task) {
  const i = g.units.length;
  g.people[i].hired = true;
  g.people[i].salary = 3;
  g.economy.profiles[i].employer = null;
  g.people[i].skills.fill(95);
  if (task.role === 1) install(g, facility(g.items[task.item]));
  g.units.push({ name: "部門" + i, role: task.role, ids: [i], task });
}
function trade(g, buy, count = 5) {
  team(g, {
    role: buy ? 6 : 2,
    item: 0,
    buy,
    credit: true,
    count,
    company: offers(g, 0, buy)[0].company,
  });
}
test("製造原価・掛売・回収を分け、在庫と両社の債権債務を照合", () => {
  const g = world("単体", 42, undefined, { companies: 20 });
  team(g, { role: 1, item: 0 });
  trade(g, false);
  advance(g);
  const [r] = check(g.book, 1);
  const tradeAmount = g.economy.trades.find((t) => t.from === g.name).amount;
  assert.equal(r.sales, tradeAmount);
  assert.equal(r.end[A.Receivable], tradeAmount);
  assert.equal(r.d[A.Cost], 10);
  assert.equal(r.end[A.Inventory], g.items[0].qty * 2);
  assert.equal(
    g.cash,
    1000 - 78 - 1 - 6 - (g.items[0].qty + 5) * 2 - r.d[A.Tax],
  );
  assert.equal(
    [g.book, ...g.economy.firms.map((f) => f.book)].reduce(
      (n, b) => n + b.balance[A.Receivable] + b.balance[A.Payable],
      0,
    ),
    0,
  );
  g.units.forEach((u) => (u.task = null));
  const cash = g.cash;
  advance(g);
  assert.equal(g.cash, cash + tradeAmount - 6 - 1);
  assert.equal(g.book.balance[A.Receivable], 0);
  assert.equal(g.history.at(-1).sales, 0);
});
test("掛仕入は翌週支払い。代金は販売前に費用にならない", () => {
  const g = world("仕入", 42, undefined, { companies: 20 });
  trade(g, true);
  advance(g);
  const r = check(g.book, 1)[0];
  assert.equal(r.d[A.Cost], 0);
  assert.equal(r.end[A.Inventory], -r.end[A.Payable]);
  assert.ok(r.end[A.Inventory] > 0);
  assert.equal(g.cash, 997);
  g.units[0].task = null;
  advance(g);
  assert.equal(g.cash, 994 + r.end[A.Payable]);
  assert.equal(g.book.balance[A.Payable], 0);
});
test("設備、借入、返済、利息、配当を区別し、耐用年数で償却終了", () => {
  const start = world("投資", 42, undefined, { companies: 20 });
  let g = apply(start, { type: "bank", amount: 500 });
  g = apply(g, { type: "invest" });
  g = apply(g, { type: "bank", amount: -100 });
  assert.equal(start.cash, 1000);
  assert.equal(statements(g.book, 1, g.week)[0].end[A.Cash], 1140);
  g = restore(JSON.parse(JSON.stringify(g)));
  advance(g);
  const r = check(g.book, 1)[0];
  assert.equal(r.financingCF, 400);
  assert.equal(r.investingCF, -260);
  assert.equal(r.end[A.Plant], 259);
  assert.equal(r.d[A.Depreciation], 1);
  assert.equal(r.net, -1 - 2 - r.d[A.Interest]);
  assert.equal(r.sales, 0);
  assert.throws(() => apply(g, { type: "dividend" }));
  const b = openBook(500, 0);
  invest(b, 260);
  for (let i = 1; i <= 261; i++) closeBook(b, i);
  assert.equal(b.balance[A.Plant], 0);
  assert.equal(b.equipment.length, 0);
  assert.equal(check(b, 1)[0].d[A.Depreciation], 0);
  const listed = world("配当", 42, undefined, { companies: 20 });
  listed.economy.listed = 1;
  listed.economy.investors[0].shares = 1;
  listed.book = openBook(1000, 0, 0, 0, 900);
  const ex = apply(listed, { type: "dividend" });
  advance(ex);
  const r2 = check(ex.book, 1)[0];
  assert.equal(r2.net, 0);
  assert.equal(r2.financingCF, -10);
  assert.equal(r2.end[A.Retained], -90);
});
test("利益が出ていても掛売代金回収前に資金が尽きると倒産", () => {
  const g = world("掛売", 42, undefined, { companies: 20 });
  g.items[0].qty = 10;
  g.items[0].cost = 1;
  g.items[0].value = 1;
  trade(g, false, 8);
  g.cash = 0;
  advance(g);
  assert.ok(g.history[0].net > 0);
  assert.equal(g.book.failed, 1);
  assert.throws(() => advance(g));
  assert.throws(() => apply(g, { type: "bank", amount: 100 }));
  check(g.book, 1);
});
test("全社の年間集計、四半期、週次決算と実在庫・経営指標を照合", () => {
  const g = world("年次", 3, undefined, { companies: 20 });
  team(g, { role: 1, item: 0 });
  trade(g, false, 9);
  for (let i = 0; i < 52; i++) {
    advance(g);
    assert.equal(
      g.book.balance[A.Inventory],
      g.items.reduce((n, p) => n + carrying(p), 0),
    );
  }
  for (const b of [g.book, ...g.economy.firms.map((f) => f.book)]) {
    const weeks = check(b, 1).filter((r) => r.first > 0),
      quarters = check(b, 13).filter((r) => r.first > 0),
      year = check(b, 52)[0];
    for (const k of [
      "net",
      "sales",
      "operatingCF",
      "financingCF",
      "investingCF",
    ]) {
      assert.equal(
        weeks.reduce((n, w) => n + w[k], 0),
        year[k],
      );
      assert.equal(
        quarters.reduce((n, q) => n + q[k], 0),
        year[k],
      );
    }
    assert.deepEqual(year.end, weeks[0].end);
    assert.equal(Object.keys(metrics(year)).length, 14);
    if (b !== g.book)
      assert.equal(
        b.balance[A.Inventory],
        Object.values(b.stock).reduce((n, lot) => n + lot[1], 0),
      );
  }
});
test("旧セーブは現金・在庫・負債を引き継ぎ移行後から決算", () => {
  const g = world("移行", 42, undefined, { companies: 20 });
  for (const f of g.economy.firms) delete f.book;
  g.items[0].qty = 5;
  g.items[0].value = 3;
  g.debt = 40;
  g.week = 35;
  const loaded = restore(g);
  advance(loaded);
  const r = check(loaded.book, 1)[0];
  assert.equal(r.first, 35);
  assert.equal(r.start[A.Inventory], 15);
  assert.equal(r.start[A.Loan], -40);
  assert.equal(r.start[A.Cash], 1000);
  assert.equal(loaded.economy.firms[0].book.weeks.length, 1);
});
