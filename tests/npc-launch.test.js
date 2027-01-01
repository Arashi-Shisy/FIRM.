import test from "node:test";
import assert from "node:assert/strict";
import { world, advance } from "../src/engine/index.ts";
import { firmState, companiesForWeek } from "../src/engine/business.ts";
import { developmentLaunch } from "../src/engine/npcLaunchOperations.ts";
import { start, note, strategy } from "../src/engine/lifecycle.ts";
import { announcementSnapshot } from "../src/engine/launchPlanning.ts";
import {
  npcLaunchDecision,
  shouldStageNPCLaunch,
} from "../src/engine/npcLaunch.ts";
import { indexFor, invalidateIndex } from "../src/engine/indexes.ts";
import { weeklyNews, staffSnapshot } from "../src/engine/news.ts";

const category = {
  name: "スマートフォン",
  price: 20,
  q: 80,
  group: "情報機器",
};
const ready = {
  salesCapacity: 10,
  producible: 10,
  cashHeadroom: 300,
  weeklyFixed: 50,
  openingCost: 100,
};
const product = () => ({
  ...category,
  name: "新製品",
  category: category.name,
  own: true,
  qty: 0,
  life: { ...start(20), launch: { completed: 20 } },
});

test("拡大開発は完成後に一度だけ編成し、同週発表した各社の担当経歴を残す", () => {
  const g = world("経営", 42, "test", { companies: 20 });
  g.week = 65;
  const events = new Map();
  for (let n = 0; n < 13; n++) {
    advance(g);
    for (const [id, f] of g.economy.firms.entries()) {
      const b = f.business;
      for (const [sku, p] of Object.entries(b.inventory)) {
        const plan = p.life?.launch;
        if (!plan) continue;
        if (!p.launched) {
          assert.equal(p.weekly?.sold ?? 0, 0);
          assert.ok(
            !g.economy.contracts.some((d) => d.seller === id && d.sku === +sku),
          );
        }
        const entries = b.management.events.filter(
          (e) => e.sku === +sku && e.text.includes("参入"),
        );
        assert.deepEqual(
          entries.map((e) => e.week),
          p.launched ? [p.launched] : [],
        );
        if (plan.announced !== g.week - 1) continue;
        assert.ok(plan.scheduled > plan.announced);
        assert.equal(
          b.units.filter((u) => u.task?.role === 1 && u.task.item === +sku)
            .length,
          1,
        );
        assert.equal(b.management.project?.name === p.name, false);
        const people = p.life.events.find((e) => e.text === "開発完了").people;
        for (const person of people)
          assert.equal(
            g.economy.profiles[person].career.filter((row) =>
              row.includes(p.name),
            ).length,
            1,
          );
        events.set(plan.announced, (events.get(plan.announced) ?? 0) + 1);
      }
    }
  }
  assert.ok([...events.values()].some((count) => count >= 2));
  const company = companiesForWeek(g, g.week).find((c) =>
    c.state.items.some((p) => p.launched && p.life?.launch),
  );
  const sku = company.state.items.findIndex(
    (p) => p.launched && p.life?.launch,
  );
  const items = company.state.items;
  const market = items.findIndex((p) => p.name === items[sku].category);
  assert.deepEqual(developmentLaunch(company, market, false, 10000), {
    predecessor: sku,
    prepareLaunch: true,
  });
  assert.deepEqual(developmentLaunch(company, market, false, 0), {
    predecessor: sku,
  });
  assert.deepEqual(developmentLaunch(company, market, true, 10000), {});
});

test("NPCの準備は創業前・低感応度・資金余裕不足に強制しない", () => {
  assert.equal(shouldStageNPCLaunch(category, false, 300, 50), true);
  assert.equal(shouldStageNPCLaunch(category, true, 300, 50), false);
  assert.equal(
    shouldStageNPCLaunch({ ...category, mat: true }, false, 300, 50),
    false,
  );
  assert.equal(
    shouldStageNPCLaunch({ ...category, name: "洗剤" }, false, 300, 50),
    false,
  );
  assert.equal(shouldStageNPCLaunch(category, false, 99, 50), false);
});

test("NPCは実販路と供給を確認し、発表の有無・資金と在庫によって予約を判断", () => {
  const p = product();
  assert.deepEqual(npcLaunchDecision(p, 20, { ...ready, salesCapacity: 0 }), {
    action: "wait",
  });
  assert.deepEqual(npcLaunchDecision(p, 24, { ...ready, salesCapacity: 0 }), {
    action: "blocked",
    reason: "販路不足",
  });
  assert.deepEqual(npcLaunchDecision(p, 24, { ...ready, producible: 0 }), {
    action: "blocked",
    reason: "供給不足",
  });
  assert.deepEqual(npcLaunchDecision(p, 20, ready), {
    action: "schedule",
    week: 22,
    announce: true,
    stockTarget: 10,
  });
  assert.deepEqual(npcLaunchDecision(p, 20, { ...ready, cashHeadroom: 0 }), {
    action: "schedule",
    week: 21,
    announce: false,
    stockTarget: 10,
  });
  p.qty = 10;
  assert.deepEqual(npcLaunchDecision(p, 20, ready), {
    action: "schedule",
    week: 21,
    announce: true,
    stockTarget: 10,
  });
  p.life.launch.announced = 20;
  assert.equal(npcLaunchDecision(p, 21, ready).announce, false);
  p.life.launch.scheduled = 22;
  assert.deepEqual(npcLaunchDecision(p, 21, ready), { action: "wait" });
  assert.equal(p.qty, 10);
});

test("他社の発表はプレイヤーの業績でなく発表主体の公表売上を参照し、ニュースは実イベントだけを掲載", () => {
  const g = world("発売", 42, undefined, { companies: 20 });
  advance(g);
  g.week = 21;
  const id = 0;
  g.economy.exchange[id].report = {
    week: 13,
    sales: 10000000,
    annual: 1,
    equity: 1,
    growth: 0,
  };
  const home = g.companies.length;
  g.economy.exchange[home].report = {
    week: 13,
    sales: 1,
    annual: 1,
    equity: 1,
    growth: 0,
  };
  const a = firmState(g, id, 20);
  const p = {
    ...product(),
    category: g.items[5].name,
    group: g.items[5].group,
  };
  const sku = a.items.push(p) - 1;
  note(p.life, 20, "開発完了");
  assert.notEqual(
    announcementSnapshot(a, p, id).materiality,
    announcementSnapshot(a, p, home).materiality,
  );
  strategy(a, { type: "product", item: sku, action: "schedule", week: 22 }, id);
  g.economy.firms[id].business.inventory[sku] = a.items[sku];
  weeklyNews(g, staffSnapshot(g));
  assert.ok(
    !g.news.some((x) => x.product?.company === id && x.product.sku === sku),
  );
  strategy(a, { type: "product", item: sku, action: "announce" }, id);
  const current = a.items[sku];
  assert.equal(
    current.life.launch.materiality,
    announcementSnapshot(a, p, id).materiality,
  );
  g.economy.firms[id].business.inventory[sku] = current;
  weeklyNews(g, staffSnapshot(g));
  const announcements = g.news.filter(
    (x) => x.key === "announce:" + id + "/" + sku,
  );
  assert.equal(announcements.length, 1);
  assert.match(announcements[0].body, /第22週/);
  assert.ok(
    !g.news.some((x) => x.key.startsWith("schedule:" + id + "/" + sku + "/")),
  );
  weeklyNews(g, staffSnapshot(g));
  assert.equal(
    g.news.filter((x) => x.key === "announce:" + id + "/" + sku).length,
    1,
  );
});

test("発売準備中の生産ユニットを公開の供給業者として数えない", () => {
  const g = world("仕入候補", 42, undefined, { companies: 20 });
  const id = 0,
    b = g.economy.firms[id].business;
  const item = g.items.findIndex((x) => !x.mat && x.name === "スマートフォン");
  assert.ok(item >= 0);
  const sku = g.items.length;
  b.inventory[sku] = {
    ...product(),
    category: g.items[item].name,
    group: g.items[item].group,
  };
  b.units = [
    {
      name: "準備工場",
      role: 1,
      ids: [],
      task: { role: 1, item: sku, label: "準備工場" },
    },
  ];
  invalidateIndex(g);
  assert.ok(!indexFor(g).sellers[item].includes(id));
  b.inventory[sku].launched = g.week;
  invalidateIndex(g);
  assert.ok(indexFor(g).sellers[item].includes(id));
});
