import { statements, A } from "../src/engine/accounting.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { world, apply, advance, restore, skill } from "../src/engine/index.ts";
import { calendar, limit, multiplier } from "../src/engine/economy.ts";
function staffed() {
  let g = world("自社", 22, undefined, { companies: 20 });
  for (let i = 0; i < 8; i++) g = apply(g, { type: "hire", id: i });
  return g;
}
test("世界生成、事前取引、四半期、年度、旧セーブ移行", () => {
  const g = world("自社", 42, undefined, { companies: 20 });
  assert.equal(calendar(13), "2026年 Q1");
  assert.equal(calendar(14), "2026年 Q2");
  assert.equal(calendar(53), "2027年 Q1");
  assert.ok(
    g.economy.firms.every(
      (f) => f.history.length === 13 && f.sold.some((n) => n > 0),
    ),
  );
  assert.ok(g.economy.trades.length);
  const old = structuredClone(g);
  delete old.economy;
  old.people.length = 48;
  const loaded = restore(old);
  assert.equal(loaded.people.length, g.people.length);
  advance(loaded);
  assert.equal(loaded.economy.firms[0].history.length, 14);
});
test("部署・事業部の管理補正、重複拒否、異動・退職", () => {
  let g = staffed();
  for (let i = 0; i < 5; i++)
    g = apply(g, { type: "team", name: "工場" + i, ids: [i], role: 1 });
  const group = (index, children, manager, division = false) => ({
    type: "group",
    index,
    group: { name: "組織" + index, children, manager, division },
  });
  const base = skill(g, g.units[0]);
  Object.assign(g.economy.profiles[5], {
    management: 20,
    aptitude: 100,
    personality: "指導型",
  });
  g = apply(g, group(0, [0, 1], 5));
  assert.ok(skill(g, g.units[0]) > base);
  const ratio = multiplier(g, g.economy.groups[0]);
  assert.equal(limit(g.economy.profiles[5]), 2);
  g = apply(g, group(0, [0, 1, 2], 5));
  assert.ok(multiplier(g, g.economy.groups[0]) < ratio);
  assert.throws(() => apply(g, group(1, [2, 3], 6)));
  g = apply(g, group(1, [3, 4], 6));
  g = apply(g, group(2, [0, 1], 7, true));
  g = apply(g, { type: "person", id: 0, action: "異動", value: 4 });
  assert.equal(skill(g, g.units[0]), 0);
  g.economy.profiles[7].age = 65;
  advance(g);
  assert.equal(g.economy.groups[2].manager, null);
  assert.ok(g.economy.profiles[7].former);
  assert.match(g.economy.profiles[7].career.at(-1), /引退/);
});
test("IPO条件・資金調達・二重上場防止", () => {
  const g = staffed();
  assert.throws(() => apply(g, { type: "ipo" }));
  for (let i = 0; i < 13; i++) advance(g);
  const before = g.cash;
  g.history[12].sales = 300;
  const listed = apply(g, { type: "ipo" });
  assert.equal(listed.cash, before + listed.economy.proceeds);
  assert.ok(listed.cash > before);
  const [statement] = statements(listed.book, 1, listed.week);
  assert.equal(statement.financingCF, listed.economy.proceeds);
  assert.equal(statement.d[A.Capital], -listed.economy.proceeds);
  assert.equal(statement.sales, 0);
  assert.equal(statement.net, 0);
  assert.throws(() => apply(listed, { type: "ipo" }));
});
test("引き抜き、能力開示の手動評価廃止、昇給、再ロード", () => {
  let g = world("自社", 3, undefined, { companies: 20 });
  assert.throws(() => apply(g, { type: "hire", id: 48, salary: 1 }));
  g = apply(g, { type: "hire", id: 48, salary: 15, job: 2 });
  assert.equal(g.economy.profiles[48].employer, null);
  assert.throws(
    () => apply(g, { type: "person", action: "評価", id: 48 }),
    /実務を通して/,
  );
  g = apply(g, { type: "person", action: "昇給", id: 48 });
  assert.equal(g.people[48].salary, 16);
  assert.deepEqual(restore(JSON.parse(JSON.stringify(g))), g);
});
test("空のユニットと削除時の部署・雇用の維持", () => {
  let g = staffed();
  for (let i = 0; i < 3; i++)
    g = apply(g, { type: "team", role: 1, name: "工場" + i, ids: [i] });
  g = apply(g, {
    type: "group",
    index: 0,
    group: {
      division: false,
      name: "工場群",
      children: [0, 1, 2],
      manager: null,
    },
  });
  const job = {
    type: "assign",
    index: 1,
    task: { role: 1, item: 0, label: "生産" },
  };
  g = apply(g, job);
  const empty = apply(g, {
    type: "team",
    role: 1,
    index: 1,
    name: "工場1",
    ids: [],
  });
  assert.equal(empty.units[1].task, null);
  assert.throws(() => apply(empty, job), /配属/);
  assert.equal(g.units[1].task.item, 0);
  const moved = apply(g, { type: "person", id: 1, action: "異動", value: 2 });
  assert.equal(moved.units[1].task, null);
  const deleted = apply(g, { type: "deleteTeam", index: 1 });
  assert.deepEqual(deleted.economy.groups[0].children, [0, 1]);
  assert.equal(deleted.units[1].name, "工場2");
  assert.equal(deleted.people[1].unit, null);
  assert.ok(deleted.people[1].hired);
  assert.equal(g.people[1].unit, "工場1");
  assert.deepEqual(g.economy.groups[0].children, [0, 1, 2]);
});
test("組織図で直接新設・移動しても割当と元データを保持", () => {
  let g = staffed();
  for (const [index, name] of ["第一", "第二", "事業部"].entries())
    g = apply(g, {
      type: "group",
      index,
      group: { division: index === 2, name, children: [], manager: null },
    });
  g = apply(g, { type: "team", parent: 0, name: "開発", role: 0, ids: [0] });
  g = apply(g, {
    type: "assign",
    index: 0,
    task: { role: 0, name: "製品A", item: 5, label: "開発" },
  });
  advance(g);
  const moved = apply(g, {
    type: "move",
    department: false,
    index: 0,
    parent: 1,
  });
  assert.deepEqual(moved.units[0], g.units[0]);
  assert.deepEqual(g.economy.groups[0].children, [0]);
  assert.deepEqual(
    moved.economy.groups.map((x) => x.children),
    [[], [0], []],
  );
  const divided = apply(moved, {
    type: "move",
    department: true,
    index: 1,
    parent: 2,
  });
  assert.deepEqual(divided.economy.groups[2].children, [1]);
  assert.throws(() =>
    apply(g, { type: "move", department: false, index: 0, parent: 2 }),
  );
  assert.throws(() =>
    apply(g, { type: "move", department: true, index: 1, parent: 0 }),
  );
  assert.deepEqual(
    apply(divided, { type: "move", department: false, index: 0, parent: null })
      .economy.groups[1].children,
    [],
  );
});
