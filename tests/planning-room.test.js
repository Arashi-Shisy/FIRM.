import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SessionContext } from "../src/components/ui.tsx";
import { PlanningRoom } from "../src/features/PlanningRoom.tsx";
import {
  capturePlanningScenario,
  clonePlanningScenario,
  employeeKey,
  hireKey,
  estimatePlanningScenario,
  planningScope,
  planningLimits,
  recurringPlanCost,
} from "../src/engine/planningRoom.ts";
import {
  loadPlanningScenarios,
  savePlanningScenarios,
  planningStorageKey,
} from "../src/storage/planningRoom.ts";
import { world } from "../src/engine/index.ts";
import { cashPlan } from "../src/engine/accounting.ts";
import {
  facility,
  install,
  packageFor,
  retail,
} from "../src/engine/facilities.ts";
import { productionPlan } from "../src/engine/planning.ts";

function initial() {
  const g = world("計画会社", 42, undefined, { companies: 20 });
  const id = 0;
  g.people[id].hired = true;
  g.people[id].known = true;
  g.people[id].skills[1] = 80;
  g.people[id].salary = 8;
  g.units = [
    {
      name: "素材生産",
      role: 1,
      ids: [id],
      facilityLine: "small",
      task: { role: 1, item: 0, target: 10, stock: 20, label: "生産" },
    },
  ];
  install(g, facility(g.items[0]));
  return g;
}
function estimate(g, s) {
  const result = estimatePlanningScenario(g, s);
  assert.equal(result.ok, true, JSON.stringify(result.issues));
  return result.estimate;
}

test("現状コピーは実計画・資金予測と一致し、本編は一切変化しない", () => {
  const g = initial();
  const before = JSON.stringify(g);
  const p = productionPlan(g);
  const s = capturePlanningScenario(g, "original", "現状案");
  const e = estimate(g, s);
  assert.deepEqual(e.finance, cashPlan(g));
  assert.equal(e.rows[0].productionCapacity, p.capacity.get(0));
  assert.equal(e.rows[0].production, p.planned.get(0));
  assert.equal(e.rows[0].stockTarget, p.targets.get(0));
  assert.equal(e.investment, 0);
  assert.equal(JSON.stringify(g), before);
});

test("仮人員・追加設備は現実に雇用/取得せず、給与・初期投資・能力に反映される", () => {
  const g = initial();
  const before = JSON.stringify(g);
  const original = capturePlanningScenario(g, "a", "現状案");
  const next = clonePlanningScenario(original, "b", "増産案");
  next.hires.push({
    key: "one",
    name: "仮採用",
    role: 1,
    ability: 80,
    salary: 9,
  });
  next.units.push({
    key: "new",
    name: "仮生産",
    role: 1,
    staff: [hireKey("one")],
    facilityLine: "small",
    task: { role: 1, label: "生産", item: 0, target: 10, stock: 40 },
  });
  next.additions.push({ key: facility(g.items[0]), size: "small", count: 1 });
  const a = estimate(g, original);
  const b = estimate(g, next);
  const lot = packageFor(facility(g.items[0]));
  assert.equal(b.finance.wages - a.finance.wages, 9);
  assert.equal(b.finance.maintenance - a.finance.maintenance, lot.fee);
  assert.equal(b.investment, lot.cost);
  assert.equal(b.cashAfterInvestment, g.cash - lot.cost);
  assert.equal(b.hypotheticalEmployees, 1);
  assert.equal(b.employees, 2);
  assert.ok(b.rows[0].productionCapacity > a.rows[0].productionCapacity);
  assert.equal(original.units.length, 1);
  assert.equal(original.hires.length, 0);
  assert.equal(JSON.stringify(g), before);
  const serialized = JSON.stringify(next);
  assert.deepEqual(estimate(g, JSON.parse(serialized)), b);
  b.rows[0].inventory = 99999; // numeric output is detached
  assert.equal(JSON.stringify(g), before);
});

test("仮設備を買えない計画は作成可能だが資金不足を明示し、現実資金を変えない", () => {
  const g = initial();
  const s = capturePlanningScenario(g, "a", "資金不足案");
  s.additions.push({ key: facility(g.items[0]), size: "large", count: 10 });
  const before = JSON.stringify(g);
  const e = estimate(g, s);
  assert.ok(e.cashAfterInvestment < 0);
  assert.ok(e.finance.forecast < 0);
  assert.ok(e.issues.some((x) => x.message.includes("初期資金")));
  assert.equal(JSON.stringify(g), before);
});

test("二重配置・仮職種不一致・退職者や移動した品目参照を拒否する", () => {
  const g = initial();
  const s = capturePlanningScenario(g, "a", "現状案");
  s.units.push({
    key: "new",
    name: "重複",
    role: 1,
    staff: [employeeKey(0)],
    task: { role: 1, label: "生産", item: 0 },
  });
  assert.equal(estimatePlanningScenario(g, s).ok, false);
  s.units.pop();
  s.hires.push({ key: "one", name: "仮営業", role: 2, ability: 60, salary: 8 });
  s.units[0].staff.push(hireKey("one"));
  assert.equal(estimatePlanningScenario(g, s).ok, false);
  s.units[0].staff.pop();
  const removed = structuredClone(g);
  removed.people[0].hired = false;
  assert.equal(estimatePlanningScenario(removed, s).ok, false);
  const shifted = structuredClone(g);
  shifted.items[0].name += "・変更";
  assert.equal(estimatePlanningScenario(shifted, s).ok, false);
  const other = structuredClone(g);
  other.id += "-other";
  assert.equal(estimatePlanningScenario(other, s).ok, false);
});

test("共有店舗と材料需要を計画に表示するが売上の確約にはしない", () => {
  const g = initial();
  g.people[1].hired = true;
  g.people[1].known = true;
  g.people[1].salary = 8;
  g.people[1].skills[3] = 80;
  const i = g.items.findIndex((p) => p.name === "スマートフォン");
  const j = g.items.findIndex((p) => p.name === "冷蔵庫");
  install(g, retail);
  g.units.push({
    name: "店舗",
    role: 3,
    ids: [1],
    facilityLine: "small",
    task: {
      role: 3,
      label: "店舗",
      name: "店舗",
      list: [i, j],
      rate: 105,
    },
  });
  const s = capturePlanningScenario(g, "a", "現状案");
  const p = productionPlan(g);
  const e = estimate(g, s);
  for (const id of [i, j]) {
    const row = e.rows.find((r) => r.item === id);
    assert.equal(row.retailCapacity, p.storeUnits.get(g.units[1]).get(id) ?? 0);
    assert.equal(row.need, p.needs.get(id) ?? 0);
    assert.ok(row.uncoveredAfterSpot <= row.uncoveredBeforeSpot);
  }
  assert.deepEqual(e.finance, cashPlan(g));
});

test("会社・世界・所有者別の端末保存、案の複製・復元・容量制限", () => {
  const g = initial();
  const scope = planningScope(g);
  const map = new Map();
  const store = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
  };
  const a = capturePlanningScenario(g, "a", "現在");
  const b = clonePlanningScenario(a, "b", "別案");
  b.notes = "候補";
  savePlanningScenarios("one", scope, [a, b], store);
  assert.deepEqual(
    loadPlanningScenarios("one", scope, store).scenarios,
    JSON.parse(JSON.stringify([a, b])),
  );
  assert.equal(loadPlanningScenarios("two", scope, store).scenarios.length, 0);
  assert.equal(
    loadPlanningScenarios("one", { ...scope, world: "other" }, store).scenarios
      .length,
    0,
  );
  assert.equal(
    loadPlanningScenarios("one", { ...scope, company: 0 }, store).scenarios
      .length,
    0,
  );
  assert.ok(planningStorageKey("one", scope).startsWith("firm-plan:"));
  assert.throws(() => savePlanningScenarios("one", scope, [a, a], store));
  assert.throws(() =>
    savePlanningScenarios(
      "one",
      scope,
      Array.from({ length: planningLimits.scenarios + 1 }, (_, i) => ({
        ...a,
        id: "x" + i,
      })),
      store,
    ),
  );
  map.set(planningStorageKey("one", scope), "broken");
  assert.match(
    loadPlanningScenarios("one", scope, store).warning,
    /読み込めません/,
  );
});

test("相手未定の仕入・販売目標は構想として表示し、確約取引・資金に混ぜない", () => {
  const g = initial();
  const s = capturePlanningScenario(g, "a", "販路構想");
  const a = estimate(g, s);
  s.units.push({
    key: "desk",
    name: "仮営業",
    role: 2,
    staff: [],
    unconfirmedTrade: [{ item: 0, count: 15 }],
  });
  const b = estimate(g, s);
  assert.equal(b.rows.find((r) => r.item === 0).unconfirmedSales, 15);
  assert.equal(b.rows.find((r) => r.item === 0).salesTarget, 0);
  assert.deepEqual(b.finance, a.finance);
});

test("固定支出の13/52週単純換算は初期投資や未確定売上を含めない", () => {
  const f = {
    wages: 20,
    maintenance: 3,
    interest: 2,
    forecast: 999,
    activities: 6,
  };
  assert.deepEqual(recurringPlanCost(f), {
    week: 25,
    quarter: 325,
    year: 1300,
  });
  const g = initial(),
    p = capturePlanningScenario(g, "a", "比較");
  p.additions.push({ key: facility(g.items[0]), size: "large", count: 1 });
  const e = estimate(g, p);
  assert.equal(
    e.recurring.week,
    e.finance.wages + e.finance.maintenance + e.finance.interest,
  );
  assert.equal(e.recurring.year, e.recurring.week * 52);
});

test("計画室の初期描画には独立した案、図、編集導線があり、本編のdispatchが呼ばれない", () => {
  const g = initial(),
    before = JSON.stringify(g);
  const no = () => {
    throw Error("本編操作禁止");
  };
  const html = renderToStaticMarkup(
    h(
      SessionContext.Provider,
      { value: { g, go: no, open: no, dispatch: no } },
      h(PlanningRoom),
    ),
  );
  assert.match(html, /机上計画・本編未反映/);
  assert.match(html, /生産・販売計画/);
  assert.match(html, /chainConnections/);
  assert.match(html, /計画対象品目・製品/);
  assert.equal(JSON.stringify(g), before);
});
