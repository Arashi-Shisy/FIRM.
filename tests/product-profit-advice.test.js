import test from "node:test";
import assert from "node:assert/strict";
import { world } from "../src/engine/index.ts";
import { A } from "../src/engine/accounting.ts";
import {
  appendProfitWeek,
  newProductProfitBook,
  reconcileProfit,
} from "../src/engine/productProfit.ts";
import {
  newProductBrief,
  estimateProductBrief,
} from "../src/engine/productBrief.ts";
import {
  observedProductProfit,
  profitMaturity,
} from "../src/engine/npcProductProfit.ts";
import {
  profitAdvice,
  briefAdvice,
} from "../src/features/productProfitAdvice.ts";

const init = () =>
  world("採算助言", 42, "product-profit-advice", { companies: 20 });
function history(
  g,
  {
    sales = 100,
    cost = 50,
    wages = 60,
    qty = 5,
    capturedSales = sales,
    count = 13,
    internal = 0,
  } = {},
) {
  const book = newProductProfitBook(40);
  for (let i = 0; i < count; i++) {
    const row = Array(A.Count).fill(0);
    row[A.Sales] = -sales;
    row[A.Cost] = cost;
    row[A.Wages] = wages;
    appendProfitWeek(book, {
      ...reconcileProfit(row, { "item:5": { sales, cost, wages } }, 40 + i),
      flows: {
        "item:5": {
          wholesaleSales: capturedSales,
          wholesaleQty: qty,
          internalUsedQty: internal,
        },
      },
    });
  }
  g.week = 53;
  g.productProfit = {
    owner: "home",
    history: book,
    nextProject: 1,
    projects: {},
  };
}
test("実測の数量一致の場合のみ損益分岐量を推奨し、欠測・内部投入は別判断", () => {
  const g = init();
  assert.match(profitAdvice(g), /保留/);
  history(g);
  const before = JSON.stringify(g);
  assert.match(profitAdvice(g, "item:5"), /6個\/週/);
  assert.equal(JSON.stringify(g), before);
  history(g, { capturedSales: 50 });
  assert.match(profitAdvice(g, "item:5"), /推定しません/);
  history(g, { sales: 0, cost: 0, qty: 0, internal: 4 });
  assert.match(profitAdvice(g, "item:5"), /社内の必要量/);
  history(g, { count: 7 });
  assert.match(profitAdvice(g, "item:5"), /保留/);
  history(g);
  g.productProfit.owner = "firm:1";
  assert.match(profitAdvice(g, "item:5"), /保留/);
});
test("企画助言は不足資金・開発性能・損益分岐を仮定として示し本編を操作しない", () => {
  const g = init(),
    p = newProductBrief(g, "idea", 5);
  const r = estimateProductBrief(g, p);
  assert.ok(r);
  const before = JSON.stringify(g);
  assert.match(
    briefAdvice(g, p, { ...r, initial: g.cash + 100 }),
    /100万円追加/,
  );
  assert.match(
    briefAdvice(g, p, {
      ...r,
      initial: 0,
      spec: { ...r.spec, q: p.performance - 1 },
    }),
    /目標性能/,
  );
  assert.match(
    briefAdvice(g, p, {
      ...r,
      initial: 0,
      spec: { ...r.spec, q: p.performance },
      breakEven: undefined,
    }),
    /損益分岐/,
  );
  assert.equal(JSON.stringify(g), before);
});
test("NPC部分採算は既存7週不足の条件、先行投資と実需・契約の保護、旧セーブに対応", () => {
  const loss = Array.from({ length: 13 }, () => ({ gross: 5 }));
  assert.deepEqual(observedProductProfit(loss, 6, false, false), {
    gross: 65,
    partial: -13,
    lossWeeks: 13,
    weak: true,
  });
  assert.equal(observedProductProfit(loss, 6, true, false).weak, false);
  assert.equal(observedProductProfit(loss, 6, false, true).weak, false);
  assert.equal(
    observedProductProfit(loss.slice(0, 7), 6, false, false).weak,
    false,
  );
  assert.equal(
    observedProductProfit(
      [...loss.slice(0, 6), ...Array.from({ length: 7 }, () => ({ gross: 6 }))],
      6,
      false,
      false,
    ).weak,
    false,
  );
  assert.equal(profitMaturity({ own: true, launched: 14 }, 26), "先行投資");
  assert.equal(profitMaturity({ own: true, launched: 13 }, 26), "既存事業");
  assert.equal(profitMaturity({ own: true }, 26), "既存事業");
});
