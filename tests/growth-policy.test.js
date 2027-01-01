import { reviewTradeTargets } from "../src/engine/growth.ts";
import assert from "node:assert/strict";
import test from "node:test";
import {
  growthOpportunity,
  planExpansion,
  increaseTradeTargets,
} from "../src/engine/growth.ts";

const equipment = {
  existing: 80,
  free: 0,
  maxCapacity: 999,
  capacity: 10,
  cost: 104,
  fee: 1,
  life: 104,
};
const base = {
  requested: 50,
  staffCapacity: 8,
  existingTeams: 8,
  wage: 8,
  reserve: 10,
  spare: 10000,
  unitMargin: 3,
  unitCost: 5,
  equipment,
};
test("調達と営業は継続需要で増枠し、過剰在庫時も契約分を守る", () => {
  for (const buy of [true, false]) {
    const rows = [{ count: 6, contractId: 2 }, { count: 4 }];
    const w = {
      sold: 10,
      retail: buy ? 10 : 0,
      stock: 0,
      gross: 30,
      need: 20,
      bought: buy ? 10 : 0,
      capacity: 20,
      slots: buy ? 20 : 0,
      funds: 0,
      due: 0,
    };
    reviewTradeTargets(rows, [w], buy, 500, 10, 6);
    assert.equal(rows[1].count, 4);
    reviewTradeTargets(rows, Array(8).fill(w), buy, 500, 10, 6);
    assert.equal(rows[1].count, 9);
    reviewTradeTargets(
      rows,
      Array(8).fill({ ...w, stock: 60 }),
      buy,
      500,
      10,
      6,
    );
    assert.equal(rows[1].count, 6);
    assert.equal(rows[0].count, 6);
  }
});

test("追加需要は販売実績に比例し、固定6個の制約を設けない", () => {
  assert.equal(growthOpportunity(10, true, 10), 5);
  assert.equal(growthOpportunity(100, true, 100), 50);
  assert.equal(growthOpportunity(100, false, 100), 25);
  assert.equal(growthOpportunity(100, true, 995), 4);
});
test("1ユニットと8ユニットで計画可能な実能力・増員・設備投資を区別する", () => {
  assert.deepEqual(
    planExpansion({
      ...base,
      requested: 4,
      existingTeams: 1,
      equipment: { ...equipment, existing: 10 },
    }),
    { quantity: 4, hires: 1, packages: 1, fixed: 10, investment: 244 },
  );
  assert.deepEqual(planExpansion(base), {
    quantity: 16,
    hires: 2,
    packages: 2,
    fixed: 20,
    investment: 568,
  });
  assert.equal(planExpansion({ ...base, spare: 243 }), undefined);
  assert.equal(planExpansion({ ...base, spare: 244 }).quantity, 4);
  assert.equal(planExpansion({ ...base, unitMargin: 0 }), undefined);
});
test("設備単独の増設と既存余力、実際の能力上限を反映する", () => {
  const a = planExpansion({ ...base, staffCapacity: 0 });
  assert.equal(a.quantity, 20);
  assert.equal(a.hires, 0);
  assert.equal(a.packages, 2);
  assert.equal(
    planExpansion({ ...base, equipment: { ...equipment, existing: 990 } }),
    undefined,
  );
  assert.equal(
    planExpansion({
      ...base,
      equipment: { ...equipment, existing: 990, free: 20 },
    }).packages,
    0,
  );
  assert.equal(
    planExpansion({ ...base, equipment: { ...equipment, free: 8 } }).packages,
    1,
  );
});
test("品目の総取引目標を増加分だけ配分し契約・上限を守る", () => {
  const lines = [{ count: 20, contractId: 1 }, { count: 10 }, { count: 10 }];
  increaseTradeTargets(lines, 60);
  assert.deepEqual(lines, [
    { count: 20, contractId: 1 },
    { count: 20 },
    { count: 20 },
  ]);
  increaseTradeTargets(lines, 55);
  assert.equal(
    lines.reduce((n, t) => n + t.count, 0),
    60,
  );
  const caps = [{ count: 998 }, { count: 990 }];
  increaseTradeTargets(caps, 2100);
  assert.deepEqual(caps, [{ count: 999 }, { count: 999 }]);
});
