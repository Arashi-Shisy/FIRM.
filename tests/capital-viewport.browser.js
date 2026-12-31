import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "vite";
import { world, advance } from "../src/engine/index.ts";

// Use a played, publicly reporting world so charts and shareholder lists actually render.
const g = world("企業画面検証", 42, undefined, { companies: 20 });
for (let i = 0; i < 14; i++) advance(g);
const listed = g.companies.findIndex((_, i) => g.economy.exchange[i].listed);
assert.ok(listed >= 0);
const server = await createServer({
  server: { host: "127.0.0.1", port: 5239 },
});
await server.listen();
const browser = await chromium.launch(
  process.platform === "win32" ? { channel: "msedge" } : {},
);
const p = await browser.newPage();
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
const click = (label) =>
  p.getByRole("button", { name: label, exact: true }).first().click();
const inspect = async (label) => {
  const view = await p.locator('.content[data-page="8"]').evaluate((el) => ({
    over: el.scrollHeight - el.clientHeight,
    body: document.body.scrollHeight - innerHeight,
    cap:
      el.querySelector(".capitalViewport").scrollHeight -
      el.querySelector(".capitalViewport").clientHeight,
    visibleScrolls: [
      ...el.querySelectorAll(
        ".capitalList > .scroll, .capitalList > section > .scroll",
      ),
    ]
      .filter((n) => n.getBoundingClientRect().width > 0)
      .map((n) => n.clientHeight),
  }));
  console.log(p.viewportSize(), label, view);
  assert.ok(
    view.over <= 1 && view.body <= 1 && view.cap <= 1,
    label + ": workspace must not scroll",
  );
  assert.ok(
    view.visibleScrolls.every((h) => h > 20),
    label + ": data table must remain accessible",
  );
};
try {
  await p.goto(server.resolvedUrls.local[0]);
  await p.evaluate(
    ([id, json]) => localStorage.setItem("firm:" + id, json),
    [g.id, JSON.stringify(g)],
  );
  await click("ロードゲーム");
  await p.locator("dialog .saveList section button").first().click();
  await click("企業・IPO");
  for (const [width, height] of [
    [1180, 750],
    [1366, 900],
    [390, 844],
  ]) {
    await p.setViewportSize({ width, height });
    await click("株式市場");
    for (const label of ["上場銘柄", "保有資産", "企業情報", "投資家"]) {
      await click(label);
      await inspect(label);
    }
    await click("投資家一覧");
    await p.locator(".capitalMarketData .scroll button").first().click();
    await inspect("投資家保有銘柄");
    if (process.env.QA_SHOTS)
      await p.screenshot({
        path: "/tmp/firm-capital-holdings-" + width + ".png",
      });
    await click("株価指数");
    await p.locator(".stockIndexChart svg").first().waitFor();
    await inspect("株価指数");
    await p.getByText("指数チャート・期間選択", { exact: true }).click();
    await click("上場銘柄");
    await click(g.companies[listed].name);
    for (const label of [
      "株価推移",
      "株主構成",
      "資本関係・買収",
      "適時開示",
    ]) {
      await click(label);
      await inspect(label);
      if (label === "株価推移" && process.env.QA_SHOTS)
        await p.screenshot({
          path: "/tmp/firm-capital-price-" + width + ".png",
        });
    }
    await click("企業実績");
    for (const label of [
      "公表決算",
      "業績推移",
      "人材・製品",
      "販売・取引",
      "企業沿革",
    ]) {
      await click(label);
      await inspect(label);
    }
    await click("資本政策");
    await inspect("資本政策");
    await click("グループ経営");
    for (const label of [
      "資本関係図",
      "グループ企業一覧",
      "関連会社・その他出資",
      "組織再編",
      "経営指示",
      "グループ財務",
    ]) {
      await click(label);
      await inspect(label);
    }
  }
  assert.deepEqual(errors, []);
  console.log("capital viewport OK");
} finally {
  await browser.close();
  await server.close();
}
