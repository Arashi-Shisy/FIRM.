import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "vite";
const server = await createServer({
  server: { host: "127.0.0.1", port: 5196 },
  define: { "import.meta.env.VITE_COMPANY_COUNT": "500" },
});
await server.listen();
const browser = await chromium.launch(
  process.platform === "win32" ? { channel: "msedge" } : {},
);
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
});
const cdp = await page.context().newCDPSession(page);
page.on("pageerror", console.error);
const click = (name) =>
  page.getByRole("button", { name, exact: true }).first().click();
try {
  await page.goto(server.resolvedUrls.local[0]);
  await click("ニューゲーム");
  await page.fill("[name=name]", "規模確認");
  await click("設立する");
  await page.waitForSelector(".shell");
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const times = await page.evaluate(async () => {
    const result = [];
    for (let i = 0; i < 12; i++) {
      const start = performance.now();
      document.querySelector("header button").click();
      await new Promise((resolve, reject) => {
        function check() {
          if (performance.now() - start > 10000)
            return reject(Error("週送りがタイムアウトしました"));
          if (
            document
              .querySelector("header")
              .innerText.includes("第 " + (i + 2) + " 週")
          )
            resolve();
          else requestAnimationFrame(check);
        }
        requestAnimationFrame(check);
      });
      result.push(Math.round(performance.now() - start));
    }
    return result;
  });
  console.log(times);
  await click("企業・IPO");
  assert.match(await page.locator(".directory").first().innerText(), /500 件/);
  await click("人事・採用");
  await click("他社人材");
  console.log(await page.locator(".directory").last().innerText());
  const directory = page.locator(".directory").last();
  const rows = directory.locator("xpath=following::table[1]/tbody/tr");
  assert.equal(await rows.count(), 15);
  await directory.getByText("次へ").click();
  assert.match(await directory.innerText(), /16–30/);
  assert.equal(await rows.count(), 15);
} finally {
  await browser.close();
  await server.close();
}
