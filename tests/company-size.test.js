import assert from "node:assert/strict";
import test from "node:test";
import {
  sizeTier,
  sizeLabels,
  measureSize,
  observedSize,
  reviewSize,
} from "../src/engine/companySize.ts";
import { world, advance, restore } from "../src/engine/index.ts";

const team = (i) => ({ role: 2, name: "営業" + i, ids: [i], inbound: 0 });
const units = (n) => Array.from({ length: n }, (_, i) => team(i));
const sales = (week, total) =>
  Array.from({ length: 52 }, (_, i) => ({
    week: week - 51 + i,
    sales: total / 52,
  }));
test("企業規模は社員10・30・50人が基準、境界の高生産性企業のみ補正", () => {
  assert.deepEqual(
    [0, 9, 10, 29, 30, 49, 50, 100].map((n) => sizeLabels[sizeTier(n, 0)]),
    [
      "零細企業",
      "零細企業",
      "中小企業",
      "中小企業",
      "中堅企業",
      "中堅企業",
      "大企業",
      "大企業",
    ],
  );
  assert.equal(sizeTier(19, 100, 100000000), 1);
  assert.equal(sizeTier(40, 25, 200000), 3);
  assert.equal(sizeTier(40, 24, 200000), 2);
  assert.equal(sizeTier(40, 25, 199999), 2);
  assert.equal(sizeTier(39, 50, 10000000), 2);
  assert.equal(sizeTier(0, 0, 10000000), 0);
});
test("実績不足・欠損は年商不明、空席や休止は稼働数に含まない", () => {
  const data = [
    ...units(25),
    { role: 2, name: "空席", ids: [], inbound: 1 },
    { role: 2, name: "待機", ids: [99] },
  ];
  const annual = sales(52, 208000);
  assert.equal(measureSize(52, 40, data, annual).activeUnits, 25);
  assert.equal(measureSize(52, 40, data, annual).tier, 3);
  assert.equal(
    measureSize(52, 40, data, annual.slice(1)).annualSales,
    undefined,
  );
  assert.equal(measureSize(53, 40, data, annual).tier, 2);
  assert.equal(measureSize(52, 40, data, annual.slice(1)).tier, 2);
});
test("四半期末に昇格・降格を1回だけ記録し初回・旧セーブの履歴を捏造しない", () => {
  const b = { units: units(25), management: { specialty: "製造", events: [] } };
  const before = structuredClone(b);
  assert.equal(observedSize(12, 51, b, []).tier, 3);
  assert.deepEqual(b, before);
  reviewSize(b, 12, 51, []);
  assert.deepEqual(b, before);
  reviewSize(b, 13, 51, []);
  assert.equal(b.sizeReview.tier, 3);
  assert.equal(b.management.events.length, 0);
  reviewSize(b, 26, 11, []);
  assert.equal(b.sizeReview.tier, 1);
  assert.match(b.management.events[0].text, /大企業から中小企業へ縮小/);
  reviewSize(b, 26, 100, []);
  assert.equal(b.management.events.length, 1);
  reviewSize(b, 39, 52, []);
  assert.equal(b.sizeReview.tier, 3);
  assert.match(b.management.events[1].text, /中小企業から大企業へ成長/);
  assert.equal(b.units.length, 25);
});
test("生成時の実態判定、旧セーブ互換、四半期の保存再現", () => {
  const g = world("規模", 42, "test", { companies: 20 });
  assert.ok(g.economy.firms.every((f) => f.business.sizeReview?.week === 0));
  const original = g.economy.firms.map((f) => f.plants);
  const copy = restore(JSON.parse(JSON.stringify(g)));
  for (let i = 0; i < 13; i++) {
    advance(g);
    advance(copy);
  }
  assert.deepEqual(
    copy.economy.firms.map((f) => f.business.sizeReview),
    g.economy.firms.map((f) => f.business.sizeReview),
  );
  assert.equal(copy.seed, g.seed);
  assert.deepEqual(
    g.economy.firms.map((f) => f.plants),
    original,
  );
  const legacy = JSON.parse(JSON.stringify(g));
  for (const f of legacy.economy.firms) delete f.business.sizeReview;
  const loaded = restore(legacy);
  assert.ok(loaded.economy.firms.every((f) => !f.business.sizeReview));
  assert.equal(loaded.seed, g.seed);
  assert.deepEqual(
    loaded.economy.firms.map((f) => f.book.balance),
    g.economy.firms.map((f) => f.book.balance),
  );
});
