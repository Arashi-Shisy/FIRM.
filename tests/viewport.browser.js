import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { createServer, preview } from "vite";

const browser = await chromium.launch({
  channel: process.platform === "win32" ? "msedge" : undefined,
});
const built = process.env.BUILT === "1";
const server = built
  ? await preview({
      base: "/FIRM/",
      preview: { host: "127.0.0.1", port: 5237 },
    })
  : await createServer({ server: { host: "127.0.0.1", port: 5238 } });
if (!built) await server.listen();
const page = await browser.newPage({ viewport: { width: 1180, height: 750 } });
page.setDefaultTimeout(15000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const content = page.locator(".content");
async function click(name, scope = content) {
  const b = scope
    .getByRole("button", { name, exact: true })
    .filter({ visible: true })
    .first();
  await b.click();
}
async function check(name) {
  const bounds = await content.evaluate((el) => {
    const viewport = el.querySelector(".viewportWork");
    const measure = (e) => [e.scrollHeight, e.clientHeight];
    const hidden = [...viewport.querySelectorAll("*")]
      .filter((child) => {
        if (
          !child.getClientRects().length ||
          child.closest("[hidden]") ||
          child.closest("dialog")
        )
          return false;
        const style = getComputedStyle(child);
        return (
          style.overflowY === "hidden" &&
          child.scrollHeight > child.clientHeight + 2 &&
          child.clientHeight > 0
        );
      })
      .map((e) => [e.className, e.tagName, ...measure(e)]);
    return { page: measure(el), work: measure(viewport), hidden };
  });
  const label = page.viewportSize().width + " " + name;
  if (page.viewportSize().width > 720)
    assert.ok(
      bounds.page[0] <= bounds.page[1] + 1,
      label + ": page " + JSON.stringify(bounds),
    );
  else {
    assert.equal(
      await content.evaluate((e) => getComputedStyle(e).overflowY),
      "auto",
      label,
    );
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollHeight <=
          document.documentElement.clientHeight + 1,
      ),
      label + ": window must stay fixed",
    );
  }
  assert.ok(
    bounds.work[0] <= bounds.work[1] + 1,
    label + ": workspace " + JSON.stringify(bounds),
  );
  if (bounds.hidden.length)
    console.log("nested", label, JSON.stringify(bounds.hidden));
  if (process.env.QA_SHOTS)
    await page.screenshot({
      path: join(
        tmpdir(),
        "viewport-" + page.viewportSize().width + "-" + name + ".png",
      ),
    });
}
async function optional(name) {
  const x = content
    .getByRole("button", { name, exact: true })
    .filter({ visible: true })
    .first();
  if (await x.count()) {
    await x.click();
    await check(name);
  }
}
try {
  await page.goto(server.resolvedUrls.local[0]);
  await page.getByRole("button", { name: "ニューゲーム", exact: true }).click();
  await page.fill("[name=name]", "表示検証");
  await page.getByRole("button", { name: "設立する", exact: true }).click();
  await page
    .getByRole("button", { name: "次週へ", exact: true })
    .click({ timeout: 120000 });
  await page
    .getByRole("button", { name: "次週へ", exact: true })
    .waitFor({ state: "visible" });
  const nav = page.getByRole("navigation", { name: "経営画面" });
  for (const [width, height] of [
    [1180, 750],
    [1366, 900],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await click("市場情報", nav);
    await click("市場分析");
    await check("市場分析");
    await page
      .getByText(/店頭需給.*供給メーカー/)
      .first()
      .waitFor({ state: "attached" });
    await optional("推移グラフ");
    await optional("需給指標");
    for (const name of ["競合・シェア", "購買層", "企業間取引"])
      await optional(name);
    await click("取引先一覧");
    await check("取引先一覧");
    await click("仕入先");
    await check("仕入先");
    await page
      .getByRole("group", { name: "仕入先" })
      .getByLabel("仕入先を検索")
      .fill("不存在");
    await page
      .getByRole("group", { name: "仕入先" })
      .getByRole("button", { name: "絞り込みリセット" })
      .click();
    await click("卸売先");
    await check("卸売先");
    await click("経済・IR");
    for (const name of ["企業価格係数", "株式概況", "開発・広報", "IR履歴"]) {
      await click(name);
      await check("経済-" + name);
    }
    await click("契約一覧");
    await check("契約一覧");
    await click("財務・銀行", nav);
    await click("財務分析");
    await check("財務分析");
    for (const name of [
      "損益計算書",
      "貸借対照表",
      "キャッシュフロー",
      "経営指標",
      "推移",
      "比較設定",
      "明細",
    ])
      await optional(name);
    await click("試算の内訳・前提");
    await page
      .getByRole("dialog")
      .getByText(/確定分の回収/)
      .waitFor();
    await page.keyboard.press("Escape");
    await click("銀行・設備");
    for (const name of [
      "銀行",
      "資金計画",
      "設備・店舗",
      "保有設備",
      "新規取得",
    ]) {
      await click(name);
      await check(name);
    }
    await click("資金繰り");
    await check("資金繰り");
    await click("開発・広報");
    for (const name of [
      "技術資産",
      "分野別",
      "製品カテゴリ別",
      "広報活動の比較",
      "広報・企業評価の推移",
      "IR・業績予想",
    ]) {
      await click(name);
      await check("財務-" + name);
    }
    await click("企業・IPO", nav);
    await click("株式市場");
    for (const name of [
      "上場銘柄",
      "保有資産",
      "企業情報",
      "投資家",
      "投資家一覧",
      "保有銘柄",
    ]) {
      await optional(name);
    }
    await click("資本政策");
    await check("資本政策");
    await click("銘柄分析");
    await check("銘柄分析");
    for (const name of [
      "株価推移",
      "株主構成",
      "資本関係・買収",
      "適時開示",
      "業績予想",
      "予想推移",
      "決算サプライズ・信頼度",
    ])
      await optional(name);
    await click("企業実績");
    await check("企業実績");
    await click("販売・取引");
    await click("取引履歴");
    const history = content.getByRole("heading", {
      name: /取引履歴（直近13週/,
    });
    await history.waitFor();
    const selectedCompanyHistory = await history.innerText();
    await check("取引履歴");
    await click("社長室", nav);
    await click("企業・IPO", nav);
    assert.equal(await history.innerText(), selectedCompanyHistory);
    await check("取引履歴-復帰");
    await click("グループ経営");
    await check("グループ経営");
  }
  // A small phone with the guide visible must allow the *whole content pane*
  // to scroll, including the filters. Tables cannot collapse into a tiny viewport.
  for (const [width, height] of [
    [390, 700],
    [360, 640],
  ]) {
    await page.setViewportSize({ width, height });
    await click("市場情報", nav);
    await click("市場分析");
    for (const name of ["競合・シェア", "購買層", "企業間取引"]) {
      await click(name);
      const list = content.locator(".marketList:visible");
      const table = list.locator("table").first();
      await table.waitFor({ state: "attached" });
      await content.evaluate((e) => e.scrollTo(0, 0));
      const size = await content.evaluate((e) => ({
        h: e.clientHeight,
        scroll: e.scrollHeight,
      }));
      const bounds = await table.evaluate((e) => ({
        h: e.getBoundingClientRect().height,
        parent: e.parentElement.clientHeight,
        full: e.parentElement.scrollHeight,
      }));
      assert.ok(
        bounds.h > 0 && bounds.parent >= bounds.h - 2,
        `${width} ${name}: table clipped ${JSON.stringify(bounds)}`,
      );
      const rect = await content.boundingBox();
      await page.mouse.move(
        rect.x + rect.width / 2,
        rect.y + Math.min(rect.height / 2, 100),
      );
      await page.mouse.wheel(0, 5000);
      if (size.scroll > size.h + 2) {
        await page.waitForFunction(
          () => document.querySelector(".content")?.scrollTop > 0,
        );
        assert.ok(
          await content.evaluate((e) => e.scrollTop > 0),
          `${width} ${name}: content cannot scroll`,
        );
      }
      const reach = await content.evaluate((e) => {
        const last =
          e.querySelector(".marketList table tbody tr:last-child") ??
          e.querySelector(".marketList table");
        return last
          ? last.getBoundingClientRect().bottom <=
              e.getBoundingClientRect().bottom + 3
          : false;
      });
      assert.ok(reach, `${width} ${name}: bottom not reachable after wheel`);
      await content.evaluate((e) => e.scrollTo(0, 0));
    }
  }
  assert.deepEqual(errors, []);
  console.log("viewport OK");
} finally {
  await browser.close();
  await server.close();
}
