import test from "node:test";
import assert from "node:assert/strict";
import { apply, advance, world, restore } from "../src/engine/index.ts";
import { briefing } from "../src/features/briefing.ts";
test("凪の報告は発令・週次損益・支払見通しに追随し、旧セーブでも閲覧できる", () => {
  let g = world("社長室", 42, undefined, { companies: 20 });
  assert.equal(briefing(g)[0].mood, "normal");
  g = apply(g, { type: "hire", id: 0, salary: 400 });
  g = apply(g, { type: "person", id: 0, action: "昇進" });
  assert.equal(briefing(g)[0].mood, "happy");
  assert.deepEqual(briefing(g)[0].article.people, [0]);
  advance(g);
  assert.equal(briefing(g)[0].mood, "serious");
  assert.ok(!briefing(g).some((r) => r.article?.key.startsWith("promotion:")));
  advance(g);
  assert.equal(briefing(g)[0].mood, "worried");
  delete g.news;
  const loaded = restore(g);
  assert.deepEqual(briefing(loaded)[0].action, ["資金計画", "bank"]);
  advance(loaded);
  assert.match(briefing(loaded)[0].text, /倒産/);
  assert.deepEqual(briefing(loaded)[0].action, ["最終決算", "finance"]);
});

import {
  expression,
  assignmentTip,
  hiring,
  bankTip,
} from "../src/features/advice.ts";
test("助言は入力に追随し未評価の能力を開示せず会社の状態を維持する", () => {
  const g = world("補佐", 42, undefined, { companies: 20 });
  const before = JSON.stringify(g);
  assert.match(hiring(g, 10, 2, 0), /未評価/);
  assert.notEqual(bankTip(g, 100), bankTip(g, 200));
  assert.match(assignmentTip(g, 5, 2, 4, 12, 13, false, 0, 0, 0), /624万円/);
  assert.match(assignmentTip(g, 5, 5, 4, 0, 0, false, 6, 13, 0), /78万円/);
  assert.match(assignmentTip(g, 5, 1, 0, 0, 0, false, 0, 0, 0), /休止/);
  assert.equal(JSON.stringify(g), before);
});
test("凪の表情を報告の意味で選ぶ", () => {
  assert.equal(expression({ label: "倒産" }), "sad");
  assert.equal(
    expression({ mood: "happy", article: { key: "ipo:10" } }),
    "joy",
  );
  assert.equal(expression({ mood: "happy", label: "契約成立" }), "happy");
  assert.equal(expression({ mood: "worried" }), "worried");
  assert.equal(
    expression({ mood: "normal", action: ["採用へ", "hire"] }),
    "suggest",
  );
  assert.equal(expression({ mood: "normal" }), "normal");
});
