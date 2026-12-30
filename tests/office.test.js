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
  investmentTip,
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

import { facility, install } from "../src/engine/facilities.ts";
test("凪は契約・在庫・設備枠に応じて週産を調整し、設備を操作しない", () => {
  const g = world("助言", 42, undefined, { companies: 20 });
  const x = g.items[5],
    key = facility(x);
  install(g, key);
  assert.match(investmentTip(g, key), /縮小/);
  x.qty = 0;
  x.weekly = { sold: 3, revenue: 60 };
  g.economy.markets[5].supply = 100;
  const tip = () => assignmentTip(g, 5, 1, 4, 0, 0, false, 0, 0, 0);
  assert.match(tip(), /目標在庫8個、週産上限5個/);
  g.economy.contracts.push({
    seller: g.companies.length,
    buyer: 0,
    sku: 5,
    item: 5,
    status: "active",
    count: 9,
  });
  assert.match(tip(), /目標在庫18個、週産上限10個/);
  x.qty = 18;
  const before = structuredClone(g);
  assert.match(tip(), /週産上限0個/);
  assert.match(assignmentTip(g, 5, 3, 1, 0, 0, false, 0, 0, 0), /倍率105%/);
  assert.deepEqual(g, before);
});
test("凪は開発予測、広告在庫と資金余力から投資と見送りを提案する", () => {
  const g = world("投資", 42, undefined, { companies: 20 });
  const dev = (fee) =>
    assignmentTip(g, 5, 0, 1, 0, 0, false, 0, 0, 0, { q: 50, fee, weeks: 5 });
  const ad = () => assignmentTip(g, 5, 5, 1, 0, 0, false, 6, 13, 0);
  g.items[5].qty = 0;
  assert.match(ad(), /見送り/);
  g.items[5].qty = 6;
  assert.match(ad(), /週3万円で6週/);
  assert.match(dev(12), /60万円/);
  assert.match(dev(18), /90万円/);
  assert.match(hiring(g, 10, 2), /1人を目安/);
  assert.match(bankTip(g, 0), /追加借入は見送り/);
  g.cash = 1;
  const before = structuredClone(g);
  for (const tip of [dev(12), ad(), hiring(g, 10, 2)])
    assert.match(tip, /見送り/);
  assert.deepEqual(g, before);
});
