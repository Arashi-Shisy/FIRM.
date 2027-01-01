import test from "node:test";
import assert from "node:assert/strict";
import { world, apply, advance } from "../src/engine/index.ts";
import { offers } from "../src/engine/partners.ts";
import { A, carrying } from "../src/engine/accounting.ts";

test("実需のある買い手への単一営業ユニット週16個契約を13週履行し、在庫・掛金・帳簿を照合する", () => {
  // A deterministic existing raw-material market has staffed procurement,
  // continuing production demand and sufficient funds. No buyer, inventory,
  // contract status or delivery is inserted artificially.
  let g = world("契約検証", 42, "fixed", { companies: 20 });
  const item = 0; // 電子部品
  function team(role, task, terms, install) {
    const index = g.units.length,
      id = index;
    g = apply(g, { type: "hire", id, job: role, salary: 9 });
    // Known high-skilled staff is a focused contract-capacity fixture.
    g.people[id].skills[role] = 90;
    g.economy.profiles[id].familiarity = { [role]: { 電子部品: 100 } };
    g = apply(g, { type: "team", role, name: "検証" + index, ids: [id] });
    g = apply(g, {
      type: "assign",
      index,
      task: { role, label: "検証", ...task },
      terms,
      install,
    });
  }
  team(1, { item, target: 32, stock: 32 }, undefined, "large");
  const q = offers(g, item, false, 90, 16).find(
    (q) => q.accepted && q.capacity >= 16 && q.staffing.maxContractTarget >= 16,
  );
  assert.ok(q, "実需・契約担当の揃う既存買い手");
  const buyerName = g.companies[q.company].name;
  team(
    2,
    { item, buy: false, company: q.company, count: 16, credit: true },
    { price: q.price - 1, count: 16, term: 13 },
  );
  const id = g.economy.contracts.at(-1).id;
  let weeksDelivered = 0;
  for (let w = 0; w < 15; w++) {
    advance(g);
    const d = g.economy.contracts.find((d) => d.id === id);
    assert.equal(d.count, 16);
    assert.notEqual(d.status, "counter");
    assert.notEqual(d.status, "rejected");
    assert.equal(g.units.filter((u) => u.task?.role === 2).length, 1);
    const recent = g.economy.trades.filter((t) => t.week === g.week - 1);
    const buyer = g.economy.firms[q.company];
    for (const [name, book, inventory] of [
      [g.name, g.book, g.items],
      [buyerName, buyer.book, Object.values(buyer.business.inventory)],
    ]) {
      assert.equal(
        book.balance.reduce((sum, n) => sum + n, 0),
        0,
      );
      assert.equal(
        book.balance[A.Inventory],
        inventory.reduce((sum, p) => sum + carrying(p), 0),
      );
      assert.ok(
        inventory.every(
          (p) => Number.isInteger(p.qty ?? 0) && (p.qty ?? 0) >= 0,
        ),
      );
      assert.equal(
        book.balance[A.Receivable],
        recent
          .filter((t) => t.credit && t.from === name)
          .reduce((n, t) => n + t.amount, 0),
      );
      assert.equal(
        -book.balance[A.Payable] || 0,
        recent
          .filter((t) => t.credit && t.to === name)
          .reduce((n, t) => n + t.amount, 0),
      );
    }
    if (d.due) {
      weeksDelivered++;
      assert.equal(d.last, 16);
      assert.equal(d.due, weeksDelivered * 16);
      assert.equal(d.delivered, d.due);
      const actual = recent.filter((t) => t.contractId === id);
      assert.equal(actual.length, 1);
      assert.equal(actual[0].from, g.name);
      assert.equal(actual[0].to, buyerName);
      assert.equal(actual[0].qty, 16);
      assert.equal(actual[0].amount, 16 * d.price);
      assert.ok(actual[0].credit);
      assert.equal(g.units[1].trades.filter((t) => t.contract)[0].count, 16);
    }
  }
  const d = g.economy.contracts.find((d) => d.id === id);
  assert.equal(d.status, "expired");
  assert.equal(d.due, 208);
  assert.equal(d.delivered, 208);
  assert.equal(weeksDelivered, 13);
});
