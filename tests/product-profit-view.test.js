import test from "node:test";
import assert from "node:assert/strict";
import { world } from "../src/engine/index.ts";
import { A } from "../src/engine/accounting.ts";
import { firmState } from "../src/engine/business.ts";
import {
  appendProfitWeek,
  newProductProfitBook,
  reconcileProfit,
} from "../src/engine/productProfit.ts";
import {
  canViewProductProfit,
  profitBookFor,
  profitReconciliation,
  profitRows,
  selectedProfitPeriod,
} from "../src/features/productProfitView.ts";
function state(g, owner = "home") {
  const history = newProductProfitBook(53),
    row = Array(A.Count).fill(0);
  row[A.Sales] = -200;
  row[A.Cost] = 80;
  row[A.Wages] = 30;
  appendProfitWeek(
    history,
    reconcileProfit(
      row,
      {
        "item:5": { sales: 100, cost: 50, wages: 10 },
        "project:1": { wages: 5 },
        "archived:1": { sales: 50, cost: 20 },
      },
      53,
    ),
  );
  appendProfitWeek(history, {
    ...reconcileProfit(
      row,
      {
        "item:5": { sales: 80, cost: 30, wages: 10 },
        "project:2": { wages: 6 },
      },
      55,
    ),
    flows: {
      "item:5": { wholesaleQty: 2, wholesaleSales: 80, wholesaleCost: 30 },
      "item:4": { internalUsedQty: 2, internalUsedCost: 20 },
    },
  });
  g.week = 56;
  return {
    owner,
    nextProject: 3,
    history,
    projects: {
      1: {
        id: 1,
        label: "旧研究",
        categoryItem: 5,
        started: 53,
        status: "closed",
        priorWork: true,
        closed: 54,
      },
      2: {
        id: 2,
        label: "継続研究",
        categoryItem: 5,
        started: 55,
        status: "active",
        priorWork: false,
      },
    },
    archived: { 1: { label: "移管済品", priorSku: 100, week: 54 } },
  };
}
test("採算表示は暦週の範囲、観測数、不明値と実測ゼロを区別する", () => {
  const g = world("採算期間", 42, "profit-ui", { companies: 20 });
  g.productProfit = state(g);
  const recent = selectedProfitPeriod(g, 13),
    last = selectedProfitPeriod(g, 1),
    all = selectedProfitPeriod(g, 0);
  assert.equal(recent.coveredWeeks, 2);
  assert.equal(recent.flowWeeks, 1);
  assert.equal(last.coveredWeeks, 1);
  assert.equal(last.last, 55);
  assert.equal(all.entries["item:5"].sales, 180);
  const rows = profitRows(g, last);
  assert.equal(rows.find((r) => r.key === "project:1").amounts, undefined);
  assert.equal(rows.find((r) => r.key === "archived:1").amounts, undefined);
  assert.equal(rows.find((r) => r.key === "item:4").amounts.sales, 0);
  assert.equal(rows.find((r) => r.key === "item:4").flow.internalUsedQty, 2);
  assert.equal(rows.find((r) => r.key === "project:2").kind, "開発中案件");
  assert.equal(rows.find((r) => r.key === "project:1").kind, "中止・終了案件");
  assert.equal(
    profitRows(g, all).find((r) => r.key === "archived:1").kind,
    "移管前アーカイブ",
  );
  const reconciled = profitReconciliation(all);
  assert.equal(reconciled.operating, reconciled.allocated + reconciled.common);
  assert.equal(reconciled.difference, 0);
  assert.equal(reconciled.warning, false);
  g.week = 57;
  assert.equal(selectedProfitPeriod(g, 1), null);
  g.week = 80;
  assert.equal(selectedProfitPeriod(g, 13), null);
  assert.equal(selectedProfitPeriod(g, 0).coveredWeeks, 2);
});
test("旧セーブ・現在の未観測取扱いはゼロ補完せず、無関係品目に採算表示しない", () => {
  const g = world("旧保存", 42, "old-profit-ui", { companies: 20 });
  assert.equal(profitBookFor(g), undefined);
  assert.equal(selectedProfitPeriod(g, 13), null);
  const id = 5;
  g.items[id].qty = 1;
  assert.equal(canViewProductProfit(g, id), true);
  assert.equal(
    profitRows(g, null).find((r) => r.item === id).amounts,
    undefined,
  );
  assert.equal(canViewProductProfit(g, 6), false);
  assert.equal(profitRows(g, null).at(-1).amounts, undefined);
});
test("別法人・自律経営の非公開採算は参照せず、直接経営の実測だけ表示", () => {
  const root = world("法人別", 42, "firm-profit-ui", { companies: 20 });
  root.productProfit = state(root);
  const id = 0,
    b = root.economy.firms[id].business;
  b.productProfit = state(root, "firm:0");
  b.inventory[5] = { ...root.items[5], qty: 3 };
  let view = firmState(root, id);
  view.controlledId = id;
  assert.equal(profitBookFor(view), undefined);
  assert.equal(canViewProductProfit(view, 5), false);
  b.direct = true;
  view = firmState(root, id);
  view.controlledId = id;
  assert.equal(profitBookFor(view).owner, "firm:0");
  assert.equal(canViewProductProfit(view, 5), true);
  view.productProfit = root.productProfit;
  assert.equal(profitBookFor(view), undefined);
  assert.equal(selectedProfitPeriod(view, 0), null);
});
