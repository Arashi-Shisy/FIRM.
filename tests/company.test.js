import test from "node:test";
import assert from "node:assert/strict";
import { world, apply, restore, advance } from "../src/engine/index.ts";
import { A, openBook, carrying } from "../src/engine/accounting.ts";
import { companiesForWeek, transfer, operate } from "../src/engine/business.ts";

test("経営企業を変更して採用・編成・借入し、同条件の開発を両社で実行", () => {
  let g = world("創業", 22, undefined, { companies: 20 });
  const home = g.controlledId;
  const f = g.economy.firms[0],
    b = f.business;
  for (const p of g.economy.profiles) if (p.employer === 0) p.employer = null;
  b.units = [];
  b.inventory = {};
  delete b.technology; // Equalize accumulated engineering experience as well as equipment.
  f.debt = 0;
  f.book = openBook(1000, 0);
  const previous = g;
  for (const [id, company] of [
    [0, home],
    [1, 0],
  ]) {
    g = { ...g, controlledId: company };
    g = apply(g, { type: "hire", id, salary: 10, job: 0 });
    g = apply(g, { type: "team", role: 0, name: "研究", ids: [id] });
    g = apply(g, {
      type: "assign",
      index: 0,
      task: {
        role: 0,
        label: "開発",
        item: 5,
        name: "試作",
        effort: 2,
        focus: -3,
      },
    });
    g = apply(g, { type: "bank", amount: 100 });
  }
  assert.equal(previous.debt, 0);
  assert.equal(f.debt, 0);
  assert.equal(g.debt, 100);
  assert.equal(g.economy.firms[0].debt, 100);
  g.people[1].skills = g.people[0].skills.slice();
  g.economy.profiles[1] = {
    ...structuredClone(g.economy.profiles[0]),
    employer: 0,
  };
  g = restore(JSON.parse(JSON.stringify(g)));
  assert.equal(g.controlledId, 0);
  g.controlledId = home;
  for (let i = 0; i < 10 && !g.units[0].task.done; i++) {
    operate(g, g.week);
    g.week++;
    const peer = g.economy.firms[0];
    assert.equal(
      peer.business.units[0].task.progress,
      g.units[0].task.progress,
    );
    assert.deepEqual(peer.book.weeks.at(-1), g.book.weeks.at(-1));
  }
  assert.equal(g.items.at(-1).name, "試作");
  const expected = structuredClone(g.items.at(-1));
  for (const event of expected.life.events)
    if (event.people) {
      assert.deepEqual(event.people, [0]);
      event.people = [1];
    }
  assert.deepEqual(
    g.economy.firms[0].business.inventory[g.items.length - 1],
    expected,
  );
});
test("実在庫の移転と掛取引は両社に同額を記録し、在庫超過時は双方不変", () => {
  const g = world("商社", 3, undefined, { companies: 20 });
  const all = companiesForWeek(g, g.week);
  const seller = all.find((c) => c.state.items.some((x) => x.mat && x.qty));
  const buyer = all.at(-1);
  const id = seller.state.items.findIndex((x) => x.mat && x.qty);
  const qty = seller.state.items[id].qty;
  const a = seller.state.book,
    b = buyer.state.book;
  const snapshot = structuredClone([a, b]);
  assert.equal(transfer(seller, buyer, id, qty + 1, 8, true), false);
  assert.deepEqual([a, b], snapshot);
  assert.ok(transfer(seller, buyer, id, 1, 8, true));
  assert.equal(a.delta[A.Receivable], 8);
  assert.equal(b.delta[A.Payable], -8);
  assert.equal(seller.state.items[id].qty, qty - 1);
  assert.equal(buyer.state.items[id].qty, 1);
  for (const c of [seller, buyer])
    assert.equal(
      c.state.book.balance[A.Inventory],
      c.state.items.reduce((n, x) => n + carrying(x), 0),
    );
});
test("旧企業の在庫・簿価を維持し、引き抜き後に旧所属が残らない", () => {
  const g = world("移行", 42, undefined, { companies: 20 });
  const f = g.economy.firms[0];
  delete f.business;
  delete g.controlledId;
  f.book = openBook(3000, 0, 64);
  f.book.stock = { 0: [8, 64] };
  const old = restore(g);
  const b = old.economy.firms[0].business;
  assert.equal(b.inventory[0].book, 64);
  const id = b.units[0].ids[0];
  const hired = apply(old, { type: "hire", id, salary: 30 });
  assert.ok(b.units[0].ids.includes(id));
  assert.ok(
    !hired.economy.firms[0].business.units.some((u) => u.ids.includes(id)),
  );
  advance(hired);
});
