import { ipoReference } from "../src/engine/stocks.ts";
import { sizeLabels } from "../src/engine/companySize.ts";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview, createServer } from "vite";
import { world, apply, advance } from "../src/engine/index.ts";
import { openBook, A, post } from "../src/engine/accounting.ts";

let g = world("市場検証", 7, undefined, { companies: 20 });
for (let i = 0; i < 5; i++) g = apply(g, { type: "hire", id: i });
g.book = openBook(1000, 0, 0, 0, 500);
post(g.book, A.Cash, A.Sales, 500);
for (let i = 0; i < 13; i++) advance(g);
// A listed legacy issuer has a public report but no saved forecasts.
const legacy = g.economy.exchange.findIndex((x, i) => i > 0 && x.listed);
assert.ok(legacy > 0);
delete g.economy.exchange[legacy].outlook;
g.economy.exchange[0].irWeeks = [10, 12];
g.economy.exchange[0].ir = { week: 12, message: "設備投資 260万円", impact: 1 };
const built = process.env.BUILT === "1";
const server = built
  ? await preview({
      base: "/FIRM/",
      preview: { host: "127.0.0.1", port: 5192 },
    })
  : await createServer({ server: { host: "127.0.0.1", port: 5192 } });
if (!built) await server.listen();
const browser = await chromium.launch(
  process.platform === "win32" ? { channel: "msedge" } : {},
);
try {
  const p = await browser.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(6000);
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  await p.goto(server.resolvedUrls.local[0]);
  await p.evaluate(
    ([id, json]) => localStorage.setItem("firm:" + id, json),
    [g.id, JSON.stringify(g)],
  );
  await click("ロードゲーム");
  await p.locator("dialog .saveList section button").first().click();
  await click("企業・IPO");
  await p.getByText("株価指数（時価総額加重）", { exact: true }).waitFor();
  const indexChart = p.locator(".stockIndexChart");
  assert.match(await indexChart.innerText(), /前週比/);
  await indexChart.getByText("指数チャート・期間選択", { exact: true }).click();
  await indexChart.getByRole("button", { name: "1年", exact: true }).click();
  assert.equal(
    await indexChart
      .getByRole("button", { name: "1年", exact: true })
      .getAttribute("aria-pressed"),
    "true",
  );
  await indexChart.getByRole("button", { name: "全期間", exact: true }).click();
  await indexChart.locator("svg").first().waitFor();
  await indexChart.getByText("指数チャート・期間選択", { exact: true }).click();
  const privateId = g.economy.exchange.findIndex(
    (x, i) =>
      i < g.companies.length &&
      !x.listed &&
      ipoReference(g, i) * 1.3 < g.cash * 0.55,
  );
  assert.ok(privateId >= 0);
  await click("投資家");
  await p.getByText("暁投資", { exact: true }).first().click();
  await p
    .getByText(/上場株式/)
    .first()
    .waitFor();
  await click("企業情報");
  await p.getByRole("button", { name: "規模▾", exact: true }).waitFor();
  await p
    .getByRole("searchbox", { name: "企業を検索" })
    .fill(g.companies[privateId].name);
  const companySize =
    sizeLabels[g.economy.firms[privateId].business.sizeReview.tier];
  await p.getByText(companySize, { exact: true }).first().waitFor();
  await click("規模▾");
  await p.getByLabel("含む文字").fill(companySize);
  await click("適用");
  await p.getByRole("button", { name: "規模◆", exact: true }).waitFor();
  if (process.env.QA_SHOTS)
    await p.screenshot({ path: "/tmp/firm-company-size-desktop.png" });
  await click(g.companies[privateId].name);
  await p
    .locator("#security")
    .getByText("公開市場の株価・出来高・売買はありません。", { exact: false })
    .waitFor();
  assert.equal(
    await p
      .locator("#security")
      .getByRole("button", { name: "買付", exact: true })
      .count(),
    0,
  );
  assert.equal(await p.locator("#security .candles").count(), 0);
  assert.equal(
    await p
      .locator("#security")
      .getByRole("button", { name: "業績予想", exact: true })
      .count(),
    0,
  );
  await click("相対交渉を開始");
  await p
    .getByText(/交渉用参考企業価値/)
    .first()
    .waitFor();
  await p.getByLabel("希望取得数（単位）").fill("1");
  await p.getByLabel("最低取得数（単位）").fill("1");
  await click("提示条件で取得");
  await p
    .getByText(/相対交渉で取得/)
    .first()
    .waitFor();
  await click("企業実績");
  await p.getByText("公表済みの決算がありません。", { exact: true }).waitFor();
  await click("企業沿革");
  await p
    .getByText(new RegExp("年創業.*" + companySize))
    .first()
    .waitFor();
  await click("株式市場");
  await click("上場銘柄");
  await click(g.companies[legacy].name);
  await click("銘柄分析");
  await click("業績予想");
  await p.getByText(/新規の四半期決算公表後/).waitFor();
  await click("株式市場");
  await click("上場銘柄");
  await click(g.companies[0].name);
  await click("銘柄分析");
  // Verify the current shared period selector by changing from a quarter to a year.
  await click("1年");
  assert.equal(
    await p
      .getByRole("button", { name: "1年", exact: true })
      .first()
      .getAttribute("aria-pressed"),
    "true",
  );
  await p.locator(".candles svg").waitFor();
  assert.equal(
    (await p.locator(".candles svg").textContent()).match(/IR発信/g)?.length,
    2,
  );
  await click("業績予想");
  await p.getByText(/市場予想更新.*分析/).waitFor();
  await p
    .getByText(/予想PER/)
    .first()
    .waitFor();
  await click("予想推移");
  await p.getByRole("img", { name: "同一年度の業績予想推移" }).waitFor();
  await click("決算サプライズ・信頼度");
  await p.getByText(/IR信頼度：未評価/).waitFor();
  await click("株価推移");
  async function execute(label, n) {
    await click(label);
    await p.fill("dialog [name=quantity]", String(n));
    await p.getByText("実行後", { exact: true }).waitFor();
    if (label === "IPOを実行")
      assert.ok(Number(await p.inputValue("dialog [name=issuePrice]")) > 0);
    await click("確定する");
    await p.locator("dialog").waitFor({ state: "hidden" });
  }
  await execute("買付", 2);
  await click("株式市場");
  await click("保有資産");
  assert.match(await p.innerText("main"), /取得単価/);
  await click("銘柄分析");
  await execute("売却", 1);
  await click("資本政策");
  await execute("IPOを実行", 6);
  await click("社長室");
  await p.locator(".nagi[data-mood=joy]").waitFor();
  await p.locator(".brief .crest").first().click();
  await p.getByText("在籍メンバー", { exact: true }).waitFor();
  await p.keyboard.press("Escape");
  await click("企業・IPO");
  await click("資本政策");
  await execute("新株発行", 4);
  await execute("自社株買い", 2);
  await execute("自己株式の消却", 2);
  await execute("配当", 1);
  await execute("株式分割", 2);
  await execute("株式併合", 2);
  await click("自社株を分析");
  await p.setViewportSize({ width: 390, height: 844 });
  assert.equal(await p.evaluate(() => document.body.scrollWidth), 390);
  await click("次週へ");
  await p
    .getByText(/第 15 週/)
    .first()
    .waitFor();
  await click("財務・銀行");
  await click("貸借対照表");
  await p.getByText("有価証券", { exact: true }).waitFor();
  await click("開発・広報");
  await click("IR・業績予想");
  await p.getByLabel("売上高 任意試算（万円）").fill("9000");
  await p.getByText(/未公表の社内試算/).waitFor();
  await click("通期試算値に戻す");
  assert.notEqual(
    await p.getByLabel("売上高 任意試算（万円）").inputValue(),
    "9000",
  );
  const net = p.getByLabel("純利益 任意試算（万円）");
  await net.fill("-321");
  await click("公表内容を確認");
  assert.match(await p.locator("dialog[open]").innerText(), /321/);
  await p.keyboard.press("Escape");
  await click("公表内容を確認");
  await click("正式公表する");
  await click("次週へ");
  await p
    .getByText(/第 16 週/)
    .first()
    .waitFor();
  await click("財務・銀行");
  await click("開発・広報");
  await click("IR・業績予想");
  await net.fill("432");
  await click("予想修正を確認");
  await click("正式公表する");
  await p
    .locator(".forecastDraftBody td")
    .filter({ hasText: /432/ })
    .first()
    .waitFor();
  assert.equal(await p.evaluate(() => document.body.scrollWidth), 390);
  await click("次週へ");
  await p
    .getByText(/第 17 週/)
    .first()
    .waitFor();
  await click("企業・IPO");
  await click("資本政策");
  await click("自社株を分析");
  await click("株価推移");
  assert.match(await p.locator(".candles svg").textContent(), /業績予想公表/);
  assert.match(await p.locator(".candles svg").textContent(), /業績予想修正/);
  assert.match(await p.locator(".candles svg").textContent(), /四半期決算/);
  await click("業績予想");
  await p.getByText(/432/).first().waitFor();
  await click("ニュース");
  await click("重要のみ");
  await p.locator(".headline").filter({ hasText: "株式を新規上場" }).waitFor();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
