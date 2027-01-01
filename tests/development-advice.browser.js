import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview, createServer } from "vite";
import { world, apply } from "../src/engine/index.ts";

let g = world("開発助言検証", 42, "dev-advice-ui", { companies: 20 });
g = apply(g, { type: "hire", id: 0 });
g.people[0].skills[0] = 70;
g = apply(g, { type: "team", name: "開発チーム", role: 0, ids: [0] });
g = apply(g, {
  type: "assign", index: 0,
  task: { role: 0, label: "開発", item: 5, name: "新モデル", effort: 1 },
});
const m = g.economy.markets[5];
m.products = [{
  ref: { company: 0, sku: 5 }, name: "性能最高製品", maker: "競合店",
  performance: 150, reliability: 80, price: 20, brand: 30, awareness: 40,
  age: 1, supply: 10, sold: 8, bySegment: [2, 2, 2, 2],
}];
m.supply = 10;
m.demand = 15;
const built = process.env.BUILT === "1";
const server = built
  ? await preview({ base: "/FIRM/", preview: { host: "127.0.0.1", port: 5205 } })
  : await createServer({ server: { host: "127.0.0.1", port: 5205 } });
if (!built) await server.listen();
const b = await chromium.launch(
  process.env.FIRM_BROWSER_EXECUTABLE
    ? { executablePath: process.env.FIRM_BROWSER_EXECUTABLE, args: ["--no-sandbox", "--disable-gpu"] }
    : process.platform === "win32" ? { channel: "msedge" } : {},
);
try {
  const p = await b.newPage({ viewport: { width: 1180, height: 750 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(server.resolvedUrls.local[0]);
  await p.evaluate(([id, json]) => localStorage.setItem("firm:" + id, json), [g.id, JSON.stringify(g)]);
  await p.getByRole("button", { name: "ロードゲーム", exact: true }).click();
  await p.locator("dialog .saveList section button").first().click();
  await p.getByRole("button", { name: "組織", exact: true }).first().click();
  const station = p.locator(".station").filter({ hasText: "開発チーム" });
  await station.getByRole("button", { name: "開発チームの詳細を展開" }).click();
  await station.getByRole("button", { name: "割当編集", exact: true }).click();
  const dialog = p.locator("dialog[open]");
  const speech = dialog.locator(".speech");
  await speech.getByText(/店頭最高性能：150点/).waitFor();
  assert.match(await speech.innerText(), /性能最高製品.*20万円\/個/);
  const before = await speech.innerText();
  await dialog.getByLabel("生産効率と性能の配分").focus();
  await p.keyboard.press("End");
  await p.waitForFunction((s) => document.querySelector("dialog .speech")?.innerText !== s, before);
  assert.match(await speech.innerText(), /市場最高比/);
  await p.setViewportSize({ width: 390, height: 844 });
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 390);
  assert.ok(await dialog.locator(".adviceDecision").isVisible());
  assert.deepEqual(errors, []);
  console.log("development advice OK");
} finally {
  await b.close();
  await server.close();
}
