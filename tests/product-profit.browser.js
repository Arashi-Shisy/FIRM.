import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview, createServer } from "vite";
import { world, execute } from "../src/engine/index.ts";
import { A } from "../src/engine/accounting.ts";
import {
  appendProfitWeek,
  newProductProfitBook,
  reconcileProfit,
} from "../src/engine/productProfit.ts";
const g = world("製品採算検証", 42, "profit-browser", { companies: 20 });
const dev = { role: 0, item: 5, name: "NAGI 採算テスト" };
for (let i = 0; i < 20 && !dev.done; i++) execute(g, dev, 90, [0]);
assert.ok(dev.done);
const sku = g.items.length - 1;
g.week = 56;
const history = newProductProfitBook(53);
const ledger = Array(A.Count).fill(0);
ledger[A.Sales] = -150;
ledger[A.Cost] = 70;
ledger[A.Wages] = 30;
ledger[A.Research] = 10;
appendProfitWeek(
  history,
  reconcileProfit(
    ledger,
    {
      ["item:" + sku]: { sales: 150, cost: 70, wages: 20 },
      "project:1": { research: 10 },
    },
    53,
  ),
);
appendProfitWeek(history, {
  ...reconcileProfit(
    ledger,
    {
      ["item:" + sku]: { sales: 150, cost: 70, wages: 20 },
      "archived:1": { wages: 3 },
    },
    55,
  ),
  flows: {
    ["item:" + sku]: {
      retailQty: 3,
      retailSales: 150,
      retailCost: 70,
      producedQty: 4,
      materialInputCost: 30,
    },
  },
});
g.productProfit = {
  owner: "home",
  history,
  nextProject: 2,
  projects: {
    1: {
      id: 1,
      label: "検証中止案件",
      categoryItem: 5,
      started: 53,
      status: "closed",
      closed: 54,
      priorWork: true,
    },
  },
  archived: { 1: { label: "移管検証品", priorSku: 900, week: 54 } },
};
const old = structuredClone(g);
old.id = "old-profit-browser";
delete old.productProfit;
const built = process.env.BUILT === "1";
const server = built
  ? await preview({
      base: "/FIRM/",
      preview: { host: "127.0.0.1", port: 5251 },
    })
  : await createServer({ server: { host: "127.0.0.1", port: 5251 } });
if (!built) await server.listen();
const browser = await chromium.launch(
  process.env.FIRM_BROWSER_EXECUTABLE
    ? {
        executablePath: process.env.FIRM_BROWSER_EXECUTABLE,
        args: ["--no-sandbox", "--disable-gpu"],
      }
    : process.platform === "win32"
      ? { channel: "msedge" }
      : {},
);
const errors = [];
async function open(state) {
  const p = await browser.newPage({ viewport: { width: 1180, height: 750 } });
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(server.resolvedUrls.local[0]);
  await p.evaluate(
    ([id, json]) => localStorage.setItem("firm:" + id, json),
    [state.id, JSON.stringify(state)],
  );
  await p.getByRole("button", { name: "ロードゲーム", exact: true }).click();
  await p.locator("dialog .saveList section button").first().click();
  await p
    .getByRole("button", { name: "製品・在庫", exact: true })
    .first()
    .click();
  return p;
}
const button = (p, name) =>
  p.getByRole("button", { name, exact: true }).first();
try {
  const p = await open(g);
  await button(p, "製品別採算").click();
  const content = p.locator(".content");
  assert.match(await content.innerText(), /実測 2\/13 週/);
  assert.match(await content.innerText(), /数量・経路観測 1\/2 週/);
  assert.match(await content.innerText(), /全社営業利益/);
  assert.match(await content.innerText(), /検証中止案件/);
  assert.match(await content.innerText(), /移管検証品/);
  await button(p, "1週").click();
  assert.match(await content.innerText(), /実測 1\/1 週/);
  await button(p, "費用内訳").click();
  assert.match(await content.innerText(), /減価償却/);
  await button(p, "累計").click();
  assert.match(await content.innerText(), /資金の回収額ではありません/);
  await button(p, "NAGI 採算テスト").click();
  let d = p.locator("dialog[open]");
  assert.match(await d.innerText(), /実数量・販売経路/);
  assert.match(await d.locator(".adviceDecision").first().innerText(), /保留/);
  assert.match(await d.innerText(), /3 個/);
  assert.match(await d.innerText(), /原材料・部品としての払出簿価/);
  await button(d, "品目詳細へ").click();
  d = p.locator("dialog[open]");
  await button(d, "採算").click();
  assert.match(await d.innerText(), /帰属人件費/);
  await p.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await button(d, "市場・販路").click();
  await button(d, "採算").click();
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await p.keyboard.press("Escape");
  await button(p, "製品・在庫一覧").click();
  await button(p, "自社製品").click();
  await button(p, "NAGI 採算テスト").click();
  await button(p.locator("dialog[open]"), "採算").click();
  await p.getByRole("button", { name: /の市場分析へ/ }).click();
  await p.getByRole("button", { name: "競合・シェア", exact: true }).click();
  const external = g.economy.markets[5].products.find(
    (x) => x.ref && x.ref.company !== g.companies.length,
  );
  assert.ok(external, "競合製品の検証対象");
  await p
    .locator(".content button.entity")
    .filter({ hasText: external.name })
    .first()
    .click();
  assert.ok(await p.locator("dialog[open]").getByText(external.name, { exact: false }).first().isVisible());
  assert.equal(
    await p
      .locator("dialog[open]")
      .getByRole("button", { name: "採算", exact: true })
      .count(),
    0,
  );
  await p.keyboard.press("Escape");
  const q = await open(old);
  await button(q, "製品別採算").click();
  assert.match(
    await q.locator(".content").innerText(),
    /選択期間の実測記録なし/,
  );
  await q.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await q.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  assert.deepEqual(errors, []);
  console.log("product profit PC/mobile/legacy/private UI OK");
} finally {
  await browser.close();
  await server.close();
}
