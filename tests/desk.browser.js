import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { createServer, preview } from "vite";
import assert from "node:assert/strict";
const b = await chromium.launch({
  channel: process.platform === "win32" ? "msedge" : undefined,
});
const built = process.env.BUILT === "1";
const server = built
  ? await preview({
      base: "/FIRM/",
      preview: { host: "127.0.0.1", port: 5217 },
    })
  : await createServer({
      server: { host: "127.0.0.1", port: 5218 },
    });
if (!built) await server.listen();
const errors = [];
let p = await b.newPage({ viewport: { width: 1180, height: 750 } });
p.setDefaultTimeout(15000);
p.on("pageerror", (e) => errors.push(e.message));
p.on("console", (m) => {
  if (["error", "warning"].includes(m.type()))
    console.log(m.type(), m.text().slice(0, 180));
});
let click = (t) =>
  p.getByRole("button", { name: t, exact: true }).first().click();
let sel = (n, v) => p.selectOption("[name=" + n + "]", String(v));
try {
  await p.goto(server.resolvedUrls.local[0]);
  await p.waitForSelector(".launch");
  await click("ニューゲーム");
  await p.fill("[name=name]", "テスト産業");
  await click("設立する");

  await p.locator(".office .nagi img").first().waitFor({ state: "attached" });
  await p.evaluate(() =>
    Promise.all(
      [...document.querySelectorAll(".office img")].map((i) => i.decode()),
    ),
  );
  const shot = async (name) =>
    p.screenshot({ path: join(tmpdir(), "desk-" + name + ".png") });
  const desk = p.locator(".workspace:visible");
  const start = async (n) => p.locator(".deskLinks button").nth(n).click();
  const back = () => desk.locator(".deskBar button").last().click();
  for (const width of [1300, 390]) {
    await p.setViewportSize({ width, height: 820 });
    await shot(width);
    for (const i of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      await start(i);
      await desk.locator(".speech").waitFor();
      assert.equal(await p.evaluate(() => document.body.scrollWidth), width);
      if (i === 0) {
        await desk.getByText("採用・経歴", { exact: true }).click();
        await shot("hire" + width);
        await desk.locator("tbody button.entity").first().click();
        await p.locator("dialog .speech").waitFor();
        await shot("profile" + width);
        await p.keyboard.press("Escape");
        await desk
          .getByRole("button", { name: "雇用", exact: true })
          .first()
          .click();
      }
      if (i === 4) {
        await desk.getByText("銀行・設備", { exact: true }).click();
        await click("借り入れる");
        await p.fill("[name=amount]", "100");
        assert.match(await p.innerText("dialog .speech"), /週の利息/);
        await click("確定");
      }
      if (i === 6) {
        await click("最大化");
        await click("元の幅");
        await desk.getByText("契約一覧", { exact: true }).first().click();
        await back();
        await desk.locator(".chain").waitFor();
      }
      await back();
    }
  }
  assert.deepEqual(errors, []);
  console.log("desk OK");
} finally {
  await b.close();
  await server.close();
}
