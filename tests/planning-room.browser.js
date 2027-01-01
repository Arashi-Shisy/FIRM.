import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer, preview } from "vite";

const b = await chromium.launch({
  channel: process.platform === "win32" ? "msedge" : undefined,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
});
const built = process.env.BUILT === "1";
const server = built
  ? await preview({
      base: "/FIRM/",
      preview: { host: "127.0.0.1", port: 5241 },
    })
  : await createServer({ server: { host: "127.0.0.1", port: 5242 } });
if (!built) await server.listen();
const p = await b.newPage({ viewport: { width: 1366, height: 900 } });
p.setDefaultTimeout(15000);
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
const click = (name) =>
  p.getByRole("button", { name, exact: true }).first().click();
try {
  await p.goto(server.resolvedUrls.local[0]);
  await click("ニューゲーム");
  await p.fill("[name=name]", "計画検証");
  await click("設立する");
  await p.waitForSelector(".shell", { timeout: 120000 });
  const week = await p.locator(".weekTotal").innerText();
  const cash = await p.locator(".company-header .cash").innerText();
  const nav = p.getByRole("navigation", { name: "経営画面" });
  await nav.getByRole("button", { name: "経営計画室", exact: true }).click();
  const plan = p.locator(".planningRoom");
  await plan.waitFor();
  assert.ok(
    await p.getByRole("button", { name: "次週へ", exact: true }).isDisabled(),
  );
  await plan
    .getByLabel("計画対象品目・製品")
    .selectOption({ label: "スマートフォン" });
  await p.waitForSelector(
    '.planFlowBoard .chainConnections [data-edge^="material-"] path',
    { state: "attached" },
  );
  await plan
    .getByRole("button", { name: "採用・設備・構想", exact: true })
    .click();
  await plan
    .getByRole("button", { name: "＋ 仮人員を追加", exact: true })
    .click();
  await plan.getByRole("button", { name: "＋ 設備追加", exact: true }).click();
  await plan
    .getByRole("button", { name: "組織・ユニット", exact: true })
    .click();
  await plan.getByRole("button", { name: "＋ ユニット", exact: true }).click();
  const selection = plan.getByLabel("人員の追加・再配置");
  const fake = await selection
    .locator("option")
    .filter({ hasText: "（仮）" })
    .first()
    .getAttribute("value");
  await selection.selectOption(fake);
  assert.match(await plan.locator(".planUnitDetail").innerText(), /仮/);
  await plan.getByRole("button", { name: "案を保存", exact: true }).click();
  await plan.getByRole("button", { name: "複製", exact: true }).click();
  await plan.getByRole("button", { name: "案比較・資金", exact: true }).click();
  await plan.getByText("案の比較（現状／保存案）", { exact: true }).waitFor();
  assert.equal(
    await plan.locator("table").first().locator("tbody tr").count(),
    3,
  );
  await nav.getByRole("button", { name: "社長室", exact: true }).click();
  assert.equal(await p.locator(".weekTotal").innerText(), week);
  assert.equal(await p.locator(".company-header .cash").innerText(), cash);
  await nav.getByRole("button", { name: "経営計画室", exact: true }).click();
  assert.equal(await plan.getByLabel("計画案").locator("option").count(), 2);
  await p.setViewportSize({ width: 390, height: 844 });
  for (const name of [
    "生産・販売計画",
    "組織・ユニット",
    "採用・設備・構想",
    "案比較・資金",
  ]) {
    await plan.getByRole("button", { name, exact: true }).click();
    assert.equal(await p.evaluate(() => document.body.scrollWidth), 390, name);
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollHeight <= innerHeight + 1,
      ),
      name,
    );
  }
  assert.deepEqual(errors, []);
  console.log("planning room OK");
} finally {
  await b.close();
  await server.close();
}
