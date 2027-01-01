import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { createServer, preview } from "vite";
import assert from "node:assert/strict";
const b = await chromium.launch({
  channel: process.platform === "win32" ? "msedge" : undefined,
});
const built = process.env.BUILT === "1";
const server = built
  ? await preview({
      base: "/FIRM/",
      preview: { host: "127.0.0.1", port: 5217 },
    })
  : await createServer({
      server: { host: "127.0.0.1", port: 5218 },
    });
if (!built) await server.listen();
const errors = [];
let p = await b.newPage({ viewport: { width: 1180, height: 750 } });
p.setDefaultTimeout(15000);
p.on("pageerror", (e) => errors.push(e.message));
p.on("console", (m) => {
  if (["error", "warning"].includes(m.type()))
    console.log(m.type(), m.text().slice(0, 180));
});
let click = (t) =>
  p.getByRole("button", { name: t, exact: true }).first().click();
let sel = (n, v) => p.selectOption("[name=" + n + "]", String(v));
try {
  await p.goto(server.resolvedUrls.local[0]);
  await p.waitForSelector(".launch");
  await click("ニューゲーム");
  await p.fill("[name=name]", "テスト産業");
  await click("設立する");
  await p.waitForSelector(".shell", { timeout: 120000 });

  await p.locator(".office .nagi img").first().waitFor({ state: "attached" });
  await p.evaluate(() =>
    Promise.all(
      [...document.querySelectorAll(".office img")].map((i) => i.decode()),
    ),
  );
  const shot = async (name) =>
    p.screenshot({ path: join(tmpdir(), "desk-" + name + ".png") });
  const nav = p.getByRole("navigation", { name: "経営画面" });
  const desk = p.locator(".pageRoot .content");
  const tabs = [
    "人事・採用",
    "組織",
    "製品・在庫",
    "市場情報",
    "財務・銀行",
    "週次報告",
    "サプライチェーン",
    "企業・IPO",
    "ニュース",
    "経営計画室",
  ];
  const switchTo = (name) =>
    nav.getByRole("button", { name, exact: true }).click();
  const checkPage = async (name, width) => {
    await desk.getByRole("heading", { level: 1, name, exact: true }).waitFor();
    assert.equal(
      await nav
        .getByRole("button", { name, exact: true })
        .getAttribute("aria-current"),
      "page",
    );
    assert.equal(await p.locator(".pageRoot .content").count(), 1);
    assert.equal(
      await p.locator("dialog[open], [role=dialog]:visible").count(),
      0,
    );
    assert.equal(await p.evaluate(() => document.body.scrollWidth), width);
    assert.ok(
      await p.evaluate(
        () =>
          document.documentElement.scrollHeight <= innerHeight &&
          document.body.scrollHeight <= innerHeight,
      ),
      name + ": document must not scroll vertically",
    );
    assert.ok(
      await desk.evaluate(
        (el) => el.getBoundingClientRect().bottom <= innerHeight + 1,
      ),
      name + ": workspace must fit the viewport",
    );
    const bounds = await p.evaluate(() => {
      const menu = document.querySelector('nav[aria-label="経営画面"]');
      const active = menu.querySelector('[aria-current="page"]');
      const bar = menu.getBoundingClientRect();
      const tab = active.getBoundingClientRect();
      const content = document
        .querySelector(".pageRoot")
        .getBoundingClientRect();
      return {
        top: bar.top,
        bottom: bar.bottom,
        width: bar.width,
        contentWidth: content.width,
        contentTop: content.top,
        tabLeft: tab.left,
        tabRight: tab.right,
        barLeft: bar.left,
        barRight: bar.right,
      };
    });
    assert.ok(bounds.top >= 40 && bounds.bottom <= 100);
    assert.equal(bounds.width, width);
    assert.equal(bounds.contentWidth, width);
    assert.ok(bounds.contentTop >= bounds.bottom);
    assert.ok(
      bounds.tabLeft >= bounds.barLeft - 1 &&
        bounds.tabRight <= bounds.barRight + 1,
    );
  };
  for (const width of [1300, 390]) {
    await p.setViewportSize({ width, height: 820 });
    await switchTo("社長室");
    await checkPage("社長室", width);
    await shot(width);
    assert.equal(await nav.getByRole("button").count(), tabs.length + 1);
    await p.getByRole("button", { name: "手動セーブ", exact: true }).waitFor();
    await p.getByRole("button", { name: "タイトルへ", exact: true }).waitFor();
    // The common horizontal tab row is the only global navigation menu.
    for (const [i, name] of tabs.entries()) {
      await switchTo(name);
      await checkPage(name, width);
      await p.locator(".pageRoot > .guide .speech").waitFor();
      if (i === 0) {
        await desk.getByText("採用・経歴", { exact: true }).click();
        await shot("hire" + width);
        await desk.locator("tbody button.entity").first().click();
        await p.locator("dialog .speech").waitFor();
        await shot("profile" + width);
        const dialog = p.locator("dialog[open]");
        const bounds = await dialog.boundingBox();
        await dialog
          .getByRole("button", { name: "経歴・功績", exact: true })
          .click();
        const careerBounds = await dialog.boundingBox();
        assert.equal(careerBounds.height, bounds.height);
        assert.equal(careerBounds.y, bounds.y);
        assert.ok(
          bounds.y >= 0 && bounds.y + bounds.height <= p.viewportSize().height,
        );
        await p.keyboard.press("Escape");
        await checkPage(name, width);
        await desk
          .getByRole("button", { name: "雇用", exact: true })
          .first()
          .click();
      }
      if (i === 2) {
        await desk.getByRole("button", { name: "全品目", exact: true }).click();
        await desk.locator("tbody button.entity").first().click();
        const dialog = p.locator("dialog[open]");
        await dialog
          .getByRole("button", { name: "原価・材料", exact: true })
          .waitFor();
        const initial = await dialog.boundingBox();
        for (const name of [
          "市場・販路",
          "原価・材料",
          "担当",
          "仕入先",
          "卸売先",
          "概要",
        ]) {
          await dialog.getByRole("button", { name, exact: true }).click();
          assert.deepEqual(
            await dialog.boundingBox(),
            initial,
            name + ": stable modal bounds",
          );
        }
        await shot("product" + width);
        await p.keyboard.press("Escape");
        await checkPage(name, width);
      }
      if (i === 4) {
        await desk.getByText("銀行・設備", { exact: true }).click();
        await click("借り入れる");
        await p.fill("[name=amount]", "100");
        assert.match(await p.innerText("dialog .speech"), /週の利息/);
        await click("確定");
        await checkPage(name, width);
      }
      if (i === 6) {
        await click("最大化");
        assert.equal(await p.locator(".pageRoot > .guide:visible").count(), 0);
        // The width setting persists when changing tabs, without losing the current screen.
        await switchTo("財務・銀行");
        await checkPage("財務・銀行", width);
        await desk.getByText("銀行・設備", { exact: true }).waitFor();
        assert.equal(
          await desk
            .getByRole("button", { name: "銀行・設備", exact: true })
            .getAttribute("class"),
          "on",
        );
        await switchTo(name);
        await checkPage(name, width);
        await click("凪の助言を表示");
        await desk.getByText("契約一覧", { exact: true }).first().click();
        await checkPage("市場情報", width);
        await desk.getByText("継続契約・商談", { exact: true }).waitFor();
        await switchTo(name);
        await desk.locator(".chain").waitFor();
      }
    }
    await switchTo("社長室");
    await checkPage("社長室", width);
    await desk.locator(".office .nagi").waitFor();
    await desk
      .getByRole("button", { name: "ニュース一覧", exact: true })
      .click();
    await checkPage("ニュース", width);
  }
  assert.deepEqual(errors, []);
  console.log("desk OK");
} finally {
  await b.close();
  await server.close();
}
