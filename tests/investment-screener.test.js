import test from "node:test";
import assert from "node:assert/strict";
import { world } from "../src/engine/catalog.ts";
import {
  screenerRows,
  publicCompanyInfo,
} from "../src/features/StockScreener.tsx";
import { comparableReturn } from "../src/features/SectorIndexView.tsx";
test("業界比較は連続した同系列同期間のみ、欠測を補完しない", () => {
  const p = (week, value, series = 1) => ({ week, value, series });
  assert.ok(
    Math.abs(comparableReturn([p(1, 100), p(2, 105), p(3, 110)], 1, 3) - 10) <
      1e-8,
  );
  assert.equal(comparableReturn([p(1, 100), p(3, 110)], 1, 3), null);
  assert.equal(
    comparableReturn([p(1, 100), p(2, 105), p(3, 100, 2)], 1, 3),
    null,
  );
  assert.equal(comparableReturn([p(1, 0), p(2, 100)], 1, 2), null);
});
test("公表情報のない旧セーブは未公表、内部採算/業態/製品を推定しない", () => {
  const g = world("分類UI", 42, "ui", { companies: 20 });
  const x = g.economy.exchange.find((x) => x.listed);
  const id = g.economy.exchange.indexOf(x);
  assert.ok(id >= 0);
  delete x.publicSegments;
  delete x.publicFinancials;
  delete x.outlook;
  g.economy.firms[id].business.management ??= {};
  g.economy.firms[id].business.management.specialty = "private_ui_secret";
  const before = JSON.stringify(g);
  const row = screenerRows(g).find((r) => r.id === id);
  assert.equal(row.label.industry, "不明");
  assert.equal(row.label.business, "不明");
  assert.equal(row.actualPer, null);
  assert.equal(row.forecastPer, null);
  assert.doesNotMatch(publicCompanyInfo(g, id).search, /private_ui_secret/);
  assert.equal(JSON.stringify(g), before);
});
