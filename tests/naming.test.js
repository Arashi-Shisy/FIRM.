import { test } from "node:test";
import assert from "node:assert/strict";
import { nameNpcCompanies, npcFounderSurname, npcProductName } from "../src/engine/naming.ts";

const norm = name => name.normalize("NFKC").replace(/\s+/g, "").toUpperCase();
const styleOf = name => /[\u30a0-\u30ff]/.test(name) ? "kana"
  : /[\u3400-\u9fff]/.test(name) ? "kanji" : "latin";
const items = [
  { name: "鋼材", mat: true }, { name: "モーター", mat: true, component: true },
  { name: "スマートフォン", group: "情報機器" }, { name: "冷蔵庫", group: "家電" },
  { name: "アウター", group: "アパレル" }, { name: "化粧水", group: "化学" },
  { name: "セダン", group: "自動車" },
];
const make = (salt, playerName = "ミナセ") => {
  const firms = Array.from({length: 500}, (_, i) => ({
    name: "old", makes: [i % items.length],
    ...(i % 10 === 0 ? {channel: "卸売"} : i % 10 === 1 ? {channel: "小売"} : {}),
  }));
  nameNpcCompanies(firms, items, playerName, salt, p => p.group ?? "素材");
  return firms.map(f => f.name);
};

test("500 companies: exact writing-style mix, unique names, stable seed", () => {
  for (const seed of [0, 1, 42, 503, 987654321]) {
    const names = make(seed);
    assert.deepEqual(names, make(seed));
    assert.equal(new Set(names.map(norm)).size, 500);
    assert.ok(!names.map(norm).includes(norm("ミナセ")));
    assert.ok(names.every(n => !/\d/.test(n)));
    const counts = names.reduce((a, n) => (a[styleOf(n)]++, a), {kana:0, latin:0, kanji:0});
    assert.deepEqual(counts, {kana:350, latin:100, kanji:50});
  }
  assert.notDeepEqual(make(1), make(42));
  const taken = make(1)[5];
  assert.ok(!make(1, taken).map(norm).includes(norm(taken)));
});
test("one sector can still supply 500 distinct company names", () => {
  const firms = Array.from({length: 500}, () => ({name:"old", makes:[0]}));
  nameNpcCompanies(firms, items, "白嶺鋼業", 13, () => "素材");
  assert.equal(new Set(firms.map(f => norm(f.name))).size, 500);
});
test("Japanese founder names for non-kanji companies, legacy kanji kept", () => {
  assert.equal(npcFounderSurname("白嶺鋼業", 1), "白嶺");
  for (const name of ["VELNORA", "ミナセ電機"])
    assert.match(npcFounderSurname(name, 1), /^[\u3400-\u9fff]+$/);
});
test("product series stable, generations unique, writing-style mix close to 70/20/10", () => {
  const counts = {kana:0, latin:0, kanji:0};
  const companies = make(23);
  for (let i = 0; i < companies.length; i++) {
    const inventory = [];
    for (let id = 2; id < items.length; id++) {
      const p = items[id];
      const name = npcProductName(companies[i], i, p.name, id, p.group, inventory);
      assert.equal(name, npcProductName(companies[i], i, p.name, id, p.group, inventory));
      counts[styleOf(name)]++;
      inventory.push({name, own:true, category:p.name});
      const next = npcProductName(companies[i], i, p.name, id, p.group, inventory);
      assert.notEqual(next, name);
      assert.equal(next.split(" ")[0], name.split(" ")[0]);
      inventory.push({name:next, own:true, category:p.name});
    }
    assert.equal(new Set(inventory.map(x => norm(x.name))).size, inventory.length);
  }
  const total = counts.kana + counts.latin + counts.kanji;
  assert.ok(Math.abs(counts.kana / total - 0.7) < 0.04, JSON.stringify(counts));
  assert.ok(Math.abs(counts.latin / total - 0.2) < 0.04, JSON.stringify(counts));
  assert.ok(Math.abs(counts.kanji / total - 0.1) < 0.04, JSON.stringify(counts));
});
