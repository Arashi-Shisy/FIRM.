import test from "node:test";
import assert from "node:assert/strict";
import { world, restore } from "../src/engine/index.ts";
import {
  recordCareerFact,
  recordAssignmentMilestone,
  recordManagementScale,
  recordRecruitmentMilestone,
  careerAchievements,
} from "../src/engine/careerMilestones.ts";
const initial = world("功績", 42, "milestones", { companies: 20 });
test("実イベントに参加した人物のみを記録し、旧状態の直接変更・重複・乱数消費をしない", () => {
  const g = restore(initial),
    prior = g.economy.profiles,
    before = prior[0].career.slice(),
    seed = g.seed;
  recordCareerFact(
    g,
    [0, 0, 999999],
    g.name,
    "製品の発売（開発参加者）",
    g.week,
    true,
  );
  recordCareerFact(g, [0], g.name, "製品の発売（開発参加者）", g.week, true);
  assert.deepEqual(prior[0].career, before);
  assert.deepEqual(g.economy.profiles[0].career, before);
  assert.deepEqual(careerAchievements(prior[0]), []);
  assert.equal(
    careerAchievements(g.economy.profiles[0]).length,
    1,
  );
  assert.equal(g.seed, seed);
  assert.deepEqual(
    careerAchievements(restore(g).economy.profiles[0]),
    careerAchievements(g.economy.profiles[0]),
  );
});
test("長期担当は実働の節目・観測された実行・所属を一致させ、公表前製品を漏らさない", () => {
  const g = restore(initial),
    p = g.economy.profiles[0],
    company = g.companies.length;
  g.week = 100;
  p.assignments = [
    {
      company,
      place: "生産部",
      job: "生産 / 商品",
      from: 49,
      to: 100,
      active: 52,
    },
  ];
  recordAssignmentMilestone(g, company, 0, 100, { outcome: "blocked" });
  recordAssignmentMilestone(g, company - 1, 0, 100, { outcome: "met" });
  assert.equal(careerAchievements(p).length, 0);
  p.assignments[0].job = "生産 / 未発表製品";
  recordAssignmentMilestone(g, company, 0, 100, { outcome: "met" });
  assert.equal(careerAchievements(p).length, 0);
  p.assignments[0].job = "生産 / 商品";
  recordAssignmentMilestone(g, company, 0, 100, { outcome: "met" });
  assert.match(careerAchievements(p).at(-1), /実働52週/);
});
test("管理規模の実測境界を越えた時だけ管理担当本人に記録し、全社売上は付与しない", () => {
  const g = restore(initial);
  recordManagementScale(g, 0, g.name, "生産部", 9, 10);
  recordManagementScale(g, 0, g.name, "生産部", 10, 10);
  recordManagementScale(g, 0, g.name, "生産部", 9, 10);
  assert.equal(
    careerAchievements(g.economy.profiles[0]).length,
    1,
  );
  assert.match(careerAchievements(g.economy.profiles[0]).at(-1), /10名規模/);
  assert.equal(
    careerAchievements(g.economy.profiles[1]).length,
    0,
  );
});
test("中途の採用実績は候補者数ではなく実入社数にのみ基づく", () => {
  const g = restore(initial),
    unit = { ids: [0], role: 4 },
    c = {
      mode: 0,
      openEnded: true,
      hires: [1, 2, 3, 4],
      offers: [5, 6, 7, 8],
      goal: 1,
    };
  recordRecruitmentMilestone(g, unit, c, g.name);
  assert.equal(
    careerAchievements(g.economy.profiles[0]).length,
    0,
  );
  c.hires.push(5);
  recordRecruitmentMilestone(g, unit, c, g.name);
  assert.match(careerAchievements(g.economy.profiles[0]).at(-1), /累計5名.*到達時/);
});
