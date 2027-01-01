import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer, preview } from "vite";
import { world, apply } from "../src/engine/index.ts";
import { A, post } from "../src/engine/accounting.ts";
let g = world("保有ウォッチ", 42, "portfolio-watch-ui", { companies: 20 });
const home = g.companies.length;
const ids = g.economy.exchange.flatMap((x, i) =>
  x.listed && i < home ? [i] : [],
);
assert.ok(ids.length >= 3);
const [a, b, stopped] = ids;
g.companies[a].name = "ウォッチ長名検証テクノロジー株式会社ACME";
// Use actual stock commands for ownership and cost bookkeeping. The sold
// issuer's cumulative realized/dividend values are the historical UI fixture.
g = apply(g, { type: "buy", target: a, qty: 1 });
g = apply(g, { type: "buy", target: b, qty: 1 });
g = apply(g, { type: "sell", target: b, qty: 1 });
g.economy.exchange[b].holders[home].realized = 17;
g.economy.exchange[b].holders[home].income = 9;
// A halted listed stake and a private stake remain separate from market value.
g = apply(g, { type: "buy", target: stopped, qty: 1 });
g.economy.firms[stopped].book.failed = g.week;
const privateId = g.economy.exchange.findIndex(
  (x, i) => i < home && !x.listed && x.founder > 1,
);
assert.ok(privateId >= 0);
const privateStock = g.economy.exchange[privateId];
privateStock.founder -= 1;
privateStock.holders[home] = { qty: 1, cost: 40, realized: 0, income: 0 };
post(g.book, A.Securities, A.Cash, 40);
g.cash = g.book.balance[A.Cash];
const built = process.env.BUILT === "1";
const server = built
  ? await preview({
      base: "/FIRM/",
      preview: { host: "127.0.0.1", port: 5266 },
    })
  : await createServer({ server: { host: "127.0.0.1", port: 5266 } });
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
const page = p.locator('.content[data-page="8"]');
const market = page.locator(".capitalMarketData");
async function load(name = g.name) {
  await click("ロードゲーム");
  await p
    .locator("dialog .saveList section")
    .filter({ hasText: name })
    .getByRole("button")
    .first()
    .click();
  await click("企業・IPO");
  await click("株式市場");
  await click("上場銘柄");
}
try {
  await p.goto(server.resolvedUrls.local[0]);
  await p.evaluate(
    ([id, json]) => localStorage.setItem("firm:" + id, json),
    [g.id, JSON.stringify(g)],
  );
  await load();
  async function saveHashes() {
    return p.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open("firm", 1);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      const records = await new Promise((resolve, reject) => {
        const tx = db.transaction(["states"], "readonly"),
          store = tx.objectStore("states"),
          keys = store.getAllKeys(),
          values = store.getAll();
        tx.oncomplete = () => resolve([keys.result, values.result]);
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      return Promise.all(
        records[0].map(async (key, i) => {
          const value = records[1][i],
            raw =
              typeof value === "string"
                ? new TextEncoder().encode(value)
                : new Uint8Array(await value.arrayBuffer());
          const digest = await crypto.subtle.digest("SHA-256", raw);
          return [
            key,
            [...new Uint8Array(digest)]
              .map((x) => x.toString(16).padStart(2, "0"))
              .join(""),
          ];
        }),
      );
    });
  }
  const before = await saveHashes();
  assert.ok(before.length > 0, "本編IndexedDB保存が実在する");
  await click(g.companies[a].name + " ウォッチ登録", market);
  await click("ウォッチ");
  assert.match(await market.innerText(), new RegExp(g.companies[a].name));
  assert.equal(
    await market
      .getByRole("button", { name: g.companies[a].name + " ウォッチ解除" })
      .getAttribute("aria-pressed"),
    "true",
  );
  const after = await saveHashes();
  assert.deepEqual(
    after,
    before,
    "ウォッチは本編IndexedDB保存のbyteを変更しない",
  );
  await click(g.companies[a].name, market);
  assert.ok(
    await page
      .getByRole("button", { name: g.companies[a].name + " ウォッチ解除" })
      .isVisible(),
  );
  await click("売却");
  assert.match(await p.locator("dialog[open]").innerText(), /売却/);
  await p.keyboard.press("Escape");
  await click("株式市場");
  await click("保有資産");
  assert.match(await market.innerText(), /実現損益/);
  assert.match(await market.innerText(), /17 万円/);
  assert.match(await market.innerText(), /9 万円/);
  assert.match(await market.innerText(), /売却済/);
  assert.match(await market.innerText(), /未上場取得原価 40 万円/);
  assert.match(await market.innerText(), /停止取得原価/);
  await click("売却済も含む");
  assert.equal(
    await market
      .getByRole("button", { name: g.companies[b].name, exact: true })
      .count(),
    0,
  );
  await click("銘柄集中度");
  assert.match(await market.innerText(), /100%/);
  await click("業界集中度");
  assert.match(await market.innerText(), /集中度/);
  const dims = await page.evaluate((el) => ({
    overflow: el.scrollHeight - el.clientHeight,
    body: document.body.scrollHeight - innerHeight,
  }));
  assert.ok(dims.overflow <= 1 && dims.body <= 1, JSON.stringify(dims));
  await p.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await click("ウォッチ");
  await click(g.companies[a].name + " ウォッチ解除", market);
  assert.match(await market.innerText(), /ウォッチ銘柄がありません/);
  await click("上場銘柄");
  await click(g.companies[a].name + " ウォッチ登録", market);
  await p.reload();
  await load();
  await click("ウォッチ");
  assert.match(await market.innerText(), new RegExp(g.companies[a].name));
  await p.setViewportSize({ width: 390, height: 844 });
  await click("評価", market);
  const scroller = market.locator(".scroll").first();
  const sticky = await scroller.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
    const td = el.querySelector("tbody tr td:first-child");
    const box = td.getBoundingClientRect(),
      host = el.getBoundingClientRect();
    return {
      offset: Math.abs(box.left - host.left),
      width: box.width,
      hostWidth: host.width,
      scroll: el.scrollLeft,
      wrap: getComputedStyle(td.querySelector("button")).whiteSpace,
      nameWidth: td.querySelector("button").getBoundingClientRect().width,
      rowHeight: td.getBoundingClientRect().height,
    };
  });
  assert.ok(sticky.scroll > 0 && sticky.offset <= 2, JSON.stringify(sticky));
  assert.ok(sticky.width <= sticky.hostWidth * 0.48, JSON.stringify(sticky));
  assert.equal(sticky.wrap, "normal");
  assert.ok(
    sticky.nameWidth >= 64 && sticky.rowHeight <= 132,
    "長名が1文字ずつ縦に伸びない: " + JSON.stringify(sticky),
  );
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  if (process.env.QA_SHOTS)
    await p.screenshot({ path: "/tmp/firm-portfolio-watch-mobile.png" });
  const other = structuredClone(g);
  other.id = "portfolio-watch-other-world";
  other.name = "別世界ウォッチ分離";
  await p.evaluate(
    ([id, json]) => localStorage.setItem("firm:" + id, json),
    [other.id, JSON.stringify(other)],
  );
  await p.reload();
  await load(other.name);
  await click("ウォッチ");
  assert.match(await market.innerText(), /ウォッチ銘柄がありません/);
  assert.deepEqual(errors, []);
  console.log("portfolio & local watchlist OK");
} finally {
  await browser.close();
  await server.close();
}
