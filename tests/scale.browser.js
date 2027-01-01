import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createReadStream, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";
// Prepare the identical 500-company, 260-week save in a separate process
// before opening Chrome. The prior test held the full Node world and browser
// renderer simultaneously, then copied the large JSON through Playwright/CDP.
// Streaming a real file preserves the same browser load and sync assertions.
const temp = mkdtempSync(join(tmpdir(), "firm-scale-"));
const lateFile = join(temp, "long-world.json");
const generate = spawnSync(process.execPath, [
  "--import", "tsx", "--input-type=module", "-e",
  'import { world, advance } from "./src/engine/index.ts"; import { writeFileSync } from "node:fs"; const old = world("5年後", 42); for(let i=0;i<260;i++) advance(old); writeFileSync(process.argv[1],JSON.stringify(old)); console.log(JSON.stringify({week:old.week,companies:old.economy.firms.length}));',
  lateFile,
], { encoding: "utf8", maxBuffer: 1024 * 1024 });
if (generate.status !== 0) {
  rmSync(temp, {recursive:true,force:true});
  throw Error(generate.stderr || String(generate.error ?? "長期セーブ生成失敗"));
}
const manifest = JSON.parse(generate.stdout.trim().split("\n").at(-1));
assert.ok(manifest.companies >= 500);
const lateWeek = manifest.week + 1;
console.log({lateFixtureWeek:manifest.week,rawBytes:statSync(lateFile).size});
const server = await createServer({
  plugins:[{name:"scale-test-stream",configureServer(server){
    server.middlewares.use("/long-world.json",(req,res)=>{
      res.setHeader("Content-Type","application/json");
      res.setHeader("Content-Length",statSync(lateFile).size);
      createReadStream(lateFile).pipe(res);
    });
  }}],
  server: { host: "127.0.0.1", port: 5196, hmr: false },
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
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const uploads = [];
let openingWeek;
await page.addInitScript(() => {
  localStorage.setItem(
    "sb-zjodjfuhslajimpuienq-auth-token",
    JSON.stringify({
      access_token: "mock",
      refresh_token: "mock",
      expires_at: Date.now() / 1000 + 3600,
      user: { id: "14dbb20b-90cd-46cc-9450-ea556614461e" },
    }),
  );
});
// Measure the real IndexedDB, gzip and Supabase client path with a simulated 10 Mbps uplink.
await page.route("https://*.supabase.co/**", async (route) => {
  const request = route.request();
  if (!["POST", "PATCH"].includes(request.method())) return route.abort();
  const body = request.postDataJSON();
  const bytes = request.postDataBuffer().length;
  assert.ok(body.state.gzip);
  openingWeek ??= body.state.week;
  assert.ok(
    openingWeek >= 53 && openingWeek <= 105 && (openingWeek - 1) % 13 === 0,
  );
  assert.equal(
    body.state.week,
    uploads.length === 14 ? lateWeek : uploads.length + openingWeek,
  );
  uploads.push(bytes);
  await new Promise((resolve) => setTimeout(resolve, 80 + (bytes * 8) / 10000));
  await route.fulfill({ json: [{ revision: body.revision ?? 1 }] });
});
const click = (name) =>
  page.getByRole("button", { name, exact: true }).first().click();
try {
  await page.goto(server.resolvedUrls.local[0]);
  await click("ニューゲーム");
  await page.fill("[name=name]", "規模確認");
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const synced = () =>
    page
      .locator(".syncStatus")
      .filter({ hasText: "同期済み" })
      .waitFor({ state: "attached", timeout: 30000 });
  const start = performance.now();
  await click("設立する");
  await page.getByRole("status").filter({ hasText: "市場を育成中" }).waitFor();
  await page.waitForSelector(".shell", { timeout: 180000 });
  const create = Math.round(performance.now() - start);
  await synced();
  const firstSave = Math.round(performance.now() - start) - create;
  const times = [],
    saves = [];
  for (let i = 0; i < 13; i++) {
    const before = performance.now();
    await click("次週へ");
    await page
      .locator("header")
      .filter({ hasText: "第 " + (openingWeek + i + 1) + " 週" })
      .waitFor();
    const shown = performance.now();
    await synced();
    times.push(Math.round(shown - before));
    saves.push(Math.round(performance.now() - shown));
  }
  console.log({ create, firstSave, times, saves, uploads });
  assert.equal(uploads.length, 14);
  assert.deepEqual(errors, []);
  await click("企業・IPO");
  await click("株式市場");
  await click("企業情報");
  const count = await page
    .locator(".capitalList .directory small")
    .filter({ hasText: /件/ })
    .first()
    .innerText();
  assert.ok(Number(count.match(/(\d+) 件/)?.[1]) >= 500, count);
  await click("人事・採用");
  await click("他社人材");
  console.log(await page.locator(".directory").last().innerText());
  const directory = page.locator(".directory").last();
  const rows = directory.locator("xpath=following::table[1]/tbody/tr");
  assert.equal(await rows.count(), 15);
  await directory.getByText("次へ").click();
  assert.match(await directory.innerText(), /16–30/);
  assert.equal(await rows.count(), 15);
  // Load the exactly equivalent five-year state from the local server.
  const late = await page.evaluate(async () => {
    const { run } = await import("/src/workers/simulation.ts");
    const { user, snapshot, persist } = await import("/src/storage/slots.ts");
    const { read, list } = await import("/src/storage/local.ts");
    const owner = (await user()).id;
    const state = await (await fetch("/long-world.json")).json();
    const start = performance.now();
    const next = await run({ kind: "next", state });
    const shown = performance.now();
    const result = await persist(
      next.state,
      snapshot(next.state, owner),
      next.json,
    );
    const savedAt = performance.now();
    // A cloud success alone is not enough: the real local backup must exist
    // and restore a five-year world, without depending on the network.
    if (result.status !== "同期済み") throw Error(result.status);
    const stored = (await list()).slots.find(s => s.id === result.saved.id);
    if (!stored || stored.pending || stored.week !== next.state.week)
      throw Error("長期セーブの確定端末バックアップなし");
    const restored = await read(result.saved.id);
    if (restored.id !== next.state.id || restored.week !== next.state.week ||
        restored.cash !== next.state.cash ||
        restored.economy.firms.length !== next.state.economy.firms.length)
      throw Error("長期セーブの端末復元不一致");
    return {
      workerWithLoad: Math.round(shown - start),
      save: Math.round(savedAt - shown),
      localRestore: Math.round(performance.now() - savedAt),
      status: result.status,
    };
  });
  console.log({ ...late, bytes: uploads.at(-1) });
  assert.equal(uploads.length, 15);
  assert.equal(late.status, "同期済み");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
  rmSync(temp,{recursive:true,force:true});
}
