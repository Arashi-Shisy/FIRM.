import { chromium } from "playwright";
import { createServer } from "vite";
import assert from "node:assert/strict";
const server = await createServer({
  server: { host: "127.0.0.1", port: 5193 },
});
await server.listen();
const browser = await chromium.launch({
  channel: process.platform === "win32" ? "msedge" : undefined,
});
const rows = new Map();
const owner = "14dbb20b-90cd-46cc-9450-ea556614461e";
let down = false;
async function device(width) {
  const p = await browser.newPage({ viewport: { width, height: 810 } });
  p.setDefaultTimeout(6000);
  p.on("pageerror", (e) => console.error(e.message));
  await p.addInitScript(
    (owner) =>
      localStorage.setItem(
        "sb-zjodjfuhslajimpuienq-auth-token",
        JSON.stringify({
          access_token: "mock",
          refresh_token: "mock",
          expires_at: Date.now() / 1000 + 3600,
          user: { id: owner, email: "test@example.org" },
        }),
      ),
    owner,
  );
  await p.route("https://*.supabase.co/**", async (route) => {
    const req = route.request(),
      q = new URL(req.url()).searchParams;
    if (down)
      return route.fulfill({ status: 403, json: { message: "offline" } });
    const id = q.get("id")?.slice(3),
      row = rows.get(id);
    if (req.method() === "GET") {
      if (id) return route.fulfill({ json: row });
      return route.fulfill({
        json: [...rows.values()].map(
          ({ state: { gzip, ...rest }, revision }) => ({ ...rest, revision }),
        ),
      });
    }
    const body = req.postDataJSON();
    if (req.method() === "POST") {
      if (rows.has(body.id))
        return route.fulfill({ status: 409, json: { code: "23505" } });
      rows.set(body.id, { ...body, revision: 1 });
    } else {
      assert.equal(req.method(), "PATCH");
      if (q.get("revision") !== "eq." + row.revision)
        return route.fulfill({ json: [] });
      Object.assign(row, body);
    }
    return route.fulfill({ json: [{ revision: body.revision ?? 1 }] });
  });
  await p.goto(server.resolvedUrls.local[0]);
  const click = (name) =>
    p
      .getByRole("button", { name, exact: typeof name === "string" })
      .first()
      .click();
  const status = (text) =>
    p
      .locator(".syncStatus")
      .filter({ hasText: text })
      .waitFor({ state: "attached" });
  return { p, click, status };
}
try {
  const a = await device(1320),
    b = await device(390);
  await b.p.evaluate(async () => {
    const { world } = await import("/src/engine/index.ts");
    const old = world("旧世界", 42, undefined, { companies: 20 });
    delete old.seed;
    localStorage.setItem("firm:" + old.id, JSON.stringify(old));
    const { list, read } = await import("/src/storage/local.ts");
    const { slots } = await list();
    const loaded = await read(slots[0].id);
    if (
      loaded.companies.length !== 20 ||
      loaded.items.length !== 56 ||
      localStorage.getItem("firm:" + old.id)
    )
      throw Error("旧世界の移行に失敗");
  });
  await a.click("ニューゲーム");
  await a.p.fill("[name=name]", "共同産業");
  await a.click("設立する");
  await a.p.waitForSelector(".shell", { timeout: 120000 });
  await a.status("同期済み");
  const auto = [...rows.values()][0];
  const firstWeek = auto.state.week;
  assert.ok(
    firstWeek === 1 ||
      (firstWeek >= 53 && firstWeek <= 105 && (firstWeek - 1) % 13 === 0),
  );
  await a.click("手動セーブ");
  await a.click("新規保存");
  await a.status("同期済み");
  const manual = [...rows.values()][1];
  assert.equal(manual.state.world, auto.id);
  assert.notEqual(auto.id, manual.id);
  await a.click("次週へ");
  await a.p
    .getByText("通算第 " + (firstWeek + 1) + " 週", { exact: true })
    .first()
    .waitFor();
  await a.status("同期済み");
  assert.equal(auto.revision, 2);
  await b.click("ロードゲーム");
  b.p.once("dialog", (d) => d.accept());
  await b.click(/手動 .*共同産業/);
  await b.click("次週へ");
  await b.p
    .getByText("通算第 " + (firstWeek + 1) + " 週", { exact: true })
    .first()
    .waitFor();
  await b.status("同期済み");
  assert.equal(auto.revision, 3);
  assert.equal(manual.revision, 1);
  await a.click("次週へ");
  await a.status("競合");
  assert.equal(auto.revision, 3);
  down = true;
  await b.click("次週へ");
  await b.status("未同期");
  await b.click("タイトルへ");
  await b.click("ロードゲーム");
  await b.p.getByText(/クラウド取得失敗/).waitFor();
  down = false;
  await b.p
    .locator(".saveList section > div")
    .filter({ hasText: /オート .*共同産業/ })
    .getByRole("button", { name: "同期する" })
    .click();
  await b.p.getByText(/クラウド取得失敗/).waitFor({ state: "hidden" });
  assert.equal(auto.revision, 4);
  await b.click(/オート .*共同産業/);
  await b.p
    .getByText("通算第 " + (firstWeek + 2) + " 週", { exact: true })
    .first()
    .waitFor();
  await b.click("手動セーブ");
  b.p.once("dialog", (d) => d.accept());
  await b.click(/上書き .*共同産業/);
  await b.p.locator("dialog").waitFor({ state: "hidden" });
  assert.equal(manual.revision, 2);
  assert.equal(manual.state.week, firstWeek + 2);
  assert.equal(auto.revision, 4);
  // Pre-slot cloud envelope had no world or timestamp.
  delete auto.state.world;
  delete auto.state.at;
  delete auto.state.token;
  const c = await device(1120);
  await c.click("ロードゲーム");
  await c.click(/オート .*保存日時不明/);
  await c.click("次週へ");
  await c.p
    .getByText("通算第 " + (firstWeek + 3) + " 週", { exact: true })
    .first()
    .waitFor();
  await c.status("同期済み");
  assert.equal(auto.state.world, auto.id);
  assert.equal(auto.revision, 5);
  await b.click("タイトルへ");
  await b.click("ロードゲーム");
  const del = b.p
    .locator(".saveList section > div")
    .filter({ hasText: /手動 .*共同産業/ })
    .getByText("削除");
  b.p.once("dialog", (d) => d.dismiss());
  await del.click();
  assert.equal(manual.revision, 2);
  b.p.once("dialog", (d) => d.accept());
  await del.click();
  await del.waitFor({ state: "detached" });
  assert.deepEqual(manual.state, { id: manual.id, deleted: "1" });
  assert.equal(auto.revision, 5);
  await b.p
    .getByText(/オート .*共同産業/)
    .first()
    .waitFor();
  const legacy = b.p
    .locator(".saveList section > div")
    .filter({ hasText: "旧世界" });
  b.p.once("dialog", (d) => d.accept());
  await legacy.getByText("削除").click();
  await legacy.waitFor({ state: "detached" });
  await b.p
    .getByText(/オート .*共同産業/)
    .first()
    .waitFor();
  await a.p.evaluate(async () => {
    const { catalog, user } = await import("/src/storage/slots.ts");
    const { list } = await import("/src/storage/local.ts");
    const result = await catalog((await user()).id);
    if (
      [...result.rows, ...(await list()).slots].some((s) => s.slot !== s.world)
    )
      throw Error("削除済みの手動枠が残っています");
  });
  console.log("slots: desktop / mobile, rewind, conflict and retry OK");
} finally {
  await browser.close();
  await server.close();
}
