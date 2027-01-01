import test from "node:test";
import assert from "node:assert/strict";
import { world, advance, apply, restore } from "../src/engine/index.ts";
import { openBook, closeBook, statements } from "../src/engine/accounting.ts";
import { longCandles } from "../src/engine/stocks.ts";
import { productPeriod } from "../src/engine/lifecycle.ts";

test("長期決算と製品四半期集計はフロー・期末残・順位を区別する", () => {
  const book = openBook(100, 0);
  for (let w = 1; w <= 572; w++) closeBook(book, w);
  assert.equal(book.weeks.length, 104);
  assert.equal(statements(book, 13).length, 44);
  assert.equal(statements(book, 52).at(-1).first, 1);
  assert.deepEqual(
    productPeriod([
      [12, 1, 2, 3, 4, 5, 30, 1],
      [13, 2, 3, 4, 5, 6, 10, 2],
    ]),
    [13, 3, 5, 7, 9, 6, 20, 1],
  );
});

test("週足の保存範囲をまたいでも四半期足・出来高・需給・製品記録を維持", () => {
  const g = world("長期", 42, undefined, { companies: 20 });
  const stock = g.economy.exchange[0];
  const first = stock.bars[0].week;
  const start = structuredClone(g.economy.markets[0].closes[0]);
  const life = Object.values(g.economy.firms[0].business.inventory).find(
    (p) => p.own,
  ).life;
  const original = structuredClone(life.quarters[0]);
  for (let i = 0; i < 270; i++) advance(g);
  assert.equal(stock.bars.length, 104);
  assert.ok(stock.archive.length);
  assert.equal(longCandles(stock)[0].week, first + 12);
  const sum = (arr) => arr.reduce((n, r) => n + r.volume, 0);
  assert.equal(sum(longCandles(stock)), sum(stock.archive) + sum(stock.bars));
  assert.deepEqual(life.quarters[0], original);
  const saved = restore(JSON.parse(JSON.stringify(g)));
  const market = saved.economy.markets[0];
  assert.deepEqual(market.closes[0], start);
  assert.equal(market.quarterVolumes.at(-1)[0], 260);
  assert.equal(market.quantities.length, 104);
  assert.equal(saved.book.weeks.length, 260);
  assert.ok(
    saved.economy.firms.every(
      (f) => f.book.weeks.length <= 104 && f.history.length <= 52,
    ),
  );
  assert.equal(saved.history.length, 104);
  assert.equal(saved.publicity.history.length, 104);
  assert.equal(saved.publicity.quarters[0].first, 1);
  assert.equal(saved.publicity.quarters.at(-1).last, 270);
  assert.deepEqual(longCandles(saved.economy.exchange[0]), longCandles(stock));
  assert.ok(
    saved.economy.profiles.some(
      (p) => p.employer != null && p.assignments.length,
    ),
  );
});
test("配置の継続・管理職の退任・移行前の経歴を維持", () => {
  let g = world("組織", 42, undefined, { companies: 20 });
  for (const id of [0, 1]) g = apply(g, { type: "hire", id });
  g = apply(g, { type: "team", role: 1, ids: [0], name: "第一班" });
  g = apply(g, {
    type: "assign",
    index: 0,
    install: "small",
    task: { role: 1, item: 0, stock: 80, label: "素材生産" },
  });
  const command = {
    type: "group",
    index: 0,
    group: { name: "製造課", division: false, children: [0], manager: 1 },
  };
  g = apply(g, command);
  advance(g);
  advance(g);
  const [worker, boss] = g.economy.profiles;
  assert.equal(worker.assignments.length, 1);
  assert.equal(worker.assignments[0].active, 2);
  assert.match(worker.assignments[0].place, /製造課.*第一班/);
  assert.equal(boss.assignments[0].size, 1);
  const changed = apply(g, {
    ...command,
    group: { ...command.group, manager: null },
  });
  assert.match(changed.economy.profiles[1].career.at(-1), /退任/);
  assert.doesNotMatch(boss.career.at(-1), /退任/);
  const old = structuredClone(g);
  delete old.economy.profiles[0].assignments;
  old.economy.profiles[0].career = Array.from({ length: 60 }, (_, i) =>
    String(i),
  );
  delete old.economy.markets[0].closes;
  const loaded = restore(old);
  assert.equal(loaded.economy.profiles[0].career.length, 60);
  assert.deepEqual(loaded.economy.profiles[0].assignments, []);
  assert.deepEqual(
    loaded.economy.markets[0].closes,
    g.economy.markets[0].closes,
  );
});
