import test from "node:test";
import assert from "node:assert/strict";
import { world, advance, apply, restore } from "../src/engine/index.ts";
import { visibleNews, weeklyNews, staffSnapshot } from "../src/engine/news.ts";
import { catalogueOf, itemAt } from "../src/engine/lifecycle.ts";

test("人事発令は本人と自社に紐づき、他社視点では非公開。転職と引退は記録を残す", () => {
  const initial = world("人事", 42, undefined, { companies: 20 });
  const hired = apply(initial, { type: "hire", id: 48, salary: 20, job: 2 });
  assert.equal(initial.news.length, 1);
  assert.equal(hired.news[0].companies.length, 2);
  const promoted = apply(hired, {
    type: "group",
    index: 0,
    group: { name: "営業部", division: false, children: [], manager: 48 },
  });
  const article = promoted.news[0];
  assert.match(article.title, /営業部の管理職に就任/);
  assert.deepEqual(article.people, [48]);
  assert.equal(article.internal, promoted.companies.length);
  assert.equal(
    visibleNews({ ...promoted, controlledId: 0 }).includes(article),
    false,
  );
  promoted.economy.profiles[48].age = 65;
  advance(promoted);
  assert.ok(
    promoted.news.some(
      (a) => a.people?.includes(48) && a.title.includes("引退"),
    ),
  );
});
test("実際の開発と終売から記事を生成し、開発者、製品、市場をたどれる", () => {
  let g = world("光", 42, undefined, { companies: 20 });
  g = apply(g, { type: "hire", id: 0 });
  g = apply(g, { type: "team", name: "開発", role: 0, ids: [0] });
  g = apply(g, {
    type: "assign",
    index: 0,
    task: { role: 0, name: "星", item: 5, label: "開発" },
  });
  while (!g.units[0].task.done && g.week < 15) advance(g);
  const article = g.news.find(
    (a) => a.key.startsWith("launch:") && a.title.includes("星"),
  );
  assert.equal(article.market, 5);
  assert.deepEqual(article.people, [0]);
  assert.equal(itemAt(g, article.product).name, "星");
  assert.match(article.body, /参入/);
  g = apply(g, { type: "product", item: article.product.sku, action: "end" });
  assert.match(g.news[0].title, /販売を終了/);
  const save = restore(JSON.parse(JSON.stringify(g)));
  assert.deepEqual(save.news, g.news);
  advance(save);
  assert.equal(save.news.filter((a) => a.key === article.key).length, 1);
});
test("他社の販売と決算は公表週まで掲載しない。配信週と発生週を区別する", () => {
  const g = world("試験", 42, undefined, { companies: 20 }),
    ref = catalogueOf(g, 0)[0],
    life = itemAt(g, ref).life;
  // Start just below a publication milestone independent of pre-game production.
  life.total[2] = 99;
  g.economy.trades.push({
    week: 1,
    from: g.name,
    to: g.companies[0].name,
    qty: 1,
    item: 0,
  });
  for (let i = 0; i < 12; i++) advance(g);
  assert.ok(
    !g.news.some((a) => a.section === "決算" || a.key.startsWith("sales:")),
  );
  const event = life.events.findLast(
    (e) => e.week > 0 && e.text.startsWith("累計販売"),
  );
  advance(g);
  const sales = g.news.find((a) => a.key === "sales:0/" + ref.sku);
  assert.ok(g.news.some((a) => a.section === "決算" && a.internal == null));
  assert.ok(event);
  assert.equal(sales.occurred, event.week);
  assert.equal(sales.week, 13);
  assert.ok(sales.relations.includes("取引先"));
  const keys = g.news.map((a) => a.week + "-" + a.key);
  weeklyNews(g, staffSnapshot(g));
  assert.deepEqual(
    g.news.map((a) => a.week + "-" + a.key),
    keys,
  );
});
test("旧セーブには過去記事を補わず、重要記事は104週を超えて保持", () => {
  const g = world("保存", 42, undefined, { companies: 20 });
  const legacy = structuredClone(g);
  delete legacy.news;
  const migrated = restore(legacy);
  assert.deepEqual(visibleNews(migrated), []);
  advance(migrated);
  advance(g);
  assert.equal(migrated.seed, g.seed);
  assert.deepEqual(migrated.history, g.history);
  for (let i = 0; i < 106; i++) advance(g);
  assert.ok(g.news.some((a) => a.key === "founding"));
  assert.ok(!g.news.some((a) => a.week < 4 && a.importance === 1));
});
