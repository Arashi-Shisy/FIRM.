import test from "node:test";
import assert from "node:assert/strict";
import { world, apply, advance, restore } from "../src/engine/index.ts";
import { cashPlan, A, playerBook } from "../src/engine/accounting.ts";
import { recruitment } from "../src/engine/recruitment.ts";
import { briefing } from "../src/features/briefing.ts";
import { bankTip } from "../src/features/advice.ts";

function setup() {
  let g = world("計画", 42, undefined, { companies: 20 });
  for (const [id, role] of [0, 5, 4].entries()) {
    g = apply(g, { type: "hire", id });
    g = apply(g, { type: "team", name: "班" + id, role, ids: [id] });
  }
  g = apply(g, {
    type: "assign",
    index: 0,
    task: { role: 0, item: 5, name: "一号", label: "開発", investment: 24 },
  });
  g = apply(g, {
    type: "assign",
    index: 1,
    task: { role: 5, mode: 1, label: "企業広報", budget: 17, duration: 2 },
  });
  g = apply(g, { type: "assign", index: 2, task: recruitment(g, 0, 1, 5, 12) });
  return g;
}
test("割当済みの開発・広報・採用活動費を含めると、売買のない週の実際の現金に一致", () => {
  const g = setup();
  const state = structuredClone(g);
  const plan = cashPlan(g);
  assert.deepEqual(g, state);
  assert.equal(plan.research, 24);
  assert.equal(plan.advertising, 17);
  assert.equal(plan.recruiting, 2);
  assert.equal(plan.activities, 43);
  assert.equal(plan.forecast, plan.fixedForecast - 43);
  const editing = cashPlan(g, 0);
  assert.equal(editing.forecast, plan.forecast + 24);
  assert.equal(editing.wages, plan.wages);
  const loaded = restore(JSON.parse(JSON.stringify(g)));
  assert.deepEqual(cashPlan(loaded), plan);
  advance(g);
  assert.equal(g.cash, plan.forecast);
  const row = g.book.weeks.at(-1);
  assert.equal(row[A.Research], 24);
  assert.equal(row[A.Ads], 17);
  assert.equal(row[A.Admin], 2 + plan.maintenance);
});
test("完了・未配属・終了済み・旧方式の無料調査は費用に含めない", () => {
  const g = setup();
  g.units[0].task.done = true;
  g.units[1].task.elapsed = 2;
  g.units[2].task.campaign.result = "完了";
  assert.equal(cashPlan(g).activities, 0);
  g.units[0].task.done = false;
  g.units[0].ids = [];
  delete g.units[2].task.campaign;
  assert.equal(cashPlan(g).activities, 0);
  g.units[1].task = {
    role: 5,
    mode: 0,
    item: 5,
    label: "終了品",
    budget: 8,
    duration: 2,
  };
  g.items[5].life = { salesEnd: g.week };
  assert.equal(cashPlan(g).activities, 0);
});
test("新卒・中途・ヘッドハンティングの活動費、未設定時の標準開発費・広報費を反映", () => {
  const g = setup();
  delete g.units[0].task.investment;
  g.units[0].task.effort = 2;
  delete g.units[1].task.budget;
  g.units[2].task.campaign.mode = 2;
  let plan = cashPlan(g);
  assert.deepEqual(
    [plan.research, plan.advertising, plan.recruiting],
    [18, 5, 4],
  );
  g.units[2].task.campaign.mode = 1;
  plan = cashPlan(g);
  assert.equal(plan.recruiting, 2);
});
test("有効な未発信IRを1回だけ計上し、発信後・対象なしは除外する", () => {
  const g = setup();
  g.book = playerBook(g);
  g.items.push({
    name: "新商品",
    category: g.items[5].name,
    price: 20,
    q: 80,
    own: true,
    launched: g.week,
  });
  const key = "launch" + (g.items.length - 1);
  g.units[1].task = { role: 5, mode: 2, message: key, label: "IR", budget: 6 };
  g.units.push({ ...g.units[1], task: { ...g.units[1].task, budget: 9 } });
  assert.equal(cashPlan(g).advertising, 6);
  g.publicity = { fame: 0, released: { [key]: g.week } };
  assert.equal(cashPlan(g).advertising, 0);
});
test("確定支払い不足と活動費不足を凪が区別して伝える", () => {
  const g = setup();
  g.book = playerBook(g);
  const plan = cashPlan(g);
  g.cash = g.book.balance[A.Cash] = g.cash - plan.fixedForecast + 10;
  assert.equal(cashPlan(g).fixedForecast, 10);
  assert.equal(cashPlan(g).forecast, -33);
  assert.match(briefing(g)[0].text, /確定支払いは可能.*活動が休止/);
  assert.match(bankTip(g, 0), /計画支出は反映済み|支払いに不足/);
  g.cash -= 20;
  g.book.balance[A.Cash] = g.cash;
  assert.match(briefing(g)[0].text, /確定支払いを反映すると、10万円不足/);
});
