import test from "node:test";
import assert from "node:assert/strict";
import {
  consumerDemand,
  consumerVolatility,
} from "../src/engine/consumerDemand.ts";
import {
  consumerMarketMetrics,
  variationCoefficient,
} from "../src/engine/marketDiagnostics.ts";

test("独立した短期需要変動は同一seed・週・品目で再現される", () => {
  const rows = Array.from({ length: 520 }, (_, i) =>
    consumerDemand(100, 42, i - 52, "スマートフォン", "情報機器"),
  );
  assert.deepEqual(
    rows,
    Array.from({ length: 520 }, (_, i) =>
      consumerDemand(100, 42, i - 52, "スマートフォン", "情報機器"),
    ),
  );
  assert.notDeepEqual(
    rows,
    Array.from({ length: 520 }, (_, i) =>
      consumerDemand(100, 7, i - 52, "スマートフォン", "情報機器"),
    ),
  );
  assert.notDeepEqual(
    rows,
    Array.from({ length: 520 }, (_, i) =>
      consumerDemand(100, 42, i - 52, "ノートPC", "情報機器"),
    ),
  );
  assert.ok(
    rows.every(
      (r) =>
        r.factor >= 0.82 &&
        r.factor <= 1.18 &&
        Number.isInteger(r.demand) &&
        r.demand >= 0,
    ),
  );
  const mean = rows.reduce((sum, r) => sum + r.demand, 0) / rows.length;
  assert.ok(Math.abs(mean - 100) < 2);
  assert.ok(new Set(rows.map((r) => r.demand)).size > 10);
  assert.ok(
    consumerVolatility("化学", "洗濯洗剤") <
      consumerVolatility("自動車", "SUV"),
  );
});

test("小市場の確率的丸めは整数需要を保持し、ゼロ需要を作為的に増やさない", () => {
  const values = Array.from(
    { length: 520 },
    (_, i) => consumerDemand(1, 42, i, "スマートフォン", "情報機器").demand,
  );
  assert.ok(new Set(values).size > 1);
  assert.ok(values.every((v) => Number.isInteger(v) && v >= 0));
  assert.ok(
    Math.abs(values.reduce((a, b) => a + b, 0) / values.length - 1) < 0.1,
  );
  assert.equal(
    consumerDemand(0, 42, 1, "スマートフォン", "情報機器").demand,
    0,
  );
});

test("市場診断は供給不足、未購入、売れ残り、実供給店舗を区別する", () => {
  const m = {
    demand: 100,
    supply: 30,
    products: [
      {
        maker: "A / 1",
        ref: { company: 1, sku: 20 },
        supply: 20,
        sold: 15,
        price: 10,
      },
      {
        maker: "A / 1",
        ref: { company: 2, sku: 20 },
        supply: 10,
        sold: 10,
        price: 12,
      },
      { maker: "B / 1", supply: 0, sold: 0, price: 10 },
    ],
  };
  const before = structuredClone(m);
  const v = consumerMarketMetrics(m);
  assert.deepEqual(v, {
    demand: 100,
    supply: 30,
    sold: 25,
    revenue: 270,
    supplyRatio: 0.3,
    sellThrough: 25 / 30,
    unavailable: 70,
    overlappingUnpurchased: 5,
    unsold: 5,
    sellers: 1,
    knownProducers: 2,
    unknownOrigin: false,
  });
  assert.deepEqual(m, before);
  assert.equal(
    consumerMarketMetrics({ demand: 0, supply: 0, products: [] }).supplyRatio,
    null,
  );
  assert.equal(variationCoefficient([1, 1, 1]), 0);
  assert.equal(variationCoefficient([0, 0]), null);
  assert.equal(variationCoefficient([1]), null);
});
