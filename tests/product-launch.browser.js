import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview, createServer } from "vite";
import { world, apply, execute } from "../src/engine/index.ts";
import { A, playerPost } from "../src/engine/accounting.ts";
import { receive } from "../src/engine/exchange.ts";
let g = world("発売準備検証", 42, "launch-ui", { companies: 20 });
for (let i = 0; i < 3; i++) g = apply(g, { type: "hire", id: i });
const t = { role: 0, item: 5, name: "NAGI 発売テスト", prepareLaunch: true };
for (let i = 0; i < 20 && !t.done; i++) {
  execute(g, t, 90, [0]);
  if (!t.done) g.week++;
}
assert.equal(t.done, true);
const second = { role: 0, item: 5, name: "NAGI 版別テスト" };
for (let i = 0; i < 20 && !second.done; i++) execute(g, second, 85, [0]);
assert.ok(second.done);
const versionSku = g.items.length - 1,
  item = g.items[versionSku];
playerPost(g, A.Inventory, A.Cash, 15);
receive(item, 3, 5, 65);
const upgrade = { role: 0, item: versionSku };
for (let i = 0; i < 20 && !upgrade.done; i++) execute(g, upgrade, 90, [1]);
assert.ok(upgrade.done);
playerPost(g, A.Inventory, A.Cash, 28);
receive(item, 4, 7, 85);
const built = process.env.BUILT === "1";
const server = built
  ? await preview({
      base: "/FIRM/",
      preview: { host: "127.0.0.1", port: 5198 },
    })
  : await createServer({ server: { host: "127.0.0.1", port: 5198 } });
if (!built) await server.listen();
const b = await chromium.launch(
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
  const p = await b.newPage({ viewport: { width: 1180, height: 750 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(server.resolvedUrls.local[0]);
  await p.evaluate(
    ([id, json]) => localStorage.setItem("firm:" + id, json),
    [g.id, JSON.stringify(g)],
  );
  await p.getByRole("button", { name: "ロードゲーム", exact: true }).click();
  await p.locator("dialog .saveList section button").first().click();
  await p
    .getByRole("button", { name: "製品・在庫", exact: true })
    .first()
    .click();
  await p
    .getByRole("button", { name: "自社製品", exact: true })
    .first()
    .click();
  await p
    .getByRole("button", { name: "NAGI 発売テスト", exact: true })
    .first()
    .click();
  const dialog = p.locator("dialog[open]");
  await dialog.getByRole("button", { name: "戦略", exact: true }).click();
  assert.match(await dialog.innerText(), /発売準備中/);
  assert.ok(await dialog.getByText(/在庫がありません/).isVisible());
  assert.equal(
    await dialog.getByRole("button", { name: "広告", exact: true }).count(),
    0,
  );
  await dialog.getByLabel("発売予定（今から何週後）").fill("2");
  await dialog
    .getByRole("button", { name: "発売予定を設定", exact: true })
    .click();
  assert.ok(
    await dialog
      .getByRole("button", { name: "予約解除", exact: true })
      .isVisible(),
  );
  await dialog.getByRole("button", { name: "製品を発表", exact: true }).click();
  assert.ok(
    await dialog
      .getByRole("button", { name: "発表済み", exact: true })
      .isDisabled(),
  );
  assert.ok(
    await dialog.getByRole("button", { name: "広告", exact: true }).isVisible(),
  );
  assert.match(await dialog.innerText(), /市場期待度/);
  await dialog.getByLabel("発売予定（今から何週後）").fill("3");
  await dialog
    .getByRole("button", { name: "発売予定を設定", exact: true })
    .click();
  assert.ok(
    await dialog
      .getByRole("button", { name: "予約解除", exact: true })
      .isVisible(),
  );
  await dialog.getByRole("button", { name: "予約解除", exact: true }).click();
  assert.equal(
    await dialog.getByRole("button", { name: "予約解除", exact: true }).count(),
    0,
  );
  await p.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await dialog.getByRole("button", { name: "今すぐ発売", exact: true }).click();
  await dialog.getByRole("button", { name: "生産終了", exact: true }).waitFor();
  assert.equal(
    await dialog
      .getByRole("button", { name: "今すぐ発売", exact: true })
      .count(),
    0,
  );
  await dialog.getByRole("button", { name: "沿革", exact: true }).click();
  assert.match(await dialog.innerText(), /製品発表/);
  assert.match(await dialog.innerText(), /発売/);
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await p.keyboard.press("Escape");
  await p
    .getByRole("button", { name: "ニュース", exact: true })
    .first()
    .click();
  await p.getByLabel("記事を検索").fill("NAGI 発売テスト");
  assert.match(await p.locator(".content").innerText(), /を発表/);
  assert.match(await p.locator(".content").innerText(), /を発売/);
  await p
    .getByRole("button", { name: "製品・在庫", exact: true })
    .first()
    .click();
  await p
    .getByRole("button", { name: "自社製品", exact: true })
    .first()
    .click();
  await p
    .getByRole("button", { name: "NAGI 版別テスト", exact: true })
    .first()
    .click();
  const versions = dialog
    .locator("details")
    .filter({ hasText: "版別在庫の内訳" });
  await versions.waitFor();
  assert.equal(await versions.locator("tbody tr").count(), 2);
  assert.match(await versions.innerText(), /v1[\s\S]*v2/);
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  assert.deepEqual(errors, []);
  console.log(
    "発売準備→予約・発表→延期・予約解除→発売、ニュース、版別在庫、390px表示: OK",
  );
} finally {
  await b.close();
  await server.close();
}
