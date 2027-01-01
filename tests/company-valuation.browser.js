import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview, createServer } from "vite";
import { world } from "../src/engine/index.ts";
const g = world("企業価値検証", 7, "valuation-browser", { companies: 20 });
g.week = 105;
const ids = g.economy.exchange
  .flatMap((x, i) => (i < g.companies.length && x.listed ? [i] : []))
  .slice(0, 4);
assert.equal(ids.length, 4);
for (const [n, id] of ids.entries()) {
  const x = g.economy.exchange[id];
  const range = (sales, operating, net) => ({
    median: { sales, operating, net },
    low: { sales, operating, net },
    high: { sales, operating, net },
  });
  x.publicSegments = [
    {
      first: 92,
      last: 104,
      published: 104,
      sales: 400,
      lines: [
        { category: "スマートフォン", field: "情報機器", wholesaleOwn: 400 },
      ],
    },
  ];
  x.outlook = {
    actuals: [],
    consensus: [
      {
        week: 104,
        analysts: 3,
        quarter: { first: 105, last: 117, range: range(500, 100, 55 + n) },
        forward: {
          first: 105,
          last: 156,
          range: range(2000, 400, 220 + n * 20),
        },
      },
    ],
    guidance: [],
    reviews: [],
    surprises: [],
  };
  x.publicFinancials = [];
  for (let i = 0; i < 8; i++) {
    const first = i * 13 + 1,
      last = first + 12,
      published = last;
    const result = { sales: i < 4 ? 300 : 400, operating: 100, net: 50 + n };
    x.outlook.actuals.push({ first, last, published, result });
    x.publicFinancials.push({
      first,
      last,
      published,
      startAssets: 1800,
      endAssets: 2200,
      startEquity: 900,
      endEquity: 1100,
      cash: 600,
      debt: 400,
      depreciation: 10,
      dividend: 10,
      operatingCF: 80,
      equipmentAcquired: 20,
      equipmentSold: 5,
      freeCashFlow: 60,
    });
  }
}
const target = ids[0],
  thin = structuredClone(g);
thin.id = "valuation-thin";
delete thin.economy.exchange[ids[3]].publicSegments;
const legacy = structuredClone(g);
legacy.id = "valuation-legacy";
delete legacy.economy.exchange[target].publicFinancials;
delete legacy.economy.exchange[target].publicSegments;
delete legacy.economy.exchange[target].outlook;
const stopped = structuredClone(g);
stopped.id = "valuation-stopped";
stopped.economy.firms[target].book.failed = 104;
stopped.economy.exchange[target].events.unshift({
  week: 104,
  text: "倒産・売買停止",
});
const built = process.env.BUILT === "1",
  server = built
    ? await preview({
        base: "/FIRM/",
        preview: { host: "127.0.0.1", port: 5199 },
      })
    : await createServer({ server: { host: "127.0.0.1", port: 5199 } });
if (!built) await server.listen();
const browser = await chromium.launch(
  process.platform === "win32" ? { channel: "msedge" } : {},
);
const errors = [];
const click = (p, name) =>
  p.getByRole("button", { name, exact: true }).first().click();
async function open(state, width = 1180) {
  const p = await browser.newPage({ viewport: { width, height: 790 } });
  p.setDefaultTimeout(10000);
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(server.resolvedUrls.local[0]);
  await p.evaluate(
    ([id, json]) => localStorage.setItem("firm:" + id, json),
    [state.id, JSON.stringify(state)],
  );
  await click(p, "ロードゲーム");
  await p.locator("dialog .saveList section button").first().click();
  await click(p, "企業・IPO");
  await click(p, "上場銘柄");
  await click(p, state.companies[target].name);
  await click(p, "銘柄分析");
  await click(p, "企業価値");
  await p.locator(".companyValuation").waitFor();
  return p;
}
async function saved(p, id) {
  return p.evaluate(
    (id) =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open("firm", 1);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result,
            tx = db.transaction("states"),
            store = tx.objectStore("states");
          const keys = store.getAllKeys(),
            values = store.getAll();
          tx.onerror = () => reject(tx.error);
          tx.oncomplete = async () => {
            try {
              const records = await Promise.all(
                keys.result.map(async (key, i) => {
                  const v = values.result[i];
                  if (typeof v === "string") return [key, v];
                  if (v instanceof Blob)
                    return [
                      key,
                      await new Response(
                        v.stream().pipeThrough(new DecompressionStream("gzip")),
                      ).text(),
                    ];
                  throw new Error("保存形式不明");
                }),
              );
              if (!records.some(([key]) => key === id))
                throw new Error("保存なし");
              resolve(
                records.sort((a, b) =>
                  String(a[0]).localeCompare(String(b[0])),
                ),
              );
            } catch (e) {
              reject(e);
            } finally {
              db.close();
            }
          };
        };
      }),
    id,
  );
}
async function assertViewport(p, width) {
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    width,
    "横幅",
  );
  assert.ok(
    await p.evaluate(
      () => document.documentElement.scrollHeight <= innerHeight + 1,
    ),
    "ページ全体の縦スクロールなし",
  );
}
try {
  const p = await open(g),
    v = p.locator(".companyValuation");
  assert.match(await v.innerText(), /公表損益/);
  assert.match(await v.innerText(), /連続52週：通算53〜104週（52週）/);
  assert.match(await v.innerText(), /通算92〜104週（13週）/);
  assert.match(await v.innerText(), /1,600 万円/);
  assert.match(await v.innerText(), /240 万円/);
  await assertViewport(p, 1180);
  await click(p, "同業比較・倍率");
  assert.match(await v.innerText(), /同業界・同業態 3社/);
  assert.match(await v.innerText(), /実績52週PER（参考）/);
  assert.match(await v.innerText(), /公表PBR/);
  assert.match(await v.innerText(), /EV\/EBITDA/);
  await click(p, "予想比較");
  assert.match(await v.innerText(), /通算105〜156週/);
  await click(p, "実績比較");
  assert.match(await v.innerText(), /実績売上高/);
  await click(p, "5年試算");
  const before = await saved(p, g.id),
    week = await p.locator(".weekTotal").innerText(),
    cash = await p.locator(".company-header .cash").innerText();
  const standard = v.getByLabel("利益倍率出口 標準 初期成長率（%）");
  const initial = await standard.inputValue();
  const priceRow = v.getByRole("row").filter({ hasText: "参考株価（円/株）" });
  const prior = await priceRow.innerText();
  await standard.fill("19");
  assert.notEqual(await priceRow.innerText(), prior);
  await click(p, "推奨初期値に戻す");
  assert.equal(await standard.inputValue(), initial);
  assert.equal(await priceRow.innerText(), prior);
  await click(p, "簡易FCF");
  assert.match(await v.innerText(), /利払後/);
  assert.match(await v.innerText(), /公表営業CF 320 万円/);
  const discount = v.getByLabel("簡易FCF 標準 割引率（%）");
  await discount.fill("0");
  assert.match(await v.innerText(), /割引率は正かつ永久成長率/);
  await click(p, "推奨初期値に戻す");
  assert.deepEqual(await saved(p, g.id), before);
  assert.equal(await p.locator(".weekTotal").innerText(), week);
  assert.equal(await p.locator(".company-header .cash").innerText(), cash);
  for (const width of [390, 360]) {
    await p.setViewportSize({ width, height: 844 });
    await assertViewport(p, width);
    const fields = await v
      .locator('input[aria-label*="初期成長率"]')
      .evaluateAll((nodes) =>
        nodes.map((n) => n.getBoundingClientRect().right),
      );
    assert.equal(fields.length, 3);
    assert.ok(
      fields.every((right) => right <= width),
      "強標弱の前提が同時に見える",
    );
    if (process.env.QA_SHOTS)
      await p.screenshot({ path: `/tmp/firm-company-valuation-${width}.png` });
    await v.locator("details summary").click();
    const last = v.locator("article").last();
    await last.scrollIntoViewIfNeeded();
    assert.ok(await last.isVisible());
    const bounds = await last.boundingBox();
    assert.ok(bounds && bounds.y < 844 && bounds.y + bounds.height > 0);
    await v.locator("details summary").click();
    await click(p, "公表業績");
    await v.locator("article").last().scrollIntoViewIfNeeded();
    await assertViewport(p, width);
    await click(p, "5年試算");
  }
  await p.setViewportSize({ width: 1180, height: 790 });
  await click(p, "株価推移");
  await p.locator(".candles svg").waitFor();
  await click(p, "株主構成");
  await p
    .locator("#security h3")
    .filter({ hasText: /株主構成/ })
    .waitFor();
  await click(p, "適時開示");
  await click(p, "業績予想");
  await click(p, "資本関係・買収");
  await click(p, "買付");
  await p.locator("dialog[open]").waitFor();
  await p.keyboard.press("Escape");
  await click(p, "企業価値");
  assert.deepEqual(await saved(p, g.id), before);
  if (process.env.QA_SHOTS)
    await p.screenshot({ path: "/tmp/firm-company-valuation-pc.png" });
  const q = await open(thin, 390);
  await click(q, "同業比較・倍率");
  assert.match(
    await q.locator(".companyValuation").innerText(),
    /同期間の有効な他社3社未満/,
  );
  await assertViewport(q, 390);
  const l = await open(legacy, 360);
  assert.match(
    await l.locator(".companyValuation").innerText(),
    /連続52週：未観測/,
  );
  await click(l, "同業比較・倍率");
  assert.match(
    await l.locator(".companyValuation").innerText(),
    /公表業界を確定できません/,
  );
  await click(l, "5年試算");
  assert.match(await l.locator(".companyValuation").innerText(), /未観測/);
  await assertViewport(l, 360);
  const s = await open(stopped, 390);
  assert.equal(
    await s
      .locator("#security")
      .getByRole("button", { name: "買付", exact: true })
      .count(),
    0,
  );
  await click(s, "同業比較・倍率");
  assert.match(await s.locator(".companyValuation").innerText(), /売買停止/);
  const privateId = g.economy.exchange.findIndex(
    (x, i) => i < g.companies.length && !x.listed,
  );
  assert.ok(privateId >= 0);
  await click(p, "株式市場");
  await click(p, "企業情報");
  await p
    .getByRole("searchbox", { name: "企業を検索" })
    .fill(g.companies[privateId].name);
  await click(p, g.companies[privateId].name);
  await p
    .locator("#security")
    .getByText(/他社の非公開決算は表示しません/)
    .waitFor();
  assert.equal(
    await p
      .locator("#security")
      .getByRole("button", { name: "企業価値", exact: true })
      .count(),
    0,
  );
  assert.equal(
    await p
      .locator("#security")
      .getByRole("button", { name: "買付", exact: true })
      .count(),
    0,
  );
  assert.deepEqual(errors, []);
  console.log(
    "company valuation public/peer 3-2/unknown/scenario/restore/orders PC 390 360 OK",
  );
} finally {
  await browser.close();
  await server.close();
}
