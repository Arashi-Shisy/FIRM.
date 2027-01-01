import { test } from "node:test";
import assert from "node:assert/strict";
import { world, restore, advance, apply } from "../src/engine/index.ts";
import { playerBook } from "../src/engine/accounting.ts";
import { reviewExecutives } from "../src/engine/executives.ts";
import { staffSnapshot, weeklyNews } from "../src/engine/news.ts";
import { recruitment, seeking } from "../src/engine/recruitment.ts";

const initial = world("世代交代", 42, "fixed", { companies: 20 });
function fixture() {
  const g = restore(initial);
  const f = g.economy.firms[0];
  f.ceo.age = 72;
  f.ceo.retirementAge = 72;
  f.ceo.tenure = { from: 1, to: 52, peak: 12 };
  g.week = 52;
  for (const p of g.economy.profiles) if (p.employer === 0) p.age = 30;
  const unit = f.business.units.find((u) => u.ids.length === 1 && u.task);
  const id = unit.ids[0];
  Object.assign(g.economy.profiles[id], {
    age: 45,
    experience: 104,
    management: 95,
    knowledge: 90,
    preference: 0,
  });
  return { g, f, unit, id };
}
test("社内昇格は実在NPCの経歴と空席を残し、財務・契約・創業者株式を変えない", () => {
  const { g, f, unit, id } = fixture();
  const old = structuredClone(f.ceo),
    book = structuredClone(f.book);
  const contracts = structuredClone(g.economy.contracts);
  const equity = structuredClone(g.economy.exchange[0]);
  const staff = staffSnapshot(g);
  const task = structuredClone(unit.task);
  const seed = g.seed;
  reviewExecutives(g);
  assert.equal(g.seed, seed);
  assert.equal(f.ceo.person, id);
  assert.equal(g.economy.profiles[id].employer, 0);
  assert.equal(g.economy.profiles[id].executive, 0);
  assert.equal(f.ceo.age, 45);
  assert.equal(f.ceo.tenure.from, 53);
  assert.deepEqual(f.formerExecutives[0].tenure, old.tenure);
  assert.equal(f.formerExecutives[0].name, old.name);
  assert.equal(f.formerExecutives[0].retiredWeek, 52);
  assert.deepEqual(unit.vacancy, task);
  assert.equal(unit.task, null);
  assert.equal(unit.ids.length, 0);
  assert.deepEqual(f.book, book);
  assert.deepEqual(g.economy.contracts, contracts);
  assert.deepEqual(g.economy.exchange[0], equity);
  assert.ok(!seeking(g, id));
  assert.throws(() => recruitment(g, 2, 1, 1, 20, id), /在籍中/);
  assert.throws(
    () => apply(g, { type: "hire", id, salary: 25, job: 0 }),
    /採用対象外/,
  );
  g.book ??= playerBook(g);
  g.week++;
  weeklyNews(g, staff);
  assert.ok(
    g.news.some((x) => x.title.includes("代表交代") && x.people.includes(id)),
  );
  const loaded = restore(g);
  assert.equal(loaded.seed, g.seed);
  assert.deepEqual(loaded.economy.firms[0].ceo, f.ceo);
  assert.deepEqual(
    loaded.economy.firms[0].formerExecutives,
    f.formerExecutives,
  );
  advance(loaded);
  const p = loaded.economy.profiles[id],
    current = loaded.economy.firms[0];
  assert.equal(p.executive, 0);
  assert.ok(!current.business.units.some((u) => u.ids.includes(id)));
  assert.ok(!current.business.groups.some((x) => x.manager === id));
  assert.ok(p.assignments.some((x) => x.job === "代表取締役"));
});
test("歴代記録は複数世代を保持し、引退した実在の経営者は再採用されない", () => {
  const { g, f, id } = fixture();
  reviewExecutives(g);
  const first = structuredClone(f.ceo);
  g.week = 104;
  f.ceo.age = 72;
  f.ceo.retirementAge = 72;
  for (const p of g.economy.profiles)
    if (p.employer === 0 && p.executive == null) p.management = 0;
  const candidate = g.economy.profiles.findIndex(
    (p, j) =>
      p.employer == null && !p.retired && !p.founder && !g.people[j].hired,
  );
  Object.assign(g.economy.profiles[candidate], {
    age: 50,
    management: 100,
    knowledge: 100,
    sense: 100,
    experience: 520,
  });
  const copy = restore(g);
  reviewExecutives(g);
  reviewExecutives(copy);
  assert.equal(g.seed, copy.seed);
  assert.deepEqual(f.ceo, copy.economy.firms[0].ceo);
  assert.notEqual(f.ceo.person, id);
  assert.equal(f.formerExecutives.length, 2);
  assert.equal(f.formerExecutives[1].person, first.person);
  assert.equal(g.economy.profiles[id].retired, true);
  assert.equal(g.economy.profiles[id].employer, null);
  assert.equal(g.economy.profiles[id].executive, undefined);
  assert.equal(g.economy.profiles[f.ceo.person].executive, 0);
});
test("旧セーブには経営者の架空履歴を作らず、既存の創業者を同一人物に紐づける", () => {
  const g = restore(initial);
  const f = g.economy.firms[0];
  delete f.formerExecutives;
  const id = g.economy.profiles.findIndex(
    (p, j) => p.employer == null && !g.people[j].hired,
  );
  f.business.management ??= { specialty: "製造", events: [] };
  f.business.management.founder = id;
  f.ceo.name = g.people[id].name;
  g.economy.profiles[id].founder = "創業者";
  const seed = g.seed;
  const copy = restore(g);
  assert.equal(copy.seed, seed);
  assert.equal(copy.economy.firms[0].ceo.person, id);
  assert.equal(copy.economy.profiles[id].executive, 0);
  assert.deepEqual(copy.economy.firms[0].formerExecutives, []);
});

test("社内・市場に適任者がいない場合も社外招へいは実在NPCと給与を持ち、別業務を兼務しない", () => {
  const { g, f } = fixture();
  for (const p of g.economy.profiles)
    if (p.employer === 0 || p.employer == null) p.age = 30;
  const before = g.people.length;
  reviewExecutives(g);
  assert.equal(g.people.length, before + 1);
  assert.equal(f.ceo.person, before);
  assert.equal(g.economy.profiles[before].employer, 0);
  assert.equal(g.economy.profiles[before].executive, 0);
  assert.ok(g.people[before].salary >= g.economy.wage);
  assert.ok(!f.business.units.some((u) => u.ids.includes(before)));
  assert.ok(!f.business.groups.some((a) => a.manager === before));
});
