import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview, createServer } from "vite";
import { world, apply } from "../src/engine/index.ts";
import { facility } from "../src/engine/facilities.ts";
let g = world("ライン検証", 42, "test", { companies: 20 });
for (let i = 0; i < 2; i++) {
  g = apply(g, { type: "hire", id: i, job: 1, salary: 9 });
  g = apply(g, { type: "team", role: 1, name: "検証ライン" + i, ids: [i] });
  g = apply(g, {
    type: "assign",
    index: i,
    task: { role: 1, item: 0, stock: 100, label: "電子部品" },
  });
}
for (const u of g.units) delete u.facilityLine; // Existing pooled save.
g = apply(g, { type: "invest", key: facility(g.items[0]) });
g = apply(g, { type: "hire", id: 2, job: 1, salary: 9 });
const built = process.env.BUILT === "1";
const server = built
  ? await preview({
      base: "/FIRM/",
      preview: { host: "127.0.0.1", port: 5196 },
    })
  : await createServer({ server: { host: "127.0.0.1", port: 5196 } });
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
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(server.resolvedUrls.local[0]);
  await p.evaluate(
    ([id, json]) => localStorage.setItem("firm:" + id, json),
    [g.id, JSON.stringify(g)],
  );
  await p.getByRole("button", { name: "ロードゲーム", exact: true }).click();
  await p.locator("dialog .saveList section button").first().click();
  await p.getByRole("button", { name: "組織", exact: true }).first().click();
  const card = p.locator(".station").filter({ hasText: "検証ライン0" });
  await card.locator(".stationToggle").click();
  await card.getByText("生産ライン：共用", { exact: true }).click();
  await card
    .getByRole("button", { name: "小型10pt 割当", exact: true })
    .click();
  await card.getByText("専用小型 10pt", { exact: true }).waitFor();
  await card.getByRole("button", { name: /大型30pt .*購入・割当/ }).click();
  await card.getByText("専用大型 30pt", { exact: true }).waitFor();
  await card.getByText(/適正人員の目安/).waitFor();
  await card.getByRole("button", { name: "ラインを複製" }).click();
  await p
    .locator("dialog")
    .getByText(/万円で購入・割当/)
    .waitFor();
  await p.locator("dialog [name=unitName]").fill("増設ライン");
  await p.locator("dialog [type=checkbox]").first().check();
  await p
    .locator("dialog")
    .getByRole("button", { name: "新設", exact: true })
    .click();
  await p
    .locator(".station")
    .filter({ hasText: "増設ライン" })
    .getByText("専用大型 30pt", { exact: true })
    .waitFor();
  for (const width of [1180, 390]) {
    await p.setViewportSize({ width, height: 844 });
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    assert.ok(
      await card
        .locator(".stationStats")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
  }
  await p.setViewportSize({ width: 1180, height: 750 });
  await card
    .getByRole("button", { name: "共用設備に戻す", exact: true })
    .click();
  await card.getByText("生産ライン：共用", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log("専用設備割当・大型購入・共用復帰: OK");
} finally {
  await browser.close();
  if (built) await new Promise((r) => server.httpServer.close(r));
  else await server.close();
}
