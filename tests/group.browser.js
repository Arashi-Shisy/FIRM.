import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer, preview } from "vite";
import { world, execute } from "../src/engine/index.ts";

const g = world("グループ検証", 7, "group-browser", { companies: 20 });
const home = g.companies.length;
function hold(id, owner, ratio) {
  const x = g.economy.exchange[id];
  Object.assign(x, {
    issued: 100,
    treasury: 0,
    founder: 100 - ratio,
    holders: { [owner]: { qty: ratio, cost: 0, realized: 0, income: 0 } },
    funds: x.funds.map(() => 0),
  });
}
hold(0, home, 60);
hold(1, 0, 100);
hold(2, home, 100);
hold(3, home, 50);
g.economy.exchange[3].listed = false;
// A product with history reproduces the inventory sparkline overflow.
const dev = { role: 0, item: 5, name: "LYNX Notebook", focus: 0 };
while (!dev.done) execute(g, dev, 80, []);
const product = g.items.at(-1);
product.life.rows = Array.from({ length: 10 }, (_, i) => [
  i + 1,
  0,
  2 + i,
  0,
  0,
  0,
  null,
  null,
]);
g.week = 11;
const people = g.people
  .flatMap((p, i) =>
    g.economy.profiles[i].employer == null &&
    g.economy.profiles[i].executive == null &&
    !g.economy.profiles[i].retired
      ? [i]
      : [],
  )
  .slice(0, 3);
for (const id of people) g.people[id].hired = true;
g.units = [
  {
    name: "LYNX製造",
    role: 1,
    ids: people.slice(0, 2),
    task: { role: 1, item: g.items.length - 1, label: "LYNX 生産" },
  },
];
g.economy.groups = [
  { name: "情報機器事業部", division: true, children: [1], manager: people[2] },
  { name: "製造部", division: false, children: [0], manager: null },
];
g.economy.firms[2].business.groups = [
  { name: "承継部署", division: false, children: [0], manager: null },
];

const built = process.env.BUILT === "1";
const server = built
  ? await preview({
      base: "/FIRM/",
      preview: { host: "127.0.0.1", port: 5195 },
    })
  : await createServer({ server: { host: "127.0.0.1", port: 5195 } });
if (!built) await server.listen();
const browser = await chromium.launch(
  process.platform === "win32" ? { channel: "msedge" } : {},
);
try {
  const p = await browser.newPage({ viewport: { width: 1506, height: 938 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(15000);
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
  await click("グループ経営");
  await p.locator(".groupChart").waitFor();
  assert.equal(await p.locator(".groupNode").count(), 3);
  assert.match(
    await p.locator(".groupMetrics").innerText(),
    /子会社（直接・間接）\s*3 社/,
  );
  await p
    .getByRole("button", {
      name: g.companies[0].name + "の子会社を展開",
      exact: true,
    })
    .click();
  assert.equal(await p.locator(".groupNode").count(), 4);
  let indirect = p.locator(".groupNode").filter({
    has: p.getByRole("button", { name: g.companies[1].name, exact: true }),
  });
  assert.match(await indirect.innerText(), /直接 100% · 本社持分 60%/);
  assert.equal(await indirect.getAttribute("data-access"), "supervise");
  assert.equal(
    await p.locator(".groupNode[data-access=directEligible]").count(),
    1,
  );
  if (process.env.QA_SHOTS)
    await p.screenshot({ path: "/tmp/firm-group-desktop.png" });
  await click("グループ企業一覧");
  assert.match(await p.locator("main").innerText(), /連結決算ではありません/);
  await click("関連会社・その他出資");
  assert.match(await p.locator("main").innerText(), /関連会社/);
  assert.match(await p.locator("main").innerText(), /未公表/);
  await click("資本関係図");
  await p
    .locator(".groupChart")
    .getByRole("button", { name: g.companies[2].name, exact: true })
    .click();
  await p.locator("#security").waitFor();
  await click("グループ経営");
  await p.locator(".groupChart").waitFor();
  assert.equal(await p.locator(".groupNode").count(), 4);
  await p.setViewportSize({ width: 390, height: 844 });
  assert.equal(await p.evaluate(() => document.body.scrollWidth), 390);
  if (process.env.QA_SHOTS)
    await p.screenshot({ path: "/tmp/firm-group-mobile.png" });
  await p.setViewportSize({ width: 1506, height: 938 });
  await click("組織再編");
  await p
    .getByRole("textbox", { name: "新会社名", exact: true })
    .fill("NAGIVIA 子会社");
  await p
    .getByRole("checkbox", { name: "情報機器事業部を移管", exact: true })
    .check();
  const source = p.locator('.reorgPane[data-side="source"]'),
    dest = p.locator('.reorgPane[data-side="destination"]');
  assert.match(await dest.innerText(), /NAGIVIA 子会社/);
  assert.match(await dest.innerText(), /LYNX製造/);
  await source
    .getByRole("button", { name: "LYNX製造を展開", exact: true })
    .click();
  await source
    .getByRole("checkbox", {
      name: g.people[people[0]].name + "を移管",
      exact: true,
    })
    .uncheck();
  assert.match(
    await p.locator(".reorgMetrics").innerText(),
    /移管対象\s*2 名・1 ユニット/,
  );
  await click("元会社の残存案");
  assert.match(await source.innerText(), /残存案/);
  assert.match(await source.innerText(), new RegExp(g.people[people[0]].name));
  await click("移管対象を選択");
  await click("資産・契約の候補を見る");
  assert.match(await p.locator(".reorgAssets").innerText(), /LYNX Notebook/);
  await click("詳細を閉じる");
  if (process.env.QA_SHOTS)
    await p.screenshot({ path: "/tmp/reorg-desktop.png" });
  await click("吸収合併");
  assert.equal(await p.getByLabel("移管元企業").locator("option").count(), 1);
  await p.getByLabel("承継部署の承継方法").selectOption(home + ":department:1");
  assert.equal(await dest.getByText("承継部署", { exact: true }).count(), 0);
  assert.match(await dest.innerText(), /製造部/);
  if (process.env.QA_SHOTS)
    await p.screenshot({ path: "/tmp/reorg-absorb.png" });
  await p.setViewportSize({ width: 390, height: 844 });
  await click("移管先の組織案");
  assert.ok(await dest.isVisible());
  assert.equal(await source.isVisible(), false);
  assert.equal(await p.evaluate(() => document.body.scrollWidth), 390);
  if (process.env.QA_SHOTS)
    await p.screenshot({ path: "/tmp/reorg-mobile.png" });
  await click("資本関係図");
  await p.setViewportSize({ width: 1506, height: 938 });
  await p.setViewportSize({ width: 390, height: 844 });
  await click("製品・在庫");
  await p.locator(".strip .spark svg").waitFor();
  async function chartFits() {
    const b = await p.locator(".strip .spark").boundingBox();
    const v = await p.locator(".strip .spark svg").boundingBox();
    assert.ok(
      v.height <= b.height + 1 &&
        v.width <= b.width + 1 &&
        v.y + v.height <= b.y + b.height + 1,
    );
  }
  await chartFits();
  await p.setViewportSize({ width: 1136, height: 750 });
  await chartFits();
  if (process.env.QA_SHOTS)
    await p.screenshot({ path: "/tmp/firm-product-spark.png" });
  await click("企業・IPO");
  await click("グループ経営");
  await click("経営指示");
  await p.getByLabel("指示先").selectOption("2");
  await click("直接経営へ");
  await p.getByRole("button", { name: /直接経営中・本社に戻る/ }).waitFor();
  await click("財務・銀行");
  await p
    .locator("header")
    .getByText(g.companies[2].name, { exact: false })
    .first()
    .waitFor();
  await p.getByRole("button", { name: /直接経営中・本社に戻る/ }).click();
  await click("企業・IPO");
  await click("グループ経営");
  await click("グループ財務");
  await p.getByLabel("集計範囲").selectOption("2");
  await p.getByText("非支配持分", { exact: true }).first().waitFor();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
