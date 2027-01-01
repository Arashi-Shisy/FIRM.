import test from "node:test";
import assert from "node:assert/strict";
import {
  applicantAssessment,
  directoryObservation,
  employeeRoleFit,
  viewerCompany,
  applicantProductFit,
  employeeRoleObservation,
  employeeDiligenceObservation,
  employeeManagementObservation,
  observedWorkWeeks,
} from "../src/engine/personnelKnowledge.ts";
const make = () => ({
  id: "knowledge-test",
  seed: 42,
  people: [{ skills: [60, 80, 50, 35, 70, 60, 70] }],
  economy: {
    profiles: [
      {
        preference: 1,
        diligence: 72,
        management: 84,
        sense: 70,
        growth: 55,
        priorCareer: [
          { role: 1, category: "スマートフォン", effectiveWeeks: 156 },
        ],
        productExperience: {},
        assignments: [],
      },
    ],
  },
});
const row = (company, job, from, to, active) => ({
  company,
  job,
  from,
  to,
  active,
  place: "班",
});
test("採用推定は企業・人物・職種内で安定し乱数・隠し潜在能力に依存しない", () => {
  const g = make(),
    a = applicantAssessment(g, 1, 0, 1, 40);
  g.seed = 12345;
  g.economy.profiles[0].sense = 100;
  g.economy.profiles[0].growth = 1;
  assert.deepEqual(applicantAssessment(g, 1, 0, 1, 40), a);
  assert.equal(g.seed, 12345);
  assert.equal(a.kind, "estimate");
  assert.ok(a.low <= 80 && a.high >= 80 && a.high > a.low);
  const expert = applicantAssessment(g, 1, 0, 1, 100);
  assert.ok(expert.high - expert.low < a.high - a.low);
  assert.equal(expert.kind, "estimate");
  const fit = applicantProductFit(g, 1, 0, 1, ["スマートフォン"], 40);
  assert.ok(fit > applicantProductFit(g, 1, 0, 1, ["洗濯洗剤"], 40));
  assert.equal(fit, applicantProductFit(g, 1, 0, 1, ["スマートフォン"], 40));
});
test("入社後は職種別実働、4・13週で段階開示、他社や非稼働で開示しない", () => {
  const g = make(),
    p = g.economy.profiles[0];
  p.assignments = [
    row(2, "生産 / スマホ", 1, 20, 20),
    row(1, "生産 / 待機", 1, 20, 0),
  ];
  assert.equal(employeeRoleObservation(g, 1, 0, 1).kind, "unknown");
  p.assignments.push(row(1, "生産 / スマホ", 21, 24, 4));
  assert.equal(employeeRoleObservation(g, 1, 0, 1).kind, "estimate");
  assert.equal(employeeRoleObservation(g, 1, 0, 0).kind, "unknown");
  p.assignments.push(row(1, "生産 / スマホ", 25, 33, 9));
  assert.deepEqual(employeeRoleObservation(g, 1, 0, 1), {
    kind: "observed",
    value: 80,
  });
  assert.deepEqual(employeeDiligenceObservation(g, 1, 0), {
    kind: "observed",
    value: 72,
  });
  assert.equal(employeeManagementObservation(g, 1, 0).kind, "unknown");
  p.assignments.push(row(1, "部署長", 34, 46, 13));
  assert.deepEqual(employeeManagementObservation(g, 1, 0), {
    kind: "observed",
    value: 84,
  });
});
test("兼務により観測期間を重複加算しない、再雇用でも既存の職歴を使用する", () => {
  const g = make(),
    p = g.economy.profiles[0];
  p.assignments = [row(1, "生産 / A", 1, 7, 7), row(1, "生産 / B", 1, 7, 7)];
  assert.equal(observedWorkWeeks(g, 1, 0, 1), 7);
  assert.equal(employeeRoleObservation(g, 1, 0, 1).kind, "estimate");
  p.assignments.push(
    row(2, "生産 / C", 8, 30, 23),
    row(1, "生産 / D", 50, 55, 6),
  );
  assert.equal(observedWorkWeeks(g, 1, 0, 1), 13);
  assert.equal(employeeRoleObservation(g, 1, 0, 1).kind, "observed");
});

test("世界の固定seed・企業・人物に基づく推定と、未観測能力の非開示", () => {
  const g = make();
  g.economy.capitalSeed = 212;
  g.companies = [];
  const a = applicantAssessment(g, 0, 0, 1, 50);
  g.id = "other-save-id";
  g.seed = 10000;
  assert.deepEqual(applicantAssessment(g, 0, 0, 1, 50), a);
  assert.equal(viewerCompany(g), 0);
  assert.equal(directoryObservation(g, 0, 0, 50).kind, "unknown");
  assert.equal(directoryObservation(g, 0, 1, 50).kind, "estimate");
  g.people[0].known = true;
  g.people[0].hired = true;
  assert.equal(directoryObservation(g, 0, 1, 50).kind, "unknown");
  const fit = employeeRoleFit(g, 0, 0, 1, ["スマートフォン"]);
  g.people[0].skills[1] = 10;
  assert.equal(employeeRoleFit(g, 0, 0, 1, ["スマートフォン"]), fit);
});
