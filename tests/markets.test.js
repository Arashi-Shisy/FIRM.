import { encode, decode } from "../src/storage/cloud.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { world, advance, restore, materials } from "../src/engine/index.ts";
import { handles } from "../src/engine/partners.ts";
import { negotiate } from "../src/engine/exchange.ts";

for (const count of [20, 300, 500])
  test(count + "社の創業前市場で需給と成約数量・価格が整合する", () => {
    const g = world(
      "試験",
      42,
      "test",
      count === 500 ? {} : { companies: count },
    );
    assert.equal(new Set(g.companies.map((c) => c.name)).size, count);
    assert.equal(
      g.items.filter((p) => !p.mat).length,
      count === 500 ? 100 : 50,
    );
    for (const c of g.companies)
      for (const id of c.makes)
        for (const input of materials(g.items[id]))
          assert.ok(c.buys.includes(input.id));
    for (const [id, item] of g.items.entries()) {
      const m = g.economy.markets[id];
      if (count === 20) {
        assert.ok(m.demand > 0 && m.supply > 0, item.name);
        assert.ok(g.companies.some((c) => c.buys.includes(id)));
      } else if (!item.mat) assert.ok(m.demand > 0);
      if (item.mat) continue;
      const sold = m.products.reduce((sum, p) => sum + p.sold, 0);
      assert.equal(sold + (m.deferred ?? 0), Math.min(m.demand, m.supply));
      if (sold)
        assert.equal(
          m.average,
          Math.round(
            (100 * m.products.reduce((sum, p) => sum + p.sold * p.price, 0)) /
              sold,
          ) / 100,
        );
      for (const p of m.products) {
        assert.equal(p.bySegment.length, 4);
        assert.equal(
          p.bySegment.reduce((a, b) => a + b),
          p.sold,
        );
        assert.ok(p.sold <= p.supply);
      }
    }
    const copy = restore(JSON.parse(JSON.stringify(g)));
    advance(g);
    advance(copy);
    assert.deepEqual(copy.economy.markets, g.economy.markets);
  });
test("旧6社の自社製品と割当・在庫を維持して週送りできる", () => {
  const g = world("旧形式", 9, "test", { companies: 6, categories: 19 });
  g.items = g.items.slice(0, 23);
  g.items.push({
    name: "自社機",
    category: "TV",
    own: true,
    q: 75,
    price: 25,
    qty: 5,
  });
  g.units = [
    { ids: [0], role: 1, task: { item: 23 } },
    { ids: [1], role: 3, task: { list: [5, 23] } },
    { ids: [], role: 1, task: { item: 23 } },
  ];
  g.companies = "東都物産 北辰商事 青葉産業 大和流通 中央貿易 京浜商会"
    .split(" ")
    .map((name) => ({ name, rate: 100 }));
  delete g.economy.markets;
  g.economy.trades = [];
  g.economy.firms.forEach((f, i) => {
    f.products = g.items.flatMap((p, id) =>
      handles(g.companies[i].name, p, true) ? [id] : [],
    );
  });
  const loaded = restore(restore(g));
  assert.equal(loaded.items[25].name, "自社機");
  assert.equal(loaded.units[0].task.item, 25);
  assert.deepEqual(loaded.units[1].task.list, [5, 25]);
  assert.equal(loaded.units[2].task, null);
  loaded.units[1].task = null; // 販売せずに在庫の評価額を確認する
  advance(loaded);
  assert.ok(loaded.items[25].value < 25);
  assert.equal(loaded.items[25].qty, 5);
});
test("仕入れ交渉は営業能力と需給に応じて変動し、履歴は一定期間に収まる", () => {
  const g = world("市場", 7, "test", { companies: 20 });
  const item = 6;
  const t = {
    item,
    company: g.companies.findIndex((c) => c.makes.includes(item)),
    buy: true,
  };
  assert.ok(negotiate(g, t, 110).price < negotiate(g, t, 10).price);
  const m = g.economy.markets[item];
  m.supply = 1;
  m.demand = 100;
  const scarce = negotiate(g, t).price;
  m.supply = 100;
  m.demand = 1;
  assert.ok(negotiate(g, t).price < scarce);
  for (let i = 0; i < 110; i++) advance(g);
  assert.equal(g.history.length, 104);
  assert.equal(g.economy.markets[item].history.length, 104);
  assert.ok(g.economy.trades.every((t) => t.week >= g.week - 13));
});
test("圧縮クラウド保存と従来のJSONを同じ状態に復元する", async () => {
  const g = world("クラウド", 9, "test", { companies: 20 });
  const state = await encode(g);
  assert.equal(state.id, g.id);
  assert.ok(JSON.stringify(state).length < JSON.stringify(g).length);
  const original = await decode({
    state: JSON.parse(JSON.stringify(g)),
    revision: 3,
  });
  assert.equal(original.rev, 3);
  assert.deepEqual(await decode({ state, revision: 3 }), original);
});
