import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "vite";
const server = await createServer({
  server: { host: "127.0.0.1", port: 5198, hmr: false },
  plugins: [
    {
      name: "empty-page",
      configureServer(s) {
        s.middlewares.use("/probe.html", (_, r) => {
          r.setHeader("Content-Type", "text/html");
          r.end("<title>JPY</title>");
        });
      },
    },
  ],
});
await server.listen();
let browser;
try {
  browser = await chromium.launch(
    process.platform === "win32" ? { channel: "msedge" } : {},
  );
  const page = await browser.newPage();
  await page.goto(server.resolvedUrls.local[0] + "probe.html");
  const result = await page.evaluate(async () => {
    const { seedYenScenario } = await import("/src/engine/yenSeed.ts");
    const { advanceYenSettlementWeek } =
      await import("/src/engine/yenSettlementWeek.ts");
    const { encodeYenCheckpoint, decodeYenCheckpoint } =
      await import("/src/storage/yenCheckpoint.ts");
    const worker = new Worker("/src/workers/yenSettlement.worker.ts", {
      type: "module",
    });
    let token = 0;
    function request(save) {
      return new Promise((resolve, reject) => {
        const id = ++token;
        const timer = setTimeout(
          () => reject(Error("円週次ワーカーの応答待ち")),
          90000,
        );
        worker.onmessage = ({ data }) => {
          clearTimeout(timer);
          if (data.token !== id) reject(Error("応答番号不一致"));
          else resolve(data);
        };
        worker.onerror = (e) => {
          clearTimeout(timer);
          reject(Error(e.message));
        };
        worker.postMessage({ token: id, save });
      });
    }
    const g = advanceYenSettlementWeek(seedYenScenario(42)),
      save = await encodeYenCheckpoint(g);
    const invalid = await request({ ...save, week: save.week + 1 });
    const start = performance.now();
    const r = await request(save);
    worker.terminate();
    if (r.error) throw Error(r.error);
    const elapsed = performance.now() - start;
    const restored = await decodeYenCheckpoint(r.save);
    return {
      elapsed,
      week: restored.week,
      bytes: atob(r.save.gzip).length,
      rejected: !!invalid.error,
      same:
        JSON.stringify(restored) ===
        JSON.stringify(advanceYenSettlementWeek(g)),
    };
  });
  console.log(result);
  assert.ok(result.rejected && result.same && result.week === 3);
} finally {
  await browser?.close();
  await server.close();
}
