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
      preview: { host: "127.0.0.1", port: 5190 },
    })
  : await createServer({
      server: { host: "127.0.0.1", port: 5188 },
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
  await p.waitForSelector(".shell", { timeout: 120000 });
  const firstWeek = Number(
    (await p.locator(".weekTotal").innerText()).match(/\d+/)[0],
  );
  // Finance the test's eleven immediate hires, idle pilot line and retail launch.
  await click("財務・銀行");
  assert.match(await p.locator(".waterfall").innerText(), /計画支出/);
  await click("銀行・設備");
  await click("借り入れる");
  await p.fill("[name=amount]", "1000");
  await click("確定");
  await click("人事・採用");
  await click("表示列");
  assert.equal(await p.getByLabel("等級", { exact: true }).count(), 0);
  await p.getByLabel("管理能力", { exact: true }).check();
  await p.keyboard.press("Escape");
  await click("組織");
  await click("人事・採用");
  await p.locator(".colHead").filter({ hasText: "管理能力" }).waitFor();
  await p.locator(".colHead").filter({ hasText: "年齢" }).click();
  await click("降順");
  const ages = await p.locator("tbody tr td:nth-child(2)").allTextContents();
  assert.deepEqual(
    ages,
    ages.slice().sort((a, b) => +b - +a),
  );
  await p.locator(".colHead").filter({ hasText: "年齢" }).click();
  await p.getByLabel("最大値").fill("35");
  await click("適用");
  assert.ok(
    (await p.locator("tbody tr td:nth-child(2)").allTextContents()).every(
      (n) => +n <= 35,
    ),
  );
  await click("組織");
  await click("人事・採用");
  assert.ok(
    (await p.locator("tbody tr td:nth-child(2)").allTextContents()).every(
      (n) => +n <= 35,
    ),
  );
  await p.getByLabel("氏名を検索").fill("不存在の名前");
  await click("絞り込みリセット");
  assert.equal(await p.getByLabel("氏名を検索").inputValue(), "");
  assert.equal(await p.locator(".colHead.on").count(), 0);
  const salary = p.locator("tbody .salary").first();
  const [annual, weekly] = (await salary.innerText())
    .replaceAll(",", "")
    .match(/\d+/g)
    .map(Number);
  assert.equal(annual, weekly * 52);
  for (let i = 0; i < 11; i++) await click("雇用");
  await click("社長室");
  await click("未配属 11 名");
  assert.ok(await p.getByLabel("未配属のみ（管理職除く）").isChecked());
  await click("組織");
  await click("業務一覧");
  await click("従業員を雇う");
  await p.getByRole("button", { name: "雇用", exact: true }).first().waitFor();
  await click("サプライチェーン");
  // Initial entry must draw the graph before changing selection or opening a node.
  await p.waitForSelector('.chainConnections [data-edge^="material-"] path', {
    state: "attached",
  });
  await p.waitForSelector('.chainConnections [data-edge="retail"] path', {
    state: "attached",
  });
  // The category selector narrows the second level without renumbering item IDs.
  const initialCategory = await p.inputValue("[name=chainCategory]");
  const productNode = p.locator('[data-chain-node="product"]');
  assert.equal(await productNode.getAttribute("data-expanded"), "false");
  assert.ok(await productNode.locator(".chainInventoryMetrics").isVisible());
  const alloyMetrics = p.locator(
    '[data-chain-node="material-4"] .chainInventoryMetrics',
  );
  assert.ok(await alloyMetrics.isVisible());
  assert.equal(
    await alloyMetrics.locator('[data-metric="stock"] b').innerText(),
    "0",
  );
  assert.equal(
    await alloyMetrics.locator('[data-metric="target"] b').innerText(),
    "未設定",
  );
  await productNode.locator(".chainNodeToggle").click();
  assert.equal(await productNode.getAttribute("data-expanded"), "true");
  await click("組織");
  await click("サプライチェーン");
  assert.equal(await productNode.getAttribute("data-expanded"), "true");
  await p.waitForSelector('.chainConnections [data-edge^="material-"] path', {
    state: "attached",
  });
  await click("全折り畳み");
  assert.equal(await productNode.getAttribute("data-expanded"), "false");
  await sel("chainCategoryField", "家電");
  assert.equal(await p.locator("[name=chainCategory] optgroup").count(), 1);
  assert.equal(
    await p.locator("[name=chainCategory] optgroup").getAttribute("label"),
    "家電",
  );
  assert.equal(
    await p.locator('[name=chainCategory] option[value="5"]').count(),
    0,
  );
  await sel("chainCategoryField", "");
  await sel("chainCategory", initialCategory);
  assert.equal(await p.inputValue("[name=chainCategory]"), initialCategory);
  async function create(text, n = 0, item) {
    const candidates = p
      .locator(item == null ? ".pick" : ".pick[data-item='" + item + "']")
      .filter({ hasText: text })
      .filter({ visible: true });
    await candidates.nth(n).click();
    await click("ユニット新設");
    await p.locator("dialog [type=checkbox]").first().check();
    await click("新設");
  }
  await create("内製", 0, 4);
  assert.equal(await p.inputValue("[name=install]"), "small");
  await p.fill("[name=target]", "6");
  await p.fill("[name=stock]", "12");
  if ((await p.inputValue("[name=item]")) !== "4")
    throw Error("合金の選択に失敗");
  await click("割り当てる");
  assert.equal(
    await alloyMetrics.locator('[data-metric="target"] b').innerText(),
    "12",
  );
  assert.match(
    await alloyMetrics.locator('[data-metric="incoming"]').innerText(),
    /生産 \d+/,
  );
  await p
    .locator(".pick[data-item='4']")
    .filter({ hasText: "内製" })
    .filter({ visible: true })
    .click();
  await click("割当編集");
  assert.equal(await p.inputValue("[name=target]"), "6");
  assert.equal(await p.inputValue("[name=stock]"), "12");
  await click("×");
  await p
    .locator(".pick[data-item='4']")
    .filter({ hasText: "内製" })
    .filter({ visible: true })
    .click();
  await click("解除");
  await click("解除する");
  await p
    .locator(".pick")
    .filter({ hasText: "内製" })
    .filter({ visible: true })
    .first()
    .click();
  await p.locator(".candidate").first().click();
  await click("割り当てる");
  await create("開発");
  const prepareLaunch = p.getByLabel(/開発後に発売準備を行う/);
  assert.equal(await prepareLaunch.isChecked(), true);
  await prepareLaunch.uncheck();
  await p.fill("[name=name]", "Arc One");
  const slider = p.locator("input[name=focus]");
  await slider.press("Home");
  assert.match(await p.innerText("dialog"), /生産効率重視/);
  await slider.press("End");
  assert.match(await p.innerText("dialog"), /性能重視/);
  for (let i = 0; i < 5; i++) await slider.press("ArrowLeft");
  await sel("effort", 2);
  assert.match(await p.innerText("dialog"), /直接開発費合計見込/);
  await sel("effort", 1);
  await p.fill("[name=investment]", "20");
  await p.fill("[name=goal]", "85");
  assert.match(await p.innerText("dialog"), /必要開発工数/);
  assert.match(
    await p.innerText("dialog"),
    /設計能力（平均専門能力・0〜100点）/,
  );
  await click("割り当てる");
  for (let i = 0; i < 5; i++) await click("次週へ");
  await p.waitForSelector("header button:not([disabled])");
  await p.locator("h1").filter({ hasText: "社長室" }).waitFor();
  await click("サプライチェーン");
  await sel("chainProduct", 150);
  await create("仕入", 0, 4);
  if (
    (await p.inputValue("[name=buy]")) !== "1" ||
    (await p.inputValue("[name=item]")) !== "4"
  )
    throw Error("buy");
  await click("割り当てる");
  const editPurchase = async () => {
    await p
      .locator(".pick[data-item='4']")
      .filter({ hasText: "仕入" })
      .filter({ visible: true })
      .click();
    await click("割当編集");
  };
  await editPurchase();
  const supplier = await p.inputValue("[name=company]");
  const offerTable = p.getByRole("group", { name: "仕入先" });
  await offerTable
    .getByRole("button", { name: "自社取引あり", exact: true })
    .click();
  await offerTable.getByLabel("仕入先を検索").fill("存在しない");
  assert.equal(await p.inputValue("[name=company]"), supplier);
  await offerTable
    .getByRole("button", { name: "絞り込みリセット", exact: true })
    .click();
  assert.equal(await offerTable.getByLabel("仕入先を検索").inputValue(), "");
  assert.equal(
    await offerTable
      .getByRole("button", { name: "自社取引あり", exact: true })
      .getAttribute("aria-pressed"),
    "false",
  );
  assert.equal(await p.inputValue("[name=company]"), supplier);

  // Numeric column sorting must not replace the selected main supplier.
  await p
    .locator("dialog .comparison th")
    .filter({ hasText: "推計余力(個/週)" })
    .getByRole("button")
    .click();
  const capacities = await p
    .locator('dialog table[aria-label="仕入先"] tbody tr td:nth-child(6)')
    .allTextContents();
  assert.deepEqual(
    capacities,
    capacities.slice().sort((a, b) => +b - +a),
  );
  assert.equal(await p.inputValue("[name=company]"), supplier);
  const backupRadio = p
    .locator('dialog input[aria-label$="を補完1にする"]:not([disabled])')
    .first();
  const backup = await backupRadio.inputValue();
  await backupRadio.check();
  assert.notEqual(backup, supplier);
  await p.fill("[name=priceLimit]", "100");
  assert.match(await p.innerText("dialog"), /安定性/);
  assert.match(await p.innerText("dialog"), /先方営業/);
  assert.match(await p.innerText("dialog"), /新規取引候補/);
  assert.match(await p.innerText("dialog"), /新規契約・担当目標/);
  assert.match(await p.innerText("dialog"), /新規契約の単独担当目標/);
  await offerTable
    .getByRole("button", { name: "詳細", exact: true })
    .first()
    .click();
  assert.ok(
    await p
      .getByRole("group", { name: "供給元の製品", exact: true })
      .first()
      .isVisible(),
  );
  await offerTable
    .getByRole("button", { name: "詳細", exact: true })
    .first()
    .click();
  await sel("term", 13);
  assert.ok(+(await p.inputValue("[name=price]")) > 0);
  await sel("term", 0);
  await sel("safetyMode", "manual");
  await p.fill("[name=safety]", "30");
  await p.fill("[name=count]", "3");
  await click("変更を保存");
  await editPurchase();
  assert.equal(await p.inputValue("[name=count]"), "3");
  assert.equal(await p.inputValue("[name=safety]"), "30");
  assert.equal(await p.inputValue("[name=company]"), supplier);
  assert.equal(await p.inputValue("[name=backup0]"), backup);
  assert.equal(await p.inputValue("[name=priceLimit]"), "100");
  assert.equal(await p.inputValue("[name=item]"), "4");
  assert.equal(await p.inputValue("[name=buy]"), "1");
  await click("品目追加");
  await sel("item", 5);
  const choice = await p
    .locator("[name=productSelection] option[value^='p:']")
    .first()
    .getAttribute("value");
  assert.ok(choice);
  await sel("productSelection", choice);
  const extra = await p.inputValue("[name=item]");
  assert.notEqual(extra, "4");
  await click("割り当てる");
  await editPurchase();
  assert.match(await p.innerText("dialog"), /全品目共有/);
  await p.locator("dialog .tabs button[aria-pressed=false]").first().click();
  assert.equal(await p.inputValue("[name=item]"), extra);
  assert.equal(await p.inputValue("[name=productSelection]"), choice);
  await click("この品目を解除");
  await click("解除する");
  await editPurchase();
  assert.equal(await p.inputValue("[name=item]"), "4");
  await click("×");
  for (let text of [
    "製品生産",
    "法人向け卸売",
    "製品広告",
    "店舗",
    "企業広告",
  ]) {
    await create(text);
    if (text.includes("広告")) {
      await p.fill("[name=budget]", "6");
      await p.fill("[name=duration]", "4");
    }
    if (text === "法人向け卸売") {
      await sel("term", 26);
      await p.fill("[name=count]", "3");
      await p.fill("[name=contractCount]", "2");
      assert.match(await p.innerText("dialog"), /スポット目標 1個/);
    }
    if (text === "店舗") {
      await p.fill("[name=name]", "東京店");
      const goods = p.getByRole("group", { name: "取扱商品", exact: true });
      await goods.getByLabel("取扱商品を検索").fill("スマートフォン");
      await goods.locator('input[type="checkbox"][value="5"]').check();
      await p.getByText("製品別の品揃え（任意）", { exact: true }).click();
      await p.getByText("スマートフォン：品目全体", { exact: true }).click();
      const assortment = p.getByRole("group", {
        name: "スマートフォンの品揃え",
        exact: true,
      });
      await assortment
        .locator('input[type="checkbox"][value^="p:"]')
        .first()
        .check();
      await assortment
        .locator('input[type="checkbox"][value^="m:"]')
        .first()
        .check();
      await p.getByText("スマートフォン：2件指定", { exact: true }).waitFor();
    } else if (
      text !== "企業広告" &&
      (await p.inputValue("[name=item]")) !== "150"
    )
      throw Error(text);
    await click("割り当てる");
  }
  await click("次週へ");
  await p.locator("h1").filter({ hasText: "社長室" }).waitFor();
  await click("サプライチェーン");
  assert.equal(await p.locator(".worker").count(), 8);
  await click("市場分析へ");
  await p.getByText("市場分析　｜　前週の成約実績", { exact: true }).waitFor();
  assert.equal(await p.inputValue("[name=market]"), initialCategory);
  const allCount = await p.locator("[name=market] option").count();
  await p.getByRole("button", { name: /自社取扱市場/ }).click();
  assert.ok((await p.locator("[name=market] option").count()) < allCount);
  await click("市場絞り込みリセット");
  assert.equal(await p.locator("[name=market] option").count(), allCount);
  await click("サプライチェーン");
  assert.equal(await p.inputValue("[name=chainProduct]"), "150");
  await p.waitForSelector(".chainStage .stageArrow path");
  assert.equal(await p.locator(".chainStage").count(), 3);
  // Edges are visible-node relationships, not fixed coordinates. Ensure the
  // involved nodes are within their own scroll viewport at the desktop size.
  await p.setViewportSize({ width: 1366, height: 900 });
  await click("全折り畳み");
  await p.locator('[data-chain-node="product"]').scrollIntoViewIfNeeded();
  await p.locator('[data-chain-node="retail"]').scrollIntoViewIfNeeded();
  await p
    .locator('[data-chain-kind="material"]')
    .first()
    .scrollIntoViewIfNeeded();
  if (process.env.QA_SHOTS)
    await p.screenshot({ path: join(tmpdir(), "firm-chain-folded.png") });
  await p.waitForSelector('.chainConnections [data-edge="retail"] path', {
    state: "attached",
  });
  assert.ok(
    await p.locator('.chainConnections [data-edge^="material-"]').count(),
  );
  await p.setViewportSize({ width: 1180, height: 750 });
  await click("全展開");
  assert.match(await p.locator(".chainSummary").innerText(), /自社製品在庫/);
  const tradeRows = p.locator(".chainTradeRows");
  assert.ok(await tradeRows.count());
  for (const table of await tradeRows.all()) {
    const ids = await table
      .locator(".chainTradePartner")
      .evaluateAll((rows) => rows.map((row) => row.dataset.company));
    assert.equal(ids.length, new Set(ids).size);
    for (const row of await table.locator(".chainTradePartner").all()) {
      assert.equal(await row.locator("button.entity").count(), 1);
      assert.equal(await row.locator(".chainTradeNumber").count(), 2);
    }
  }
  const partnerDetail = p.locator(".chainPartnerToggle:visible").first();
  if (await partnerDetail.count()) {
    await partnerDetail.click();
    assert.equal(await partnerDetail.getAttribute("aria-expanded"), "true");
    await partnerDetail.click();
    assert.equal(await partnerDetail.getAttribute("aria-expanded"), "false");
  }
  assert.equal(
    await p.locator('[data-chain-node="retail"] .chainTradeRows').count(),
    0,
  );
  const store = p.locator('[data-chain-node="retail"] .chainWorker').first();
  assert.match(await store.innerText(), /前週販売 [0-9,]+個 \/ [0-9,]+万円/);
  assert.match(await store.innerText(), /店舗全体の前週売上 [0-9,]+万円/);
  assert.match(await store.innerText(), /東京店/);

  if (process.env.QA_SHOTS) {
    await p.setViewportSize({ width: 1506, height: 938 });
    await p.locator('[data-chain-node="wholesale"]').scrollIntoViewIfNeeded();
    await p.screenshot({ path: join(tmpdir(), "firm-chain-tidy.png") });
    await p.setViewportSize({ width: 1180, height: 750 });
  }
  assert.ok(
    await p.evaluate(() => {
      const el = document.querySelector('.content[data-page="7"]');
      return el.scrollHeight <= el.clientHeight + 2;
    }),
    "PCでは工程内スクロールに統一",
  );
  await click("契約一覧");
  const order = p.locator("tr").filter({ hasText: "卸売 Arc One" });
  await order.first().waitFor();
  assert.match(await order.first().innerText(), /商談中|成立|対案あり|拒否/);
  assert.match(await order.first().innerText(), /26週/);
  assert.match(await p.title(), /FIRM/i);
  assert.ok(p.url().startsWith(server.resolvedUrls.local[0]));
  assert.equal(await p.locator("vite-error-overlay").count(), 0);
  if (process.env.QA_SHOTS)
    await p.screenshot({ path: join(tmpdir(), "firm-contract.png") });
  await click("サプライチェーン");
  await p.waitForSelector("header button:not([disabled])");
  await click("財務・銀行");
  await click("開発・広報");
  await p.getByText("広報活動の比較").waitFor();
  await p
    .locator(".content")
    .getByText(/情報機器/)
    .first()
    .waitFor();
  await click("財務分析");
  await click("貸借対照表");
  await p.getByText("負債・純資産合計", { exact: true }).first().waitFor();
  await click("キャッシュフロー");
  await p.getByLabel("集計単位").selectOption("13");
  await p.getByText("期末現金残高", { exact: true }).first().waitFor();
  await click("経営指標");
  await p.getByLabel("集計単位").selectOption("52");
  await p.getByText("ROIC (%)", { exact: true }).first().waitFor();
  await click("銀行・設備");
  await click("設備・店舗");
  await p
    .getByText(/前週操業費/)
    .first()
    .waitFor();
  await click("資本政策へ");
  await p.getByText("上場条件").first().waitFor();
  await click("財務・銀行");
  await click("株式投資へ");
  await p.getByRole("button", { name: "上場銘柄" }).first().waitFor();
  await click("財務・銀行");
  await click("銀行");
  await click("借り入れる");
  await p.fill("[name=amount]", "100");
  await click("確定");
  p.once("dialog", (d) => d.dismiss());
  await click("タイトルへ");
  await click("手動セーブ");
  await click("新規保存");
  await click("タイトルへ");
  await click("ロードゲーム");
  await p.locator("dialog .saveList section button").first().waitFor();
  await p.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const request = indexedDB.open("firm");
      request.onsuccess = () => resolve(request.result);
    });
    const readTx = db.transaction("states");
    const request = readTx.objectStore("states").getAll();
    const values = await new Promise((resolve, reject) => {
      readTx.oncomplete = () => resolve(request.result);
      readTx.onabort = () => reject(readTx.error ?? Error("保存データの取得に失敗"));
    });
    // Current saves can be gzip blobs. Decode outside the IDB transaction,
    // then write the deliberately legacy string fixture for migration.
    const saves = await Promise.all(values.map(async (value) => JSON.parse(
      typeof value === "string" ? value : await new Response(
        value.stream().pipeThrough(new DecompressionStream("gzip"))
      ).text()
    )));
    if (saves.length !== 2) throw Error("オート・手動枠が必要です");
    const state = saves.find((g) => g.debt === 1100);
    if (!state || saves.every((g) => g.debt === 1100))
      throw Error("借入は手動枠のみ");
    delete state.seed;
    for (const unit of state.units) if (unit.task) delete unit.task.role;
    // Large worlds already used IndexedDB. Test legacy localStorage separately on a 20-company save.
    const tx = db.transaction(["states", "slots"], "readwrite");
    tx.objectStore("states").clear();
    tx.objectStore("slots").clear();
    tx.objectStore("states").put(JSON.stringify(state), state.id);
    const { id, name, week, cash } = state;
    tx.objectStore("slots").put({ id, name, week, cash });
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error ?? Error("保存データの移行に失敗"));
    });
    db.close();
  });
  await p.reload();
  await click("ロードゲーム");
  await p.locator("dialog .saveList section button").first().click();
  await click("次週へ");
  await p
    .getByText("通算第 " + (firstWeek + 7) + " 週", { exact: true })
    .first()
    .waitFor();
  await click("財務・銀行");
  await click("銀行・設備");
  assert.match(await p.innerText("main"), /借入残高\s+1,100 万円/);
  for (const name of [
    "組織",
    "製品・在庫",
    "市場情報",
    "週次報告",
    "サプライチェーン",
  ]) {
    await click(name);
    for (const width of [390, 1180]) {
      await p.setViewportSize({ width, height: 844 });
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth),
        width,
        name,
      );
    }
  }
  await sel("chainProduct", 150);
  if (process.env.QA_SHOTS) {
    await p.screenshot({ path: join(tmpdir(), "firm-assets.png") });
    await p.setViewportSize({ width: 390, height: 844 });
    await p.screenshot({ path: join(tmpdir(), "firm-narrow.png") });
    await p.setViewportSize({ width: 1180, height: 844 });
  }
  assert.equal(await p.locator(".worker").count(), 8);
  await click("全展開");
  await p
    .locator(".worker button.entity")
    .filter({ visible: true })
    .first()
    .click();
  await p.locator("dialog .portrait").first().click();
  await click("経歴・功績");
  await p.getByText("担当履歴", { exact: true }).waitFor();
  await p.keyboard.press("Escape");
  await p.getByText("ユニット詳細", { exact: false }).first().waitFor();
  await p.keyboard.press("Escape");
  await p
    .locator(".worker button.entity")
    .filter({ visible: true })
    .first()
    .click();
  await click("編成");
  await click("編成を更新");
  assert.equal(await p.inputValue("[name=chainProduct]"), "150");
  await p.locator(".worker .crest").filter({ visible: true }).first().click();
  await p.getByText("在籍メンバー", { exact: true }).waitFor();
  await p.keyboard.press("Escape");
  assert.equal(await p.inputValue("[name=chainProduct]"), "150");
  await click("Arc One");
  await p.getByRole("dialog").getByText("現在の製品ステータス").waitFor();
  const detail = p.getByRole("dialog");
  const overviewBounds = await detail.boundingBox();
  await detail.getByRole("button", { name: "原価・材料", exact: true }).click();
  assert.equal((await detail.boundingBox()).height, overviewBounds.height);
  await detail.getByText(/内製と外部調達/).waitFor();
  await detail.getByLabel(/試算数量/).fill("4");
  await detail.getByText("総コスト（万円/個）", { exact: true }).waitFor();
  await detail.getByText("追加負担（万円/個）", { exact: true }).waitFor();
  await detail.getByRole("button", { name: /＋10pt.*104 万円で取得/ }).click();
  await detail
    .getByText(/週 20pt/)
    .first()
    .waitFor();
  if (process.env.QA_SHOTS)
    await p.screenshot({ path: join(tmpdir(), "firm-cost.png") });
  await click("×");
  assert.equal(await p.inputValue("[name=chainProduct]"), "150");
  await click("製品・在庫");
  await p.locator(".content input[type=search]").first().fill("Arc One");
  await click("Arc One");
  assert.match(await p.innerText("dialog"), /認知度/);
  const productButton = (name) =>
    p.locator("dialog").getByRole("button", { name, exact: true }).click();
  const modalBounds = await p.locator("dialog[open]").boundingBox();
  await productButton("実績");
  await productButton("粗利益");
  await productButton("全期間・四半期");
  await p.getByText("集計末週", { exact: true }).waitFor();
  await productButton("沿革");
  assert.match(await p.innerText("dialog"), /開発完了/);
  await productButton("比較");
  assert.match(await p.innerText("dialog"), /比較対象/);
  for (const name of ["比較", "市場・販路", "原価・材料", "担当", "概要"]) {
    await productButton(name);
    const bounds = await p.locator("dialog[open]").boundingBox();
    assert.equal(bounds.width, modalBounds.width, name + ": width");
    assert.equal(bounds.height, modalBounds.height, name + ": height");
    assert.equal(bounds.y, modalBounds.y, name + ": vertical position");
  }
  await p
    .locator("dialog[open]")
    .getByRole("button", { name: /の市場分析へ/ })
    .click();
  assert.equal(await p.locator("dialog[open]").count(), 0);
  assert.equal(await p.inputValue("[name=market]"), initialCategory);
  await click("製品・在庫");
  await click("Arc One");
  await productButton("戦略");
  await p.fill("[name=directPrice]", "53");
  await productButton("価格を変更");
  await productButton("沿革");
  assert.match(await p.innerText("dialog"), /直販価格 53/);
  await productButton("戦略");
  await productButton("後継製品を開発");
  await p
    .locator("dialog")
    .getByText("後継製品の開発", { exact: false })
    .first()
    .waitFor();
  await click("×");
  await click("市場情報");
  await click("競合・シェア");
  await p.locator(".content button.entity").first().click();
  assert.match(await p.innerText("dialog"), /前週の市場評価/);
  await click("×");
  await click("組織");
  const lanes = p.locator(".roleLane");
  assert.deepEqual(
    await lanes.evaluateAll((nodes) => nodes.map((n) => n.dataset.role)),
    ["0", "1", "6", "2", "3", "5"],
  );
  await click("すべて折りたたむ");
  assert.equal(await p.locator(".station").count(), 0);
  await click("すべて展開");
  const sales = lanes.filter({ has: p.locator('.laneToggle [data-role="2"]') });
  await sales.locator(".laneToggle").click();
  assert.equal(await sales.locator(".station").count(), 0);
  assert.ok(await lanes.first().locator(".station").count());
  await sales.locator(".laneToggle").click();
  assert.equal(await sales.locator(".station").count(), 1);
  await click("人事・採用");
  await click("従業員");
  await click("人事");
  assert.equal(
    await p.getByRole("button", { name: "昇進", exact: true }).count(),
    0,
  );
  assert.equal(
    await p.getByRole("button", { name: "降格", exact: true }).count(),
    0,
  );
  assert.doesNotMatch(
    await p.innerText("dialog"),
    /人物プロフィール[^\n]*等級/,
  );
  assert.equal(
    await p.getByRole("button", { name: "評価", exact: true }).count(),
    0,
  );
  assert.doesNotMatch(await p.innerText("dialog"), /センス|成長性/);
  await click("評価・待遇");
  await click("昇給");
  await click("×");
  await click("組織・管理職");
  for (const [name, division, offset] of [
    ["第一部署", false, 0],
    ["第二部署", false, 0],
    ["販売事業部", true, 0],
  ]) {
    await click("組織新設");
    await p.fill("dialog input[name=name]", name);
    if (division) await sel("level", 1);
    for (let i = offset; i < offset + 2; i++)
      await p.locator("dialog input[type=checkbox]").nth(i).check();
    await click("保存");
    await p.getByText(name, { exact: true }).first().waitFor();
  }
  await click("組織");
  const branches = p.locator(".division > .branch");
  const first = branches.nth(0),
    second = branches.nth(1);
  const moved = await first.locator(".station .entity").first().innerText();
  await first
    .locator(".station")
    .first()
    .evaluate((el) => el.scrollIntoView({ block: "start" }));
  await first.locator(".station").first().dragTo(second.locator(".branchHead"));
  assert.equal(await second.locator(".station").count(), 3);
  const movedCard = second.locator(".station").filter({ hasText: moved });
  if ((await movedCard.getAttribute("data-expanded")) !== "true")
    await movedCard.locator(".stationToggle").click();
  await second
    .locator(".station")
    .filter({ hasText: moved })
    .getByRole("button", { name: "移動", exact: true })
    .click();
  await p.locator("dialog").getByText("第一部署", { exact: true }).click();
  assert.equal(await first.locator(".station").count(), 2);
  await second.locator(".addStation").click();
  await p.fill("dialog [name=unitName]", "予備班");
  await click("新設");
  await second.getByText("予備班", { exact: true }).waitFor();
  if (process.env.QA_SHOTS) {
    await click("すべて折りたたむ");
    await p.screenshot({ path: join(tmpdir(), "firm-org-folded.png") });
    await click("すべて展開");
    await p.screenshot({ path: join(tmpdir(), "firm-org-open.png") });
  }
  await click("企業・IPO");
  await click("資本政策");
  await p.getByText("上場条件").first().waitFor();
  await click("株式市場");
  const company = p.locator(".content table:visible tbody .stockNameActions > button:first-child").nth(1);
  const name = await company.innerText();
  await company.click();
  await click("企業実績");
  await click("貸借対照表");
  await p.getByText("資産合計", { exact: true }).first().waitFor();
  await click("企業沿革");
  await p
    .getByText(/年創業/)
    .first()
    .waitFor();
  await click("販売・取引");
  await click("取引履歴");
  await click("社長室");
  await click("企業・IPO");
  await p.getByText(name + "　取引履歴", { exact: false }).waitFor();
  assert.equal(
    await p.evaluate(() =>
      Object.keys(localStorage).some((k) => k.startsWith("firm:")),
    ),
    false,
  );
  await click("サプライチェーン");
  await p.setViewportSize({ width: 390, height: 844 });
  assert.equal(await p.evaluate(() => document.body.scrollWidth), 390);
  await click("財務・銀行");
  await p.getByRole("button", { name: "借り入れる" }).waitFor();
  await click("財務分析");
  await click("キャッシュフロー");
  await click("比較設定");
  await p.getByLabel("比較企業を検索").fill(name);
  await p.getByLabel("比較企業", { exact: true }).selectOption({ label: name });
  await click("明細");
  await click("期末現金残高");
  assert.equal(await p.evaluate(() => document.body.scrollWidth), 390);
  await click("組織");
  assert.equal(await p.evaluate(() => document.body.scrollWidth), 390);
  await click("すべて展開");
  await click("編成");
  await p.locator("dialog input:checked").first().uncheck();
  await click("編成を更新");
  assert.ok(
    await p
      .getByRole("button", { name: "割当", exact: true })
      .first()
      .isDisabled(),
  );
  const count = await p
    .getByRole("button", { name: "編成", exact: true })
    .count();
  await click("削除");
  await click("削除する");
  assert.equal(
    await p.getByRole("button", { name: "編成", exact: true }).count(),
    count - 1,
  );
  await click("製品・在庫");
  await click("自社製品");
  await click("Arc One");
  await productButton("戦略");
  await productButton("生産終了");
  await productButton("終了を確定");
  await productButton("販売終了");
  await productButton("終了を確定");
  await click("×");
  await click("販売終了");
  await click("Arc One");
  await productButton("沿革");
  assert.match(await p.innerText("dialog"), /販売終了/);
  assert.equal(await p.evaluate(() => document.body.scrollWidth), 390);
  await click("×");
  await click("ニュース");
  await p.selectOption("[aria-label=ニュース分類]", "製品");
  await p.selectOption("[aria-label=関係性]", "自社");
  await p.fill("[aria-label=記事を検索]", "Arc One");
  await p.locator(".newsTrail button").first().click();
  await p.locator("dialog .story").waitFor();
  await p.keyboard.press("Escape");
  await p.locator(".headline").filter({ hasText: "を発売" }).first().click();
  await p.locator(".story .portrait").first().click();
  await click("関連記事");
  await p
    .locator("dialog .headline")
    .filter({ hasText: "Arc One" })
    .first()
    .waitFor();
  await p.keyboard.press("Escape");
  await p.keyboard.press("Escape");
  await p.locator(".story .crest").first().click();
  await p.getByText("在籍メンバー", { exact: true }).waitFor();
  await p.keyboard.press("Escape");
  await p.locator(".story").getByText("Arc One", { exact: true }).click();
  await p.locator("dialog .product-life").waitFor();
  await p.keyboard.press("Escape");
  await p.locator(".story button").filter({ hasText: "市場" }).first().click();
  await p.locator("dialog [name=market]").waitFor();
  await p.keyboard.press("Escape");
  assert.equal(await p.inputValue("[aria-label=記事を検索]"), "Arc One");
  await click("絞り込みリセット");
  assert.equal(await p.inputValue("[aria-label=記事を検索]"), "");
  assert.equal(await p.inputValue("[aria-label=ニュース分類]"), "");
  assert.equal(await p.inputValue("[aria-label=関係性]"), "");
  assert.equal(await p.evaluate(() => document.body.scrollWidth), 390);
  await click("人事・採用");
  await click("採用・経歴");
  await click("雇用");
  await click("組織");
  await click("ユニット新設");
  await sel("role", 4);
  await p.locator("dialog [type=checkbox]").first().check();
  await click("新設");
  await click("すべて展開");
  await p
    .locator('.station[data-role="4"]')
    .getByText("割当", { exact: true })
    .first()
    .click();
  await sel("method", 1);
  await p.getByText(/次年度第1週/).waitFor();
  assert.equal(await p.getByLabel("募集職種").count(), 0);
  await p.getByLabel("目標人数").fill("20");
  await p.getByText(/開発（%）\s*6名/).waitFor();
  await p.getByText(/調達（%）\s*2名/).waitFor();
  await p.getByText(/営業（%）\s*5名/).waitFor();
  await p.getByLabel("目標人数").fill("1");
  await sel("method", 2);
  await p.getByText(/交渉期間は4週/).waitFor();
  await sel("method", 0);
  assert.equal(await p.getByLabel("目標人数").count(), 0);
  await p.getByLabel("経験品目").selectOption({ index: 1 });
  await p.getByLabel("経験条件").selectOption("required");
  await p.getByLabel("経験条件").selectOption("preferred");
  await p.getByLabel("経験品目").selectOption("");
  await p.getByLabel("提示年収（万円）").fill("780");
  await click("割り当てる");
  await click("次週へ");
  await p.locator("h1").filter({ hasText: "社長室" }).waitFor();
  await click("組織");
  await click("すべて展開");
  await click("採用状況");
  await p
    .getByText(/累計 2万円/)
    .last()
    .waitFor();
  await click("採用する");
  await p
    .locator("dialog")
    .getByText(/採用 1名/)
    .waitFor();
  await p.getByRole("button", { name: "募集を終了する" }).click();
  await p.getByRole("button", { name: "解除する" }).click();
  assert.deepEqual(errors, []);
} finally {
  await server.close();
  await b.close();
}
