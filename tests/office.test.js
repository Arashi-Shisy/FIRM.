import test from "node:test";
import assert from "node:assert/strict";
import { apply, advance, world, restore } from "../src/engine/index.ts";
import { briefing } from "../src/features/briefing.ts";
test("凪の報告は発令・週次損益・支払見通しに追随し、旧セーブでも閲覧できる", () => {
  let g = world("社長室", 42, undefined, { companies: 20 });
  assert.equal(briefing(g)[0].mood, "normal");
  g = apply(g, { type: "hire", id: 0, salary: 400 });
  g = apply(g, {
    type: "group",
    index: 0,
    group: { name: "経営企画部", division: false, children: [], manager: 0 },
  });
  assert.equal(briefing(g)[0].mood, "happy");
  assert.deepEqual(briefing(g)[0].article.people, [0]);
  advance(g);
  assert.equal(briefing(g)[0].mood, "serious");
  assert.ok(!briefing(g).some((r) => r.article?.key.startsWith("manager:")));
  advance(g);
  assert.equal(briefing(g)[0].mood, "worried");
  delete g.news;
  const loaded = restore(g);
  assert.deepEqual(briefing(loaded)[0].action, ["資金計画", "bank"]);
  advance(loaded);
  assert.match(briefing(loaded)[0].text, /倒産/);
  assert.deepEqual(briefing(loaded)[0].action, ["最終決算", "finance"]);
});

import {
  investmentTip,
  expression,
  assignmentTip,
  hiring,
  bankTip,
} from "../src/features/advice.ts";
test("助言は入力に追随し能力を推定範囲で示して会社の状態を維持する", () => {
  const g = world("補佐", 42, undefined, { companies: 20 });
  const before = JSON.stringify(g);
  assert.match(hiring(g, 10, 2, 0), /\d+〜\d+点（推定）/);
  assert.doesNotMatch(hiring(g, 10, 2, 0), /生産は\d+点です/);
  assert.notEqual(bankTip(g, 100), bankTip(g, 200));
  assert.match(assignmentTip(g, 5, 2, 4, 12, 13, false, 0, 0, 0), /624万円/);
  assert.match(assignmentTip(g, 5, 5, 4, 0, 0, false, 6, 13, 0), /78万円/);
  assert.match(assignmentTip(g, 5, 1, 0, 0, 0, false, 0, 0, 0), /休止/);
  assert.equal(JSON.stringify(g), before);
});
test("凪の表情を報告の意味で選ぶ", () => {
  assert.equal(expression({ label: "倒産" }), "sad");
  assert.equal(
    expression({ mood: "happy", article: { key: "ipo:10" } }),
    "joy",
  );
  assert.equal(expression({ mood: "happy", label: "契約成立" }), "happy");
  assert.equal(expression({ mood: "worried" }), "worried");
  assert.equal(
    expression({ mood: "normal", action: ["採用へ", "hire"] }),
    "suggest",
  );
  assert.equal(expression({ mood: "normal" }), "normal");
});

import { facility, install } from "../src/engine/facilities.ts";
test("凪は契約・在庫・設備枠に応じて週産を調整し、設備を操作しない", () => {
  const g = world("助言", 42, undefined, { companies: 20 });
  const x = g.items[5],
    key = facility(x);
  install(g, key);
  assert.match(investmentTip(g, key), /縮小/);
  x.qty = 0;
  x.weekly = { sold: 3, revenue: 60 };
  g.economy.markets[5].supply = 100;
  const tip = () => assignmentTip(g, 5, 1, 4, 0, 0, false, 0, 0, 0);
  assert.match(tip(), /週産上限0個/); // no crew
  g.people[0].skills[1] = 96;
  g.economy.profiles[0].familiarity = { 1: { スマートフォン: 100 } };
  g.units = [
    {
      role: 1,
      name: "第一班",
      ids: [0],
      task: { role: 1, item: 5, label: "生産" },
    },
  ];
  assert.match(tip(), /^目標在庫8個、週産上限5個/);
  g.economy.contracts.push({
    seller: g.companies.length,
    buyer: 0,
    sku: 5,
    item: 5,
    status: "active",
    count: 9,
  });
  assert.match(tip(), /目標在庫18個、週産上限10個/);
  x.qty = 18;
  const before = structuredClone(g);
  assert.match(tip(), /週産上限0個/);
  assert.match(assignmentTip(g, 5, 3, 1, 0, 0, false, 0, 0, 0), /倍率105%/);
  assert.deepEqual(g, before);
});
test("凪は開発予測、広告在庫と資金余力から投資と見送りを提案する", () => {
  const g = world("投資", 42, undefined, { companies: 20 });
  const dev = (fee) =>
    assignmentTip(g, 5, 0, 1, 0, 0, false, 0, 0, 0, { q: 50, fee, weeks: 5 });
  const ad = () => assignmentTip(g, 5, 5, 1, 0, 0, false, 6, 13, 0);
  g.items[5].qty = 0;
  assert.match(ad(), /見送り/);
  g.items[5].qty = 6;
  assert.match(ad(), /^週3万円で6週/);
  assert.match(dev(12), /60万円/);
  assert.match(dev(18), /90万円/);
  assert.match(hiring(g, 10, 2).split("\n")[0], /1人を目安/);
  assert.match(bankTip(g, 0), /追加借入は見送り/);
  g.cash = 1;
  const before = structuredClone(g);
  for (const tip of [dev(12), ad(), hiring(g, 10, 2)])
    assert.match(tip, /見送り/);
  assert.deepEqual(g, before);
});

import { skill } from "../src/engine/catalog.ts";
import { forecast, throughput } from "../src/engine/design.ts";
import { offers } from "../src/engine/partners.ts";

test("新規・編集中の単独仕入は予定数量から在庫と入荷契約を差し引く", () => {
  const g = world("商社", 42, undefined, { companies: 20 });
  const id = 5;
  const quote = offers(g, id, true)[0];
  const task = {
    role: 6,
    label: "仕入",
    company: quote.company,
    item: id,
    buy: true,
    count: 3,
  };
  g.units = [{ role: 6, name: "調達", ids: [0] }];
  const tip = () =>
    assignmentTip(g, id, 6, 3, quote.price, 0, true, 0, 0, 0, undefined, {
      index: 0,
      task,
    });
  assert.match(tip(), /^[^\n]+万円で週3個/);
  g.units[0].task = { ...task, count: 1 };
  g.items[id].qty = 1;
  g.economy.contracts.push({
    buyer: g.companies.length,
    seller: quote.company,
    item: id,
    status: "pending",
    count: 1,
  });
  const before = structuredClone(g);
  assert.match(tip(), /^[^\n]+万円で週1個/);
  assert.deepEqual(g, before);
  g.items[id].qty = 2;
  assert.match(tip(), /見送り/);
});

test("週産は編集中の設備取得・人員・共有配分・在庫目標で制限する", () => {
  const g = world("工場", 42, undefined, { companies: 20 });
  const x = g.items[5];
  x.weekly = { sold: 30, revenue: 300 };
  const task = { role: 1, label: "生産", item: 5, target: 99, stock: 100 };
  g.units = [
    { role: 1, name: "生産", ids: [0] },
    { role: 1, name: "別班", ids: [1], task: { ...task } },
  ];
  g.people[0].skills[1] = 84;
  g.people[1].skills[1] = 84;
  for (const id of [0, 1])
    g.economy.profiles[id].familiarity = { 1: { スマートフォン: 100 } };
  const tip = (install, changes = {}) =>
    assignmentTip(
      g,
      5,
      1,
      changes.target ?? 99,
      0,
      0,
      false,
      0,
      0,
      0,
      undefined,
      { index: 0, task: { ...task, ...changes }, install },
    );
  const before = structuredClone(g);
  const max = throughput(x, skill(g, g.units[0], 5) * 0.85, 0);
  assert.match(tip(""), /週産上限0個/);
  assert.match(tip("small"), new RegExp("週産上限" + Math.min(10, max) + "個"));
  assert.match(tip("large"), new RegExp("週産上限" + max + "個"));
  assert.match(tip("large", { stock: 2 }), /週産上限2個/);
  assert.match(tip("large", { target: 1 }), /週産上限1個/);
  assert.deepEqual(g, before);
  install(g, facility(x));
  g.units[0].task = { ...task }; // legacy shared allocation
  assert.match(tip(""), /週産上限5個/);
});

test("引き抜きの推薦給与は提示額や推定能力から独立し、現年収と余力に追随する", () => {
  const g = world("採用", 42, undefined, { companies: 20 });
  g.people[0].salary = 10;
  g.economy.profiles[0].preference = 1;
  const tip = (pay) => hiring(g, pay, 1, 0, 1);
  assert.match(tip(90), /^週給11万円/);
  assert.match(tip(90), /\d+〜\d+点（推定）/);
  g.people[0].skills[1] = 100;
  const before = structuredClone(g);
  assert.match(tip(5), /^週給11万円/);
  assert.deepEqual(g, before);
  g.people[0].salary = 12;
  assert.match(tip(5), /^週給13万円/);
  g.cash = 120;
  assert.match(tip(5), /^週給12万円/);
  g.cash = 119;
  assert.match(tip(5), /見送り/);
});

test("開発変更は推奨条件で予測し直し、変更後の残費用で判断する", () => {
  const g = world("開発", 42, undefined, { companies: 20 });
  const task = {
    role: 0,
    label: "開発",
    item: 5,
    focus: -4,
    effort: 0,
    investment: 8,
    progress: 20,
  };
  g.units = [{ role: 0, name: "開発", ids: [0], task }];
  g.people[0].skills[0] = 5;
  const m = g.economy.markets[5];
  m.average = g.items[5].price;
  m.products = [
    {
      ref: { company: 0, sku: 5 },
      name: "競合製品",
      maker: "競合店",
      performance: 150,
      reliability: 70,
      price: 12,
      supply: 5,
      sold: 3,
      bySegment: [1, 1, 1, 0],
    },
  ];
  const ability = skill(g, g.units[0]);
  const current = forecast(g, task, ability);
  const next = forecast(
    g,
    { ...task, focus: 3, effort: 2, investment: 18 },
    ability,
  );
  const tip = () =>
    assignmentTip(g, 5, 0, 1, 0, 0, false, 0, 0, 0, current, {
      index: 0,
      task,
    });
  const cost = next.fee * next.weeks;
  assert.ok(next.weeks > current.weeks && cost > 100);
  const before = structuredClone(g);
  assert.ok(
    tip().includes(`約${next.weeks}週、性能${next.q}点、直接費${cost}万円`),
  );
  assert.deepEqual(g, before);
  g.cash = cost - 1;
  assert.match(tip(), /余力-1万円。余力を超えるのでこの変更は見送り/);
});

test("開発助言は市場最高、SKU別中央値、入力案との性能差、需給を比較する", () => {
  const g = world("競争", 42, undefined, { companies: 20 });
  const m = g.economy.markets[5];
  const product = (name, performance, company, sku, supply = 10) => ({
    ref: { company, sku },
    name,
    maker: "店",
    performance,
    reliability: 70,
    price: 15,
    supply,
    sold: 5,
    bySegment: [1, 2, 1, 1],
  });
  m.products = [
    product("最高製品", 120, 0, 5),
    product("同じ製品、別店舗", 120, 0, 5),
    product("普及製品", 80, 1, 5),
    product("自社製品", 140, g.companies.length, 25),
    product("未供給", 200, 2, 5, 0),
  ];
  m.demand = 50;
  m.supply = 40;
  m.average = 15;
  const tip = (q) =>
    assignmentTip(g, 5, 0, 1, 0, 0, false, 0, 0, 0, { q, fee: 12, weeks: 5 });
  const before = structuredClone(g);
  assert.match(tip(90), /店頭最高性能：140点（自社製品、15万円\/個）/);
  assert.match(tip(90), /掲載製品2種の中央値：100点/);
  assert.match(tip(90), /完成予測90点（市場最高比50点下・競合中央値比10点下）/);
  assert.match(tip(110), /市場最高比30点下・競合中央値比10点上/);
  assert.match(tip(140), /市場最高比同水準/);
  assert.match(tip(150), /市場最高比10点上/);
  assert.match(tip(90), /需要50個\/週、供給40個\/週/);
  assert.deepEqual(g, before);
  m.products = [];
  assert.match(tip(90), /比較材料はまだありません/);
  assert.doesNotMatch(tip(90), /NaN|最高性能：0点/);
});
