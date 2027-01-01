import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer, preview } from "vite";
import { world, advance } from "../src/engine/index.ts";
const g = world("投資分析画面検証", 42, "investment-ui", { companies: 20 });
for (let i = 0; i < 14; i++) advance(g);
const ids = g.economy.exchange.flatMap((x, i) =>
  x.listed && i < g.companies.length && g.economy.firms[i].book.failed == null
    ? [i]
    : [],
);
assert.ok(ids.length >= 4);
const selected = ids.slice(0, 4);
for (const [i, id] of selected.entries()) {
  const x = g.economy.exchange[id],
    field = i === 3 ? "化学" : "情報機器";
  x.publicSegments = [
    {
      first: 1,
      last: 13,
      published: 13,
      sales: 100,
      lines: [{ category: field, field, wholesaleOwn: 100 }],
    },
  ];
}
const [a, b, c, d] = selected;
g.economy.firms[a].business.management ??= {};
g.economy.firms[a].business.management.specialty = "非公開専業コードXYZ";
g.economy.sectorIndex = {
  lastWeek: g.week - 1,
  adopted: {
    ["firm:" + a]: "情報機器",
    ["firm:" + b]: "情報機器",
    ["firm:" + c]: "情報機器",
    ["firm:" + d]: "化学",
  },
  sectors: {
    情報機器: {
      series: 1,
      divisor: 1,
      points: [
        { week: g.week - 2, value: 100, listed: 3, series: 1 },
        { week: g.week - 1, value: 108, listed: 3, series: 1 },
      ],
    },
  },
};
const built = process.env.BUILT === "1";
const server = built
  ? await preview({
      base: "/FIRM/",
      preview: { host: "127.0.0.1", port: 5265 },
    })
  : await createServer({ server: { host: "127.0.0.1", port: 5265 } });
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
const p = await browser.newPage({ viewport: { width: 1180, height: 750 } });
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
const click = (s, root = p) =>
  root.getByRole("button", { name: s, exact: true }).first().click();
const content = p.locator('.content[data-page="8"]');
async function desktop(label) {
  const r = await content.evaluate((el) => ({
    outside: el.scrollHeight - el.clientHeight,
    body: document.body.scrollHeight - innerHeight,
    cap:
      el.querySelector(".capitalViewport").scrollHeight -
      el.querySelector(".capitalViewport").clientHeight,
  }));
  assert.ok(
    r.outside <= 1 && r.body <= 1 && r.cap <= 1,
    label + JSON.stringify(r),
  );
}
try {
  await p.goto(server.resolvedUrls.local[0]);
  await p.evaluate(
    ([id, json]) => localStorage.setItem("firm:" + id, json),
    [g.id, JSON.stringify(g)],
  );
  await click("ロードゲーム");
  await p.locator("dialog .saveList section button").first().click();
  await click("企業・IPO");
  await click("株式市場");
  await click("上場銘柄");
  const dir = content.locator(".capitalMarketData");
  await desktop("スクリーナー");
  await dir.getByLabel("業界の大カテゴリ").selectOption("情報機器");
  assert.match(await dir.innerText(), /情報機器/);
  const query = dir.getByRole("searchbox", { name: "銘柄を検索" });
  await query.fill(g.companies[a].name);
  assert.match(await dir.innerText(), /1 件/);
  await click("業績", dir);
  assert.match(await dir.innerText(), /実績売上/);
  await click("評価", dir);
  assert.match(await dir.innerText(), /予想PER/);
  await click("絞り込みリセット", dir);
  assert.equal(await query.inputValue(), "");
  await click("自社株のみ", dir);
  assert.equal(
    await dir
      .getByRole("button", { name: "自社株のみ" })
      .getAttribute("aria-pressed"),
    "true",
  );
  await click("絞り込みリセット", dir);
  await click("株価・取引", dir);
  await dir.getByRole("button", { name: /^業態/ }).first().click();
  const modal = p.locator("dialog[open]");
  assert.match(await modal.innerText(), /並べ替え・絞り込み/);
  await click("降順", modal);
  await click("絞り込みリセット", dir);
  await query.fill(g.companies[a].name);
  await click(g.companies[a].name, dir);
  await click("株主構成");
  await click("株価推移");
  await click("買付");
  assert.match(await p.locator("dialog[open]").innerText(), /買付/);
  await p.keyboard.press("Escape");
  await click("株式市場");
  await click("上場銘柄");
  await click("絞り込みリセット", dir);
  await click("企業情報");
  const cq = dir.getByRole("searchbox", { name: "企業を検索" });
  await cq.fill("非公開専業コードXYZ");
  assert.match(await dir.innerText(), /0 件/);
  await click("絞り込みリセット", dir);
  await click("株価指数");
  await click("業界指数");
  await p.getByLabel("業界指数の業界").selectOption("情報機器");
  assert.match(await content.innerText(), /取引可能 3社/);
  assert.match(await content.innerText(), /108/);
  await click("同期間比較");
  assert.match(await content.innerText(), /同期間騰落率/);
  await click("構成銘柄");
  assert.match(await content.innerText(), new RegExp(g.companies[a].name));
  await desktop("業界指数構成");
  await p.getByLabel("業界指数の業界").selectOption("化学");
  assert.match(await content.innerText(), /指数算出停止/);
  await p.setViewportSize({ width: 390, height: 844 });
  await click("構成銘柄");
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await click(g.companies[d].name, content.locator(".sectorIndexView"));
  await click("株価推移");
  await click("株式市場");
  await click("上場銘柄");
  await click("評価");
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  const scroll = dir.locator(".scroll").first();
  await scroll.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  assert.ok(
    await scroll.evaluate((el) => el.scrollLeft > 0),
    "横スクロール先へ到達",
  );
  if (process.env.QA_SHOTS)
    await p.screenshot({ path: "/tmp/firm-investment-screener-mobile.png" });
  assert.deepEqual(errors, []);
  console.log("investment screener and sector index desktop/mobile OK");
} finally {
  await browser.close();
  await server.close();
}
