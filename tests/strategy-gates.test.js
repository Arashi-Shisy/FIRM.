import test from "node:test";
import assert from "node:assert/strict";
import { checkNaturalMarketStrategies } from "./support/strategy-gates.js";

const seeds = [42, 7, 2026], markets = [18, 128];
const fixture = () => markets.flatMap((market) => seeds.map((seed, i) => ({
  seed, market, quantity: 50, peak: i === 0 ? 16 : 14,
  net: i === 2 ? -10 : 100, survived: i !== 2,
  contracts: [{count: 12, delivered: 10}],
})));

test("自然市場は各品目で過半数の黒字存続と黒字で週販16到達が必要", () => {
  assert.doesNotThrow(() => checkNaturalMarketStrategies(fixture(), seeds, markets));
});
test("一つの市場でも過半数の黒字存続に届かないなら未達", () => {
  const rows = fixture(); rows[1].net = -1;
  assert.throws(() => checkNaturalMarketStrategies(rows, seeds, markets), /過半数/);
});
test("赤字時だけ週販16個でも合格扱いにしない", () => {
  const rows = fixture(); rows[0].peak = 15; rows[2].peak = 16;
  assert.throws(() => checkNaturalMarketStrategies(rows, seeds, markets), /黒字存続し週販16/);
});
test("全seedを実行し、契約納入と実売を全条件で要求する", () => {
  assert.throws(() => checkNaturalMarketStrategies(fixture().slice(1), seeds, markets), /全市場・全seed/);
  const rows = fixture(); rows[5].contracts = [];
  assert.throws(() => checkNaturalMarketStrategies(rows, seeds, markets), /実契約・納入/);
});
