import test from "node:test";
import assert from "node:assert/strict";
import { world, restore } from "../src/engine/index.ts";
import {
  careerAspiration,
  aspirationAdjustment,
  executiveCandidateScore,
} from "../src/engine/careerAspiration.ts";
import { reviewNpcPay } from "../src/engine/salaryReview.ts";
import { A } from "../src/engine/accounting.ts";
import { reviewExecutives } from "../src/engine/executives.ts";
const fixture = () => world("キャリア", 42, "policy", { companies: 20 });
test("志向は実際の役割・継続・変化から4週に一度だけ満足度に反映する", () => {
  const g = fixture();
  g.week = 52;
  for (const [asp, expected] of [
    ["specialist", 1],
    ["manager", -1],
    ["challenge", 0],
    ["stability", 1],
  ]) {
    const id = g.people.findIndex((_, i) => careerAspiration(g, i) === asp);
    const p = g.economy.profiles[id];
    p.assignments = [
      {
        from: 1,
        to: 52,
        company: 0,
        job: "生産 / 製品",
        place: "工場",
        active: 52,
      },
    ];
    g.people[id].salary = g.economy.wage;
    assert.equal(aspirationAdjustment(g, id, true, false, true), expected);
    assert.equal(aspirationAdjustment(g, id, false, false, true), 0);
    g.week = 51;
    assert.equal(aspirationAdjustment(g, id, true, false, true), 0);
    g.week = 52;
    if (asp === "manager")
      assert.equal(aspirationAdjustment(g, id, true, true, false), 1);
    if (asp === "challenge") {
      p.assignments[0].to = 48;
      p.assignments[0].active = 48;
      p.assignments.push({
        from: 49,
        to: 52,
        company: 0,
        job: "開発 / 新製品",
        place: "開発",
        active: 4,
      });
      assert.equal(aspirationAdjustment(g, id, true, false, true), 1);
    }
  }
});
test("代表登用は非公開能力を変えても公開経歴が同じなら同じ人選", () => {
  const g = fixture(),
    f = g.economy.firms[0];
  g.week = 52;
  f.ceo.age = f.ceo.retirementAge = 72;
  const ids = g.economy.profiles.flatMap((p, i) =>
    p.employer === 0 ? [i] : [],
  );
  for (const id of ids)
    Object.assign(g.economy.profiles[id], { age: 45, experience: 104 });
  const h = restore(g);
  for (const id of ids) {
    const p = h.economy.profiles[id];
    p.management = 100 - p.management;
    p.knowledge = 100 - p.knowledge;
    p.sense = 100 - p.sense;
    p.aptitude = 100 - p.aptitude;
    assert.equal(
      executiveCandidateScore(g, 0, id, true),
      executiveCandidateScore(h, 0, id, true),
    );
  }
  reviewExecutives(g);
  reviewExecutives(h);
  assert.equal(g.economy.firms[0].ceo.person, h.economy.firms[0].ceo.person);
});
test("NPC給与レビューは利益・資金余裕の両方を必要とし、所属と直接操作を尊重", () => {
  const g = fixture(),
    f = g.economy.firms[0];
  g.week = 13;
  g.economy.wage = 10;
  const ids = g.economy.profiles.flatMap((p, i) =>
    p.employer === 0 && p.executive == null ? [i] : [],
  );
  assert.ok(ids.length);
  for (const id of ids) g.people[id].salary = 8;
  const id = ids[0],
    person = g.people[id];
  f.history = Array.from({ length: 13 }, () => ({ profit: 100 }));
  f.book.balance[A.Cash] = 0;
  const payroll = ids.length * 8;
  assert.equal(reviewNpcPay(g, 0, ids, payroll, 0), 0);
  f.book.balance[A.Cash] = 1000000;
  f.business.direct = true;
  assert.equal(reviewNpcPay(g, 0, ids, payroll, 0), 0);
  f.business.direct = false;
  f.history.forEach((h) => (h.profit = -100));
  assert.equal(reviewNpcPay(g, 0, ids, payroll, 0), 0);
  f.history.forEach((h) => (h.profit = 100));
  const satisfaction = g.economy.profiles[id].satisfaction;
  const count = reviewNpcPay(g, 0, ids, payroll, 0);
  assert.ok(count > 0 && count <= 15);
  assert.equal(person.salary, 9);
  assert.equal(g.economy.profiles[id].satisfaction, satisfaction);
});
