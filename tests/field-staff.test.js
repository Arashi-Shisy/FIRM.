import test from "node:test";
import assert from "node:assert/strict";
import { seedWorld, world } from "../src/engine/catalog.ts";
import { apply, restore } from "../src/engine/commands.ts";
import { directView } from "../src/engine/groupControl.ts";
import { firmState } from "../src/engine/business.ts";
import { encode, decode } from "../src/storage/cloud.ts";
import {
  auditFieldStaffWorld,
  createFieldLaborPool,
  economyScale,
  emptyFieldCohort,
  fieldStaffManagement,
  fieldStaffMastery,
  fieldStaffPayroll,
  hireFieldStaff,
  leaveFieldStaff,
  observeFieldStaffWork,
  planFieldStaff,
  reallocateFieldStaff,
} from "../src/engine/fieldStaff.ts";

const cohort = (count, experience = 0, itemExperience = {}, mastery = {}) => ({
  count,
  experience,
  itemExperience,
  mastery,
});
const poolOf = (production = 100, retail = 40) =>
  createFieldLaborPool({ 1: cohort(production), 3: cohort(retail) });
const request = (count, weeklyPayrollBudget = 10000, week = 1) => ({
  count,
  weeklyPayrollBudget,
  week,
});

test("生産・小売だけに現場スタッフを設定し、空の既存ユニットは給与なし", () => {
  assert.deepEqual(planFieldStaff(1, undefined, 10, 4), {
    ...emptyFieldCohort(),
    target: 10,
    weeklyWage: 4,
  });
  assert.equal(fieldStaffPayroll(3), 0);
  for (const role of [0, 2, 4, 5, 6])
    assert.throws(() => planFieldStaff(role, undefined, 10, 4), /生産・小売/);
  assert.throws(() => planFieldStaff(1, undefined, -1, 4));
  assert.throws(() => planFieldStaff(3, undefined, 2, 0));
  assert.throws(() => planFieldStaff(1, undefined, 2.1, 4));
  assert.throws(() => planFieldStaff(1, undefined, 2, Infinity));
  assert.throws(() => createFieldLaborPool({ 1: cohort(-5), 3: cohort(2) }));
  assert.throws(() => createFieldLaborPool({ 1: cohort(0, 1), 3: cohort(2) }));
  assert.throws(() =>
    createFieldLaborPool({ 1: cohort(1, 2, { A: 3 }), 3: cohort(2) }),
  );
  assert.throws(() =>
    createFieldLaborPool({ 1: cohort(1, 2, {}, { A: 110 }), 3: cohort(2) }),
  );
});

test("拡張世界の直接習熟度には正の品目経験が必要で、分数経験を保守的に扱う", () => {
  assert.throws(
    () =>
      createFieldLaborPool({ 1: cohort(1, 2, {}, { A: 10 }), 3: cohort(2) }),
    /品目経験がありません/,
  );
  assert.doesNotThrow(() =>
    createFieldLaborPool({
      1: cohort(1, 0.125, { A: 0.125 }, { A: 0.5 }),
      3: cohort(2),
    }),
  );
  // The total of two large cohorts remains exact even if a subnormal average underflows.
  const from = {
    ...planFieldStaff(1, undefined, 1, 1),
    ...cohort(1, Number.MIN_VALUE, { A: Number.MIN_VALUE }, { A: 1 }),
  };
  const to = { ...planFieldStaff(1, undefined, 10, 1), ...cohort(9) };
  const moved = reallocateFieldStaff(1, from, 1, to, 1, 1);
  assert.equal(moved.from.count + moved.to.count, 10);
  assert.equal(Object.hasOwn(moved.to.itemExperience, "A"), false);
  assert.equal(Object.hasOwn(moved.to.mastery, "A"), false);
});

test("採用は募集枠・有限労働人口・週給予算のすべてを満たす", () => {
  const pool = poolOf(7, 12);
  const s = planFieldStaff(1, undefined, 8, 4);
  const prior = structuredClone({ s, pool });
  const first = hireFieldStaff(1, s, pool, request(30, 20));
  assert.equal(first.count, 5);
  assert.equal(first.staff.count, 5);
  assert.equal(first.staff.last.hired, 5);
  assert.equal(first.pool[1].available.count, 2);
  assert.equal(first.pool[3].available.count, 12);
  assert.equal(fieldStaffPayroll(1, first.staff), 20);
  const second = hireFieldStaff(1, first.staff, first.pool, request(30, 1000));
  assert.equal(second.count, 2);
  assert.equal(second.staff.last.hired, 7);
  assert.equal(second.pool[1].available.count, 0);
  const next = hireFieldStaff(1, second.staff, second.pool, request(30, 1000));
  assert.strictEqual(next.staff, second.staff);
  const retail = hireFieldStaff(
    3,
    planFieldStaff(3, undefined, 2, 5),
    second.pool,
    request(30, 1000),
  );
  assert.equal(retail.count, 2);
  assert.equal(retail.pool[3].available.count, 10);
  assert.deepEqual({ s, pool }, prior);
  assert.throws(() => hireFieldStaff(2, s, pool, request(1)));
  assert.throws(() => hireFieldStaff(1, s, pool, request(-1)));
  assert.throws(() => hireFieldStaff(1, s, pool, request(1, -1)));
});

test("役割別プールへの離職・再採用・再配置は人数と平均経験を保存する", () => {
  let pool = createFieldLaborPool({
    1: cohort(10, 10, { スマートフォン: 10 }, { スマートフォン: 80 }),
    3: cohort(3),
  });
  let a = planFieldStaff(1, undefined, 6, 4);
  let b = planFieldStaff(1, undefined, 10, 5);
  ({ pool, staff: a } = hireFieldStaff(1, a, pool, request(6)));
  assert.equal(a.mastery.スマートフォン, 80);
  a = observeFieldStaffWork(
    1,
    a,
    [{ category: "スマートフォン", share: 1 }],
    1,
  );
  assert.equal(a.experience, 11);
  assert.equal(a.itemExperience.スマートフォン, 11);
  assert.ok(a.mastery.スマートフォン > 80);
  ({ pool, staff: b } = hireFieldStaff(1, b, pool, request(2)));
  const weightedSum = (a, b, p, getter) =>
    a.count * getter(a) + b.count * getter(b) + p.count * getter(p);
  const before = [
    (x) => x.experience,
    (x) => x.mastery.スマートフォン,
    (x) => x.itemExperience.スマートフォン,
  ].map((getter) => weightedSum(a, b, pool[1].available, getter));
  const moved = reallocateFieldStaff(1, a, 1, b, 3, 2);
  a = moved.from;
  b = moved.to;
  assert.equal(a.count, 3);
  assert.equal(b.count, 5);
  assert.equal(a.last.sent, 3);
  assert.equal(b.last.received, 3);
  assert.ok(b.experience > 10 && b.experience < 11);
  assert.equal(fieldStaffMastery(1, b, "洗濯洗剤"), 0);
  assert.ok(fieldStaffMastery(1, b, "タブレット") > 0);
  ({ pool, staff: b } = leaveFieldStaff(1, b, pool, 4, 2));
  assert.equal(b.last.left, 4);
  assert.equal(pool[1].available.count, 6);
  assert.equal(a.count + b.count + pool[1].available.count, pool[1].population);
  const after = [
    (x) => x.experience,
    (x) => x.mastery.スマートフォン,
    (x) => x.itemExperience.スマートフォン,
  ].map((getter) => weightedSum(a, b, pool[1].available, getter));
  after.forEach((v, i) => assert.ok(Math.abs(v - before[i]) < 1e-8));
  assert.throws(() => leaveFieldStaff(1, b, pool, 9, 2));
  assert.throws(() => reallocateFieldStaff(1, a, 3, b, 1, 2));
  assert.throws(() => reallocateFieldStaff(1, a, 1, b, 4, 2));
  assert.throws(() => leaveFieldStaff(1, a, pool, 1, 0));
});

test("混載の週次実働は1週内を分配し、品目経験を重複または無料付与しない", () => {
  const start = hireFieldStaff(
    3,
    planFieldStaff(3, undefined, 20, 5),
    poolOf(),
    request(20),
  ).staff;
  const exposures = [
    { category: "スマートフォン", share: 0.25 },
    { category: "タブレット", share: 0.75 },
  ];
  const next = observeFieldStaffWork(3, start, exposures, 1);
  assert.deepEqual(next, observeFieldStaffWork(3, start, exposures, 1));
  assert.equal(next.experience, 1);
  assert.deepEqual(next.itemExperience, {
    スマートフォン: 0.25,
    タブレット: 0.75,
  });
  assert.ok(next.mastery.スマートフォン < next.mastery.タブレット);
  assert.equal(Object.hasOwn(next.mastery, "洗濯洗剤"), false);
  assert.throws(() =>
    observeFieldStaffWork(
      3,
      start,
      [...exposures, { category: "洗濯洗剤", share: 0.5 }],
      1,
    ),
  );
  assert.throws(() =>
    observeFieldStaffWork(3, start, [exposures[0], exposures[0]], 1),
  );
  assert.throws(() => observeFieldStaffWork(3, next, exposures, 1));
  assert.equal(observeFieldStaffWork(3, next, exposures, 2).experience, 2);
  assert.strictEqual(observeFieldStaffWork(3, start, [], 1), start);
});

test("専門職の管理力が現場人数を制限し、無人管理では稼働支援ゼロ", () => {
  const s = hireFieldStaff(
    1,
    planFieldStaff(1, undefined, 100, 4),
    poolOf(),
    request(100),
  ).staff;
  assert.deepEqual(
    fieldStaffManagement(1, s, {
      count: 0,
      managementScoreSum: 0,
      spanAtFullAbility: 20,
    }),
    { capacity: 0, supported: 0, unsupported: 100 },
  );
  assert.deepEqual(
    fieldStaffManagement(1, s, {
      count: 1,
      managementScoreSum: 80,
      spanAtFullAbility: 20,
    }),
    { capacity: 16, supported: 16, unsupported: 84 },
  );
  assert.deepEqual(
    fieldStaffManagement(1, s, {
      count: 5,
      managementScoreSum: 500,
      spanAtFullAbility: 20,
    }),
    { capacity: 100, supported: 100, unsupported: 0 },
  );
  assert.throws(() =>
    fieldStaffManagement(1, s, {
      count: 1,
      managementScoreSum: 101,
      spanAtFullAbility: 20,
    }),
  );
  assert.throws(() =>
    fieldStaffPayroll(1, { ...s, weeklyWage: Number.MAX_SAFE_INTEGER }),
  );
});

test("旧セーブは経済モードも人員も生成せず、既存の復元を維持する", () => {
  const g = seedWorld("旧", 42, "legacy-field-staff", { companies: 6 });
  const before = JSON.stringify(g);
  assert.equal(economyScale(g), "legacy");
  assert.equal(auditFieldStaffWorld(g), undefined);
  assert.equal(JSON.stringify(g), before);
  const restored = restore(JSON.parse(before));
  assert.equal(Object.hasOwn(restored, "economyScale"), false);
  assert.equal(Object.hasOwn(restored, "fieldStaffPool"), false);
  assert.equal(restored.people.length, g.people.length);
  assert.ok(restored.units.every((u) => !u.fieldStaff));
  assert.ok(
    restored.economy.firms.every((f) =>
      f.business.units.every((u) => !u.fieldStaff),
    ),
  );
});

test("明示した拡張世界のルートと法人ユニットを1回ずつ監査し、JSON/gzip復元に保持する", async () => {
  let g = world("拡張試験", 42, "expanded-field-staff", { companies: 6 });
  const subsidiary = g.companies.length;
  for (let i = 0; i < 3; i++) g = apply(g, { type: "hire", id: i });
  g = apply(g, {
    type: "groupAction",
    action: "reorganize",
    id: subsidiary,
    draft: {
      kind: "establish",
      source: subsidiary,
      name: "完全子会社",
      capital: 400,
      mode: "direct",
      selected: [0, 1, 2].map((i) => subsidiary + ":person:" + i),
      ceo: 0,
      placement: {},
    },
  });
  assert.equal(g.economy.firms[subsidiary].business.direct, true);
  g.economyScale = "expanded-v1";
  g.fieldStaffPool = poolOf();
  const named = g.people.length,
    profiles = g.economy.profiles.length;
  const home = hireFieldStaff(
    1,
    planFieldStaff(1, undefined, 5, 4),
    g.fieldStaffPool,
    request(5),
  );
  g.units.push({ name: "現場生産", role: 1, ids: [], fieldStaff: home.staff });
  const child = hireFieldStaff(
    3,
    planFieldStaff(3, undefined, 8, 4),
    home.pool,
    request(8),
  );
  g.economy.firms[subsidiary].business.units.push({
    name: "現場販売",
    role: 3,
    ids: [],
    fieldStaff: child.staff,
  });
  g.fieldStaffPool = child.pool;
  assert.deepEqual(auditFieldStaffWorld(g), { 1: 5, 3: 8 });
  const view = firmState(g, subsidiary);
  assert.strictEqual(view.fieldStaffPool, g.fieldStaffPool);
  assert.strictEqual(view.units, g.economy.firms[subsidiary].business.units);
  assert.strictEqual(directView(g, subsidiary).units, view.units);
  assert.throws(
    () => auditFieldStaffWorld(directView(g, subsidiary)),
    /元の世界/,
  );
  assert.throws(() => auditFieldStaffWorld(view), /元の世界/);
  assert.throws(
    () => auditFieldStaffWorld({ ...g, controlledId: 0 }),
    /元の世界/,
  );
  assert.throws(
    () => restore({ ...g, homeView: { name: g.name, items: g.items } }),
    /元の世界/,
  );
  assert.throws(
    () => restore({ ...g, fieldStaffPool: poolOf() }),
    /一致しません/,
  );
  const r = await decode({ state: await encode(g), revision: 1 });
  assert.deepEqual(auditFieldStaffWorld(r), { 1: 5, 3: 8 });
  assert.deepEqual(r.fieldStaffPool, g.fieldStaffPool);
  assert.deepEqual(r.units.at(-1).fieldStaff, home.staff);
  assert.deepEqual(
    r.economy.firms[subsidiary].business.units.at(-1).fieldStaff,
    child.staff,
  );
  assert.equal(r.people.length, named);
  assert.equal(r.economy.profiles.length, profiles);
  const invalid = structuredClone(g);
  invalid.units.at(-1).role = 2;
  assert.throws(() => restore(invalid), /生産・小売/);
});
