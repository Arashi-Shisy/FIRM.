import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyEvidence,
  operationConstraint,
  appendReview,
  reviewGrade,
  quarterReview,
  emptyCounts,
} from "../src/engine/personnelReview.ts";

test("評価は実際の担当成果と比較可能な目標だけで判断し、外部要因を個人の低評価にしない", () => {
  assert.equal(
    classifyEvidence({
      executed: true,
      actual: 12,
      expected: 10,
      comparable: true,
    }).outcome,
    "exceeded",
  );
  assert.equal(
    classifyEvidence({
      executed: true,
      actual: 10,
      expected: 10,
      comparable: true,
    }).outcome,
    "met",
  );
  assert.equal(
    classifyEvidence({
      executed: true,
      actual: 4,
      expected: 10,
      comparable: true,
    }).outcome,
    "below",
  );
  assert.equal(
    classifyEvidence({
      executed: true,
      actual: 4,
      expected: 10,
      comparable: false,
    }).outcome,
    "met",
  );
  assert.deepEqual(
    classifyEvidence({
      executed: false,
      actual: 0,
      expected: 10,
      comparable: true,
      constraint: "素材・供給",
    }),
    { outcome: "blocked", constraint: "素材・供給" },
  );
  assert.equal(classifyEvidence({ executed: false }).outcome, "unobserved");
  for (const [status, reason] of [
    ["不足：化学原料", "素材・供給"],
    ["操業資金不足", "資金・予算"],
    ["契約履行 5 / 16個 取引管理能力不足", "設備・人員体制"],
    ["先方の在庫充足", "取引先・市場条件"],
  ])
    assert.equal(operationConstraint(status), reason);
  assert.equal(operationConstraint("計画休止"), undefined);
  assert.equal(operationConstraint("在庫充足"), undefined);
});
test("四半期評価は十分な勤務根拠が必要、継続的な外部制約は判断材料不足", () => {
  assert.equal(reviewGrade({ ...emptyCounts(), met: 3 }), "unobserved");
  assert.equal(
    reviewGrade({ ...emptyCounts(), met: 4, blocked: 5 }),
    "unobserved",
  );
  assert.equal(reviewGrade({ ...emptyCounts(), met: 8, blocked: 3 }), "met");
  assert.equal(
    reviewGrade({ ...emptyCounts(), met: 7, exceeded: 2, below: 1 }),
    "exceeded",
  );
  assert.equal(reviewGrade({ ...emptyCounts(), met: 3, below: 5 }), "below");
});
test("同じ人の同週重複を除外し、企業・四半期を分け、旧履歴を捏造しない", () => {
  let data;
  for (let w = 1; w <= 5; w++)
    data = appendReview(data, 1, w, { outcome: "met" });
  const before = structuredClone(data);
  data = appendReview(data, 2, 5, { outcome: "below" });
  assert.deepEqual(data, before);
  for (let w = 6; w <= 13; w++)
    data = appendReview(data, 2, w, {
      outcome: "blocked",
      constraint: "素材・供給",
    });
  assert.equal(quarterReview(data, 1, 13).length, 0);
  assert.equal(quarterReview(data, 1, 14)[0].grade, "met");
  assert.equal(quarterReview(data, 2, 14)[0].grade, "unobserved");
  assert.equal(quarterReview(data, 2, 14)[0].constraints["素材・供給"], 8);
  assert.equal(data[0].counts.met, 5);
  for (let w = 14; w <= 130; w++)
    data = appendReview(data, 2, w, { outcome: "met" });
  assert.ok(data.every((r) => r.quarterEnd > 130 - 8 * 13));
  assert.equal(quarterReview(undefined, 1, 100).length, 0);
});

test("実務観測を週次処理から記録し、旧セーブにない実績は作らない", async () => {
  const { world, apply, advance, restore } =
    await import("../src/engine/index.ts");
  let g = world("四半期評価", 42, "review-test", { companies: 20 });
  const id = 0;
  assert.equal(g.economy.profiles[id].reviews, undefined);
  g = apply(g, { type: "bank", amount: 1000 });
  g = apply(g, { type: "hire", id, job: 1, salary: 14 });
  g = apply(g, { type: "team", role: 1, name: "素材生産", ids: [id] });
  g = apply(g, {
    type: "assign",
    index: 0,
    task: { role: 1, item: 0, label: "素材", target: 5, stock: 999 },
    install: "small",
  });
  for (let i = 0; i < 13; i++) advance(g);
  const company = g.controlledId ?? g.companies.length;
  const rows = quarterReview(g.economy.profiles[id].reviews, company, g.week);
  assert.equal(rows.length, 1);
  assert.ok(rows[0].counts.met >= 4);
  assert.equal(rows[0].grade, "met");
  assert.deepEqual(
    restore(g).economy.profiles[id].reviews,
    g.economy.profiles[id].reviews,
  );
  delete g.economy.profiles[id].reviews;
  assert.equal(restore(g).economy.profiles[id].reviews, undefined);
});
