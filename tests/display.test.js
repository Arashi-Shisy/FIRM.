import test from "node:test";
import assert from "node:assert/strict";
import { state, important } from "../src/features/Overview.tsx";
import { gameDate, completedNotice } from "../src/features/display.ts";

test("年度・四半期・年間週・通算週を区別する", () => {
  assert.equal(gameDate(55), "2027年 Q1 第3週（通算55週）");
  assert.equal(gameDate(52), "2026年 Q4 第52週（通算52週）");
  assert.equal(gameDate(0), "開始1週前");
});

test("採用結果・計画休止・在庫充足は稼働に含めない", () => {
  const unit = (task, status) => Object.freeze({ ids: [1], task, status });
  for (const result of ["交渉辞退", "採用完了", "新卒入社 2/3名"]) {
    assert.equal(state(unit({ role: 4, campaign: { result } }, result)), 1);
    assert.ok(important(result));
    assert.equal(completedNotice(result), !result.includes("辞退"));
  }
  assert.equal(important("採用班　2週・採用 0/3名"), false);
  assert.equal(state(unit({ role: 1, target: 0 }, "計画休止")), 1);
  assert.equal(state(unit({ role: 1 }, "在庫充足")), 1);
  assert.equal(state(unit({ role: 1 }, "材料不足")), 2);
  assert.equal(state(unit({ role: 1 }, "生産 2個")), 0);
});
