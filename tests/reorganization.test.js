import test from "node:test";
import assert from "node:assert/strict";
import { world, restore } from "../src/engine/index.ts";
import { facility } from "../src/engine/facilities.ts";
import { openBook } from "../src/engine/accounting.ts";
import {
  reorganizationOptions,
  reorganizationOrganization,
  toggleSubtree,
  previewReorganization,
} from "../src/engine/reorganization.ts";

function fixture() {
  const g = world("本社", 7, "reorg-test", { companies: 20 });
  const home = g.companies.length;
  const staff = g.people
    .flatMap((p, i) =>
      g.economy.profiles[i].employer == null &&
      g.economy.profiles[i].executive == null &&
      !g.economy.profiles[i].retired
        ? [i]
        : [],
    )
    .slice(0, 5);
  for (const id of staff) g.people[id].hired = true;
  g.units = [
    {
      name: "製造A",
      role: 1,
      ids: [staff[0], staff[1]],
      task: { role: 1, item: 5, label: "生産" },
    },
    {
      name: "製造B",
      role: 1,
      ids: [staff[2]],
      task: { role: 1, item: 5, label: "生産" },
    },
  ];
  g.economy.groups = [
    { name: "製造事業部", division: true, children: [1], manager: staff[3] },
    { name: "生産部", division: false, children: [0, 1], manager: null },
  ];
  const key = facility(g.items[5]);
  g.book = openBook(g.cash, g.debt);
  g.book.equipment.push([
    100,
    104,
    { key, capacity: 10, fee: 1, cost: 100, life: 104, used: 0 },
  ]);
  g.items[5].qty = 12;
  g.items[5].book = 120;
  const own = (id, owner, qty) => {
    const x = g.economy.exchange[id];
    Object.assign(x, {
      issued: 100,
      treasury: 0,
      founder: 100 - qty,
      holders: { [owner]: { qty, cost: 0, realized: 0, income: 0 } },
      funds: x.funds.map(() => 0),
    });
  };
  own(0, home, 100);
  own(1, 0, 100);
  own(2, home, 60);
  own(3, 2, 100);
  const b = g.economy.firms[0].business;
  b.groups = [
    { name: "現地事業部", division: true, children: [1], manager: null },
    { name: "現地生産部", division: false, children: [0], manager: null },
  ];
  return { g, home, staff, key };
}
const draft = (source) => ({
  kind: "establish",
  source,
  name: "新会社",
  capital: 100,
  mode: "autonomous",
  selected: [],
  placement: {},
});
test("切り出し選択は企業・事業部・部署・ユニット・個人を一度ずつ扱う", () => {
  const { g, home, staff, key } = fixture();
  const before = structuredClone(g);
  const o = reorganizationOrganization(g, home);
  assert.deepEqual(o.issues, []);
  const k = (kind, id) => home + ":" + kind + ":" + id;
  let d = draft(home);
  assert.equal(previewReorganization(g, d).moved.people, 0);
  d.selected = toggleSubtree(o.nodes, [], k("division", 0));
  assert.equal(new Set(d.selected).size, d.selected.length);
  let v = previewReorganization(g, d);
  assert.equal(v.moved.people, 4);
  assert.equal(v.moved.units, 2);
  assert.equal(v.remaining.people, 1);
  assert.equal(v.receiving.groups, 2);
  d.selected = toggleSubtree(o.nodes, d.selected, k("unit", 1));
  d.selected = toggleSubtree(o.nodes, d.selected, k("person", staff[1]));
  v = previewReorganization(g, d);
  assert.equal(v.moved.people, 2);
  assert.equal(v.moved.units, 1);
  assert.equal(v.remaining.people, 3);
  assert.equal(
    v.left.nodes.find((n) => n.id === staff[1] && n.kind === "person").parent,
    undefined,
  );
  assert.equal(
    v.right.nodes.find((n) => n.key === k("unit", 0)).parent,
    k("department", 1),
  );
  assert.equal(v.dependencies.products.find((x) => x.id === 5).shared, true);
  assert.equal(
    v.dependencies.facilities.find((x) => x.name === key).value,
    100,
  );
  assert.equal(
    v.dependencies.facilities.find((x) => x.name === key).shared,
    true,
  );
  assert.ok(v.warnings.some((w) => w.includes("人員不足")));
  d.ceo = staff[0];
  v = previewReorganization(g, d);
  assert.equal(
    v.right.nodes.find((n) => n.kind === "person" && n.id === staff[0]).detail,
    "CEO候補",
  );
  assert.equal(
    v.right.nodes.find((n) => n.kind === "person" && n.id === staff[0]).parent,
    undefined,
  );
  assert.equal(v.capitalAfter, g.cash - 100);
  assert.deepEqual(g, before);
  assert.ok(
    previewReorganization(g, { ...d, capital: g.cash + 1 }).issues.some((x) =>
      x.includes("資本金"),
    ),
  );
  assert.ok(
    previewReorganization(g, { ...d, name: g.name }).issues.some((x) =>
      x.includes("同名"),
    ),
  );
});
test("完全子会社のみ再編候補、吸収先は実際の直接親会社、統合・解体でも人員消失なし", () => {
  const { g, home } = fixture();
  const o = reorganizationOptions(g);
  assert.deepEqual(
    o.sources.map((x) => x.id).sort((a, b) => a - b),
    [0, 1, home],
  );
  assert.deepEqual(
    o.absorptions.map((x) => x.id).sort((a, b) => a - b),
    [0, 1],
  );
  assert.equal(reorganizationOrganization(g, 2), undefined);
  assert.equal(
    previewReorganization(g, { ...draft(3), kind: "absorb" }),
    undefined,
  );
  const d = { ...draft(0), kind: "absorb" };
  const v = previewReorganization(g, d);
  assert.equal(v.destination.company, home);
  assert.equal(
    v.moved.people +
      v.destination.nodes.filter((n) => n.kind === "person").length,
    v.receiving.people,
  );
  assert.equal(v.remaining.people, 0);
  assert.equal(
    v.right.nodes.find((n) => n.key === "0:unit:0").parent,
    "0:department:1",
  );
  d.placement = {
    "0:division:0": home + ":division:0",
    "0:department:1": home + ":department:1",
    "0:unit:0": "dissolve",
  };
  const v2 = previewReorganization(g, d);
  assert.equal(v2.receiving.people, v.receiving.people);
  assert.equal(v2.receiving.units, v.receiving.units - 1);
  assert.equal(v2.receiving.groups, v.receiving.groups - 2);
  assert.equal(v2.right.nodes.filter((n) => n.key === "0:unit:0").length, 0);
  assert.equal(
    new Set(v2.right.nodes.filter((n) => n.kind === "person").map((n) => n.id))
      .size,
    v2.receiving.people,
  );
  assert.equal(
    previewReorganization(g, { ...draft(1), kind: "absorb" }).destination
      .company,
    0,
  );
  g.economy.firms[0].book.failed = g.week;
  assert.equal(previewReorganization(g, d), undefined);
  assert.equal(
    previewReorganization(g, { ...draft(1), kind: "absorb" }),
    undefined,
  );
});
test("重複人員・不正な統合先を検出し、通常の復元後も計画は保存されない", () => {
  const { g, home, staff } = fixture();
  g.units[1].ids.push(staff[0]);
  const d = draft(home);
  const v = previewReorganization(g, d);
  assert.ok(v.issues.some((x) => x.includes("重複所属")));
  assert.equal(
    v.source.nodes.filter((n) => n.kind === "person" && n.id === staff[0])
      .length,
    1,
  );
  assert.ok(
    previewReorganization(g, {
      ...draft(0),
      kind: "absorb",
      placement: { "0:department:1": home + ":unit:0" },
    }).issues.some((x) => x.includes("統合先が不正")),
  );
  const old = world("旧", 7, "old", { companies: 20 });
  const restored = restore(JSON.parse(JSON.stringify(old)));
  const snapshot = structuredClone(restored);
  assert.ok(previewReorganization(restored, draft(restored.companies.length)));
  assert.deepEqual(restored, snapshot);
});
