import test from "node:test";
import assert from "node:assert/strict";
import { world, apply, advance, restore, skill } from "../src/engine/index.ts";
import { managerOf } from "../src/engine/economy.ts";

test("等級による無償の能力補正を廃止し、旧操作をエンジンでも拒否する", () => {
  let g = world("等級廃止", 42, undefined, { companies: 20 });
  assert.ok(g.economy.profiles.every((p) => !("rank" in p)));
  g = apply(g, { type: "hire", id: 0 });
  g = apply(g, { type: "team", name: "開発", role: 0, ids: [0] });
  const old = structuredClone(g);
  old.economy.profiles[0].rank = 5;
  const oldCareer = "第1週 昇進 等級5";
  old.economy.profiles[0].career.push(oldCareer);
  old.news.unshift({
    key: "promotion:0:5",
    section: "人事",
    week: 1,
    importance: 2,
    companies: [old.companies.length],
    internal: old.companies.length,
    people: [0],
    relations: ["自社"],
    title: "等級5に昇進",
    body: "過去の人事発令。",
  });
  const loaded = restore(old);
  assert.equal(skill(loaded, loaded.units[0]), skill(g, g.units[0]));
  assert.ok(loaded.economy.profiles[0].career.includes(oldCareer));
  assert.ok(loaded.news.some((a) => a.key === "promotion:0:5"));
  const before = structuredClone(loaded);
  for (const action of ["昇進", "降格"])
    assert.throws(
      () => apply(loaded, { type: "person", id: 0, action }),
      /人事操作/,
    );
  assert.deepEqual(loaded, before);
  advance(g);
  advance(loaded);
  assert.equal(
    loaded.economy.profiles[0].satisfaction,
    g.economy.profiles[0].satisfaction,
  );
  assert.equal(skill(loaded, loaded.units[0]), skill(g, g.units[0]));
});

test("手動の能力開示を廃止し昇給、異動、管理職の任命・退任は継続して使える", () => {
  let g = world("処遇", 42, undefined, { companies: 20 });
  g = apply(g, { type: "hire", id: 0 });
  g = apply(g, { type: "team", name: "技術", role: 0, ids: [0] });
  const salary = g.people[0].salary;
  assert.throws(
    () => apply(g, { type: "person", id: 0, action: "評価" }),
    /実務を通して/,
  );
  g = apply(g, { type: "person", id: 0, action: "昇給" });
  assert.equal(g.people[0].salary, salary + 1);
  g = apply(g, {
    type: "group",
    index: 0,
    group: { name: "技術部", division: false, children: [0], manager: 0 },
  });
  assert.equal(managerOf(g, 0).name, "技術部");
  assert.equal(g.units[0].ids.length, 0);
  assert.match(g.news[0].title, /管理職に就任/);
  g = apply(g, {
    type: "group",
    index: 0,
    group: { name: "技術部", division: false, children: [0], manager: null },
  });
  assert.equal(managerOf(g, 0), undefined);
  g = apply(g, { type: "person", id: 0, action: "異動", value: 0 });
  assert.deepEqual(g.units[0].ids, [0]);
  assert.equal(g.people[0].salary, salary + 1);
});
