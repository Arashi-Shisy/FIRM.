import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer, preview } from "vite";
import { world } from "../src/engine/index.ts";
const g = world("商品企画検証", 42, "product-brief-browser", { companies: 20 });
const built = process.env.BUILT === "1";
const server = built
  ? await preview({
      base: "/FIRM/",
      preview: { host: "127.0.0.1", port: 5253 },
    })
  : await createServer({ server: { host: "127.0.0.1", port: 5253 } });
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
try {
  const p = await browser.newPage({ viewport: { width: 1180, height: 750 } });
  p.setDefaultTimeout(20000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  await p.goto(server.resolvedUrls.local[0]);
  await p.evaluate(
    ([id, json]) => localStorage.setItem("firm:" + id, json),
    [g.id, JSON.stringify(g)],
  );
  await click("ロードゲーム");
  await p.locator("dialog .saveList section button").first().click();
  const week = await p.locator(".weekTotal").innerText();
  const actualCash = await p.locator(".company-header .cash").innerText();
  await click("経営計画室");
  const existing = await p.getByLabel("計画案").locator("option").count();
  await click("商品企画");
  await p
    .getByLabel("企画商品カテゴリ")
    .selectOption({ label: "スマートフォン" });
  await p.getByLabel("企画名称").fill("NAGI 商品企画");
  await p.getByLabel("目標性能（点）").fill("120");
  assert.match(
    await p.locator(".planningRoom").innerText(),
    /公開市場の前週実績/,
  );
  assert.match(await p.locator(".planningRoom").innerText(), /競合性能中央値/);
  await click("開発・生産・販路");
  await p.getByLabel("週次生産目標（個）").fill("30");
  await p.getByLabel("卸売目標（個/週）").fill("15");
  await p.getByLabel("小売目標（個/週）").fill("15");
  assert.match(await p.locator(".planningRoom").innerText(), /開発週見込/);
  await click("事業性試算");
  const room = p.locator(".planningRoom");
  assert.match(await room.innerText(), /悲観.*60%/s);
  assert.match(await room.innerText(), /標準.*80%/s);
  assert.match(await room.innerText(), /楽観.*100%/s);
  assert.match(await room.innerText(), /損益分岐点/);
  assert.match(await p.locator(".guide .adviceDecision").first().innerText(), /しましょう/);
  assert.match(await room.innerText(), /在庫拘束額/);
  assert.ok(
    await p.getByRole("button", { name: "次週へ", exact: true }).isDisabled(),
  );
  await click("企画を保存");
  await click("企画を複製");
  assert.equal(await p.getByLabel("商品企画書").locator("option").count(), 2);
  await click("生産・販売計画");
  assert.equal(
    await p.getByLabel("計画案").locator("option").count(),
    existing,
  );
  assert.equal(await p.locator(".weekTotal").innerText(), week);
  assert.equal(
    await p.locator(".company-header .cash").innerText(),
    actualCash,
  );
  await click("社長室");
  await click("経営計画室");
  await click("商品企画");
  assert.equal(await p.getByLabel("商品企画書").locator("option").count(), 2);
  await p.setViewportSize({ width: 390, height: 844 });
  for (const name of ["商品仕様・市場", "開発・生産・販路", "事業性試算"]) {
    await click(name);
    assert.equal(await p.evaluate(() => document.body.scrollWidth), 390, name);
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollHeight <= innerHeight + 1,
      ),
      name,
    );
  }
  assert.equal(await p.locator(".weekTotal").innerText(), week);
  assert.equal(
    await p.locator(".company-header .cash").innerText(),
    actualCash,
  );
  assert.deepEqual(errors, []);
  console.log("product brief independent PC/mobile plan OK");
} finally {
  await browser.close();
  await server.close();
}
