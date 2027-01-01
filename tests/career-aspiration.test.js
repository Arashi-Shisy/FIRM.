import test from "node:test";
import assert from "node:assert/strict";
import { world, apply, restore, advance } from "../src/engine/index.ts";
import {
  careerAspiration,
  aspirationLabel,
  managementHistoryWeeks,
  managerCandidateScore,
} from "../src/engine/careerAspiration.ts";
test("公開キャリア志向は初期世界・再表示・週送り・ロードを通じ固定され、隠し能力に依存しない", () => {
  const g = world("志向", 42, "aspiration", { companies: 20 });
  const read = () => g.people.map((_, i) => careerAspiration(g, i));
  const seed = g.seed,
    before = read();
  assert.equal(new Set(before).size, 4);
  assert.equal(g.seed, seed);
  for (const p of g.economy.profiles) {
    p.sense = 0;
    p.growth = 100;
    p.aptitude = 0;
    p.management = 0;
  }
  assert.deepEqual(read(), before);
  const loaded = restore(JSON.parse(JSON.stringify(g)));
  assert.deepEqual(
    loaded.people.map((_, i) => careerAspiration(loaded, i)),
    before,
  );
  advance(g);
  assert.deepEqual(read().slice(0, before.length), before);
  assert.ok(aspirationLabel(g, 0).endsWith("志向"));
});
test("管理職経験は兼務の重複を防ぎ、未観測管理能力・隠しセンスは人選基準に使わない", () => {
  let g = world("管理", 42, "aspiration", { companies: 20 });
  g = apply(g, { type: "hire", id: 0 });
  const p = g.economy.profiles[0],
    company = g.companies.length;
  g.week = 53;
  p.assignments = [
    { from: 1, to: 10, company: 0, job: "部署長", active: 10, place: "部" },
    { from: 5, to: 15, company: 0, job: "事業部長", active: 11, place: "事業" },
    {
      from: 20,
      to: 25,
      company: 1,
      job: "代表取締役",
      active: 6,
      place: "経営",
    },
  ];
  assert.equal(managementHistoryWeeks(g, 0), 21);
  const score = managerCandidateScore(g, company, 0, 1);
  p.management = 100;
  p.aptitude = 99;
  p.growth = 100;
  p.sense = 99;
  assert.equal(managerCandidateScore(g, company, 0, 1), score);
  p.assignments.push({
    from: 26,
    to: 38,
    company,
    job: "部署長",
    active: 13,
    place: "部",
  });
  assert.ok(managerCandidateScore(g, company, 0, 1) > score);
});
