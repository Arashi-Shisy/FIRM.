import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview, createServer } from "vite";
import { world, apply } from "../src/engine/index.ts";
let g = world("組織経営", 42, "org-ui", { companies: 20 });
for (let id = 0; id < 3; id++)
  g = apply(g, { type: "hire", id, job: 1, salary: 9 });
for (let i = 0; i < 2; i++) {
  g.people[i].skills[1] = 90;
  g = apply(g, { type: "team", role: 1, name: `生産ライン${i + 1}`, ids: [i] });
  g = apply(g, {
    type: "assign",
    index: i,
    task: { role: 1, item: 0, stock: 100, target: 5, label: "電子部品" },
    install: "small",
  });
}
g = apply(g, {
  type: "group",
  index: 0,
  group: { name: "製造部", division: false, children: [0, 1], manager: 2 },
});
const built = process.env.BUILT === "1";
const server = built
  ? await preview({
      base: "/FIRM/",
      preview: { host: "127.0.0.1", port: 5197 },
    })
  : await createServer({ server: { host: "127.0.0.1", port: 5197 } });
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
  const p = await browser.newPage({ viewport: { width: 1180, height: 750 } }),
    errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(server.resolvedUrls.local[0]);
  await p.evaluate(
    ([id, json]) => localStorage.setItem("firm:" + id, json),
    [g.id, JSON.stringify(g)],
  );
  await p.getByRole("button", { name: "ロードゲーム", exact: true }).click();
  await p.locator("dialog .saveList section button").first().click();
  await p.getByRole("button", { name: "組織", exact: true }).first().click();
  const head = p.locator(".branchHead").filter({ hasText: "製造部" });
  await head.getByRole("button", { name: "経営管理" }).click();
  const dialog = p.locator("dialog");
  await dialog.getByRole("button", { name: "目標・予算" }).click();
  await dialog.getByLabel("目標人員（名）").fill("3");
  await dialog.getByLabel("週次運営予算（万円）").fill("45");
  await dialog.getByLabel("週次売上目標（万円）").fill("100");
  await dialog.getByLabel("電子部品 部署週産目標").fill("60");
  await dialog.getByLabel("電子部品 共通在庫目標").fill("100");
  await dialog.getByLabel(/保存時に、現在のライン能力/).check();
  await dialog.getByRole("button", { name: "目標を保存" }).click();
  await head.getByRole("button", { name: "経営管理" }).click();
  await dialog.getByRole("button", { name: "目標・予算" }).click();
  assert.equal(
    await dialog.getByLabel("電子部品 部署週産目標").inputValue(),
    "60",
  );
  const height = await dialog.evaluate((el) => el.clientHeight);
  await dialog.getByRole("button", { name: "委任・提案" }).click();
  assert.equal(await dialog.getByLabel("委任モード").inputValue(), "manual");
  await dialog.getByLabel("委任モード").selectOption("auto");
  await dialog.getByLabel("採用目標上限（名）").fill("1");
  await dialog.getByLabel("生産ライン1").check();
  assert.equal(await dialog.evaluate((el) => el.clientHeight), height);
  for (const width of [1180, 390]) {
    await p.setViewportSize({ width, height: 844 });
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    assert.ok(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
  }
  await dialog.getByLabel("委任モード").selectOption("proposal");
  await dialog.getByRole("button", { name: "委任設定を保存" }).click();
  await head.getByText(/提案/).first().waitFor();
  await head.getByRole("button", { name: "経営管理" }).click();
  await dialog.getByRole("button", { name: "委任・提案" }).click();
  assert.ok(await dialog.getByLabel("生産ライン1").isChecked());
  await dialog.getByRole("button", { name: "目標・予算" }).click();
  await dialog.getByLabel("電子部品 部署週産目標").fill("1");
  await dialog.getByRole("button", { name: "目標を保存" }).click();
  await p.setViewportSize({ width: 1180, height: 750 });
  await p.getByRole("button", { name: "次週へ", exact: true }).click();
  await p
    .locator(".weekTotal")
    .filter({ hasText: "通算第 2 週" })
    .waitFor({ timeout: 30000 });
  await p.getByRole("button", { name: "組織", exact: true }).first().click();
  await head.getByText(/前週貢献/).waitFor({ timeout: 30000 });
  await head.getByRole("button", { name: "経営管理" }).click();
  await dialog.getByText(/第1週の実績/).waitFor();
  await dialog.getByRole("button", { name: "生産計画" }).click();
  assert.match(await dialog.innerText(), /前週生産/);
  await dialog.getByRole("button", { name: /委任・提案/ }).click();
  await dialog.getByRole("button", { name: "承認", exact: true }).click();
  await head.getByRole("button", { name: "経営管理" }).click();
  await dialog.getByRole("button", { name: /委任・提案/ }).click();
  assert.match(await dialog.innerText(), /承認 ・ 生産ライン2/);
  await dialog.getByRole("button", { name: "×", exact: true }).click();
  await p.getByRole("button", { name: "組織収益" }).click();
  await dialog.getByText("本社直轄・未配賦", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log("組織目標保存・生産配分・実績照合・PC/スマホ: OK");
} finally {
  await browser.close();
  await server.close();
}
