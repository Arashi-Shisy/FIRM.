import { world, assign, advance } from "./game.js";
import test from "node:test";
import assert from "node:assert/strict";
function setup() {
  const g = world();
  function add(role, t) {
    let id = g.units.length;
    Object.assign(g.people[id], {
      skills: Array(6).fill(84),
      hired: true,
      salary: 3,
    });
    let u = { ids: [id], role, name: "unit" + id };
    assign(g, u, t);
    g.units.push(u);
    return u;
  }
  return { g, add };
}
test("素材生産 → 売却、二重割当を拒否", () => {
  let { g, add } = setup();
  let u = add(1, { item: 0 });
  assert.throws(() => assign(g, u, { item: 1 }));
  add(2, { item: 0, company: 0, count: 8 });
  advance(g);
  assert.equal(g.items[0].qty, 2);
  assert.ok(g.cash > 1000);
});
test("製品開発 → 仕入 → 生産 → 卸売 → 自社店舗、改良", () => {
  let { g, add } = setup();
  let dev = add(0, { item: 5, name: "phone", input: 0 });
  for (let i = 0; i < 3; i++) advance(g);
  assert.equal(g.history[2].sales, 0);
  let item = g.items.length - 1,
    p = g.items[item];
  assert.equal(p.name, "phone");
  add(2, { item: 0, company: 0, count: 10, buy: true });
  add(1, { item });
  add(2, { item, company: 1, count: 5 });
  advance(g);
  assert.equal(p.qty, 5);
  assert.ok(g.history.at(-1).net > 0);
  add(3, { list: [item], rate: 120 });
  dev.task = null;
  assign(g, dev, { item });
  for (let i = 0; i < 3; i++) advance(g);
  assert.equal(p.version, 2);
  assert.ok(p.qty < 5);
});
test("小売店で複数の商品を販売、調査・広告・IR", () => {
  let { g, add } = setup();
  for (let item of [5, 6]) add(2, { item, company: 0, buy: true, count: 4 });
  add(3, { list: [5, 6], rate: 130 });
  add(4, {});
  add(5, { mode: 0, item: 5 });
  add(5, { mode: 1 });
  add(5, { mode: 2, message: "増産" });
  advance(g);
  assert.equal(g.items[5].qty + g.items[6].qty, 0);
  assert.ok(g.history[0].sales > 150);
  assert.ok(g.people.some((p) => p.known));
  assert.ok(g.items[5].ad && g.brand && g.stock > 100);
  assert.ok(g.history[0].log.some((x) => x.includes("増産")));
});
test("保存を復元して資金不足時の取引を確認", () => {
  let { g, add } = setup();
  add(2, { item: 5, company: 0, buy: true, count: 4 });
  g.cash = 3;
  let loaded = JSON.parse(JSON.stringify(g));
  advance(loaded);
  assert.equal(loaded.cash, 0);
  assert.equal(loaded.items[5].qty, undefined);
});
