import test from "node:test";
import assert from "node:assert/strict";
import { world } from "../src/engine/index.ts";
import {
  briefMarket,
  estimateProductBrief,
  isProductBrief,
  newProductBrief,
} from "../src/engine/productBrief.ts";
import { planningScope } from "../src/engine/planningRoom.ts";
import {
  briefStorageKey,
  loadProductBriefs,
  saveProductBriefs,
} from "../src/storage/productBrief.ts";
const g0 = () => world("商品企画", 42, "product-brief", { companies: 20 });
test("商品企画は公開市場と既存開発・設備計算を使い、本編・乱数・元帳を変更しない", () => {
  const g = g0(),
    before = JSON.stringify(g),
    p = newProductBrief(g, "test", 5);
  const market = briefMarket(g, 5, p.salesAbility),
    e = estimateProductBrief(g, p, market);
  assert.ok(e.spec.weeks > 0);
  assert.ok(e.spec.q > 0);
  assert.ok(e.factoryCap >= 0);
  assert.ok(e.variableCost > 0);
  assert.equal(
    e.initial,
    e.research + e.developmentWages + e.purchase + e.openingStock,
  );
  assert.equal(JSON.stringify(g), before);
  assert.equal(
    estimateProductBrief(g, { ...p, categoryName: "別のカテゴリ" }, market),
    undefined,
  );
  assert.equal(
    estimateProductBrief(
      g,
      { ...p, scope: { ...p.scope, company: 99 } },
      market,
    ),
    undefined,
  );
  assert.equal(
    estimateProductBrief(g, p, { ...market, week: market.week - 1 }),
    undefined,
  );
});
test("悲観標準楽観は固定仮定、販売枠・生産枠・販路を上限に一個を二重販売しない", () => {
  const g = g0(),
    p = newProductBrief(g, "plan", 5);
  Object.assign(p, {
    weeklyProduction: 100,
    wholesaleTarget: 100,
    retailTarget: 100,
    factoryLines: 2,
    stores: 2,
  });
  const market = briefMarket(g, 5, p.salesAbility);
  const e = estimateProductBrief(g, p, {
    ...market,
    demand: 12,
    preference: [0.5, 0.2, 0.2, 0.1],
    quotes: [
      { company: 0, name: "候補A", capacity: 3, price: 20 },
      { company: 1, name: "候補B", capacity: 2, price: 20 },
    ],
  });
  assert.deepEqual(
    e.scenarios.map((s) => s.factor),
    [0.6, 0.8, 1],
  );
  for (const s of e.scenarios) {
    assert.ok(s.sold <= e.production);
    assert.equal(s.sold, s.wholesale + s.retail);
    assert.ok(s.wholesale <= e.wholesaleCap);
    assert.ok(s.retail <= e.retailCap && s.retail <= e.segmentDemand);
    assert.equal(
      s.revenue,
      s.wholesale * p.wholesalePrice + s.retail * p.retailPrice,
    );
    assert.equal(s.contribution, s.revenue - s.cost - e.fixed);
    assert.equal(s.unsold, e.production - s.sold);
    assert.equal(s.inventoryTieUp, e.productionSpend - s.cost);
    assert.equal(s.cash, s.contribution + e.depreciation - s.inventoryTieUp);
  }
  const oversized = estimateProductBrief(
    g,
    {
      ...p,
      factorySize: "large",
      factoryLines: 99,
      storeSize: "large",
      stores: 99,
    },
    market,
  );
  assert.ok(oversized.warnings.some((w) => w.includes("保有上限")));
  const limited = estimateProductBrief(
    g,
    {
      ...p,
      factorySize: "large",
      factoryLines: 33,
      storeSize: "large",
      stores: 33,
    },
    market,
  );
  assert.equal(oversized.factoryCap, limited.factoryCap);
  assert.equal(oversized.retailCap, limited.retailCap);
  const noStaff = estimateProductBrief(g, { ...p, factoryMembers: 0 }, market);
  assert.equal(noStaff.production, 0);
  assert.ok(noStaff.scenarios.every((s) => s.sold === 0));
  const noProcurement = estimateProductBrief(
    g,
    { ...p, procurementMembers: 0 },
    market,
  );
  assert.equal(noProcurement.production, 0);
  const noChannels = estimateProductBrief(
    g,
    { ...p, wholesaleTarget: 0, retailTarget: 0 },
    market,
  );
  assert.equal(noChannels.breakEven, undefined);
  const noMargin = estimateProductBrief(
    g,
    { ...p, wholesalePrice: 1, retailPrice: 1 },
    market,
  );
  assert.equal(noMargin.breakEven, undefined);
});
test("企画書の端末保存は既存計画・セーブと別名前空間、会社と利用者を越えない", () => {
  const g = g0(),
    scope = planningScope(g),
    p = newProductBrief(g, "brief", 5);
  const data = new Map(),
    store = {
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => data.set(k, v),
    };
  assert.ok(isProductBrief(p));
  assert.equal(isProductBrief({ ...p, weeklyProduction: -1 }), false);
  assert.equal(isProductBrief({ ...p, researchFee: 0 }), false);
  assert.equal(isProductBrief({ ...p, segment: 4 }), false);
  data.set("firm:game", "original");
  data.set("firm-plan:v1:other", "plan");
  saveProductBriefs("a", scope, [p], store);
  assert.deepEqual(loadProductBriefs("a", scope, store).briefs, [p]);
  assert.deepEqual(loadProductBriefs("b", scope, store).briefs, []);
  assert.deepEqual(
    loadProductBriefs("a", { ...scope, company: 0 }, store).briefs,
    [],
  );
  assert.throws(() => saveProductBriefs("a", scope, [p, p], store));
  assert.throws(() =>
    saveProductBriefs("a", { ...scope, company: 0 }, [p], store),
  );
  assert.equal(data.get("firm:game"), "original");
  assert.equal(data.get("firm-plan:v1:other"), "plan");
  assert.ok([...data.keys()].some((k) => k === briefStorageKey("a", scope)));
});
