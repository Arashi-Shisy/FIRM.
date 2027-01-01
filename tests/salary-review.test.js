import test from "node:test";
import assert from "node:assert/strict";
import { world, apply, restore } from "../src/engine/index.ts";
import { salaryReviewPlan } from "../src/engine/salaryReview.ts";
import { directView } from "../src/engine/groupControl.ts";
const command = (g, policy) => ({
  type: "salaryReview",
  policy,
  expected: salaryReviewPlan(g, policy).map(({ id, before, after }) => ({
    id,
    before,
    after,
  })),
});
function setup() {
  let g = world("人事", 42, "salary", { companies: 20 });
  for (let id = 0; id < 3; id++) g = apply(g, { type: "hire", id });
  return g;
}
test("昇給は給与のみ変更し、連打で満足度を増やさない", () => {
  let g = setup();
  const before = g.economy.profiles[0].satisfaction,
    pay = g.people[0].salary;
  const previous = g;
  for (let j = 0; j < 3; j++)
    g = apply(g, { type: "person", id: 0, action: "昇給" });
  assert.equal(g.economy.profiles[0].satisfaction, before);
  assert.equal(g.people[0].salary, pay + 3);
  assert.equal(previous.people[0].salary, pay);
  assert.equal(
    g.economy.profiles[0].career.at(-1),
    `第${g.week}週 昇給：週給${pay + 2}→${pay + 3}万円`,
  );
  assert.throws(() => apply(g, { type: "person", id: 5, action: "昇給" }));
});
test("相場・全員の一括見直しは対象者と金額の再確認を行う", () => {
  let g = setup();
  g.people[0].salary = 5;
  g.people[1].salary = 8;
  g.people[2].salary = 12;
  g.economy.wage = 8;
  const c = command(g, "market");
  assert.deepEqual(c.expected, [{ id: 0, before: 5, after: 8 }]);
  const nonemployee = g.people[9].salary;
  const old = JSON.stringify(g);
  let h = apply(g, c);
  assert.equal(JSON.stringify(g), old);
  assert.equal(h.people[0].salary, 8);
  assert.equal(h.people[9].salary, nonemployee);
  assert.equal(
    h.economy.profiles[0].satisfaction,
    g.economy.profiles[0].satisfaction,
  );
  assert.equal(salaryReviewPlan(h, "market").length, 0);
  assert.throws(() => apply(h, c), /変わりました/);
  assert.throws(() =>
    apply(g, { type: "salaryReview", policy: "all", expected: [] }),
  );
  h.people[2].salary = 100;
  h = apply(h, command(h, "all"));
  assert.equal(h.people[0].salary, 9);
  assert.equal(h.people[2].salary, 100);
});
test("実績昇給は自社直近確定四半期の期待以上に限り同じ評価は一度", () => {
  let g = setup();
  g.week = 14;
  for (let id = 0; id < 3; id++) {
    const p = g.economy.profiles[id];
    p.reviews = [
      {
        company: id === 2 ? 0 : g.companies.length,
        quarterEnd: 13,
        lastWeek: 13,
        counts: {
          exceeded: id === 1 ? 0 : 4,
          met: id === 1 ? 4 : 0,
          below: 0,
          blocked: 0,
          unobserved: 0,
        },
      },
    ];
  }
  const c = command(g, "merit");
  assert.equal(c.expected.length, 1);
  assert.equal(c.expected[0].id, 0);
  g = apply(g, c);
  assert.equal(g.economy.profiles[0].lastMeritRaise.quarterEnd, 13);
  assert.deepEqual(salaryReviewPlan(g, "merit"), []);
  const h = restore(JSON.parse(JSON.stringify(g)));
  assert.deepEqual(salaryReviewPlan(h, "merit"), []);
  h.week = 27;
  assert.deepEqual(salaryReviewPlan(h, "merit"), []);
});
test("100%子会社への一括昇給は親会社と他社に波及しない", () => {
  let g = setup();
  const id = g.companies.length;
  g = apply(g, {
    type: "groupAction",
    action: "reorganize",
    id,
    draft: {
      kind: "establish",
      source: id,
      name: "子会社",
      capital: 400,
      mode: "direct",
      selected: [0, 1].map((i) => id + ":person:" + i),
      ceo: 0,
      placement: {},
    },
  });
  g = apply(g, { type: "groupAction", action: "focus", id });
  const view = directView(g);
  const c = command(view, "all");
  assert.deepEqual(
    c.expected.map((r) => r.id),
    [1],
  );
  const salaries = g.people.map((p) => p.salary);
  const h = apply(g, c);
  assert.equal(h.people[1].salary, salaries[1] + 1);
  assert.equal(h.people[0].salary, salaries[0]);
  assert.equal(h.people[2].salary, salaries[2]);
  assert.equal(h.people[9].salary, salaries[9]);
});
