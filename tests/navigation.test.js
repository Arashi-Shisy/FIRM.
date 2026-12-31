import test from "node:test";
import assert from "node:assert/strict";
import { selectRoute } from "../src/components/navigation.tsx";

test("専門画面を直接切り替えた後も元の表示状態を保持する", () => {
  const pages = new Map();
  const people = selectRoute(pages, 1);
  people.memory.set("peopleView", 0);
  people.memory.set("list:people0:query", "佐藤");
  people.memory.set("scroll", 150);
  assert.equal(selectRoute(pages, 7).page, 7);
  assert.equal(selectRoute(pages, 0).page, 0);
  const back = selectRoute(pages, 1);
  assert.equal(back.memory, people.memory);
  assert.equal(back.memory.get("list:people0:query"), "佐藤");
  assert.equal(back.memory.get("scroll"), 150);
});

test("報告・関連画面のショートカットは対象タブや契約を選び、別画面の表示を保つ", () => {
  const pages = new Map();
  const market = selectRoute(pages, 4);
  market.memory.set("pane", 1);
  market.memory.set("scroll", 80);
  const finance = selectRoute(pages, "bank");
  finance.memory.set("range", 52);
  const contract = selectRoute(pages, "contracts", 17);
  assert.equal(contract.page, 4);
  assert.equal(contract.contract, 17);
  assert.equal(contract.shortcut, true);
  assert.equal(contract.memory.get("pane"), 3);
  assert.equal(contract.memory.has("scroll"), false);
  assert.equal(market.memory.get("pane"), 1);
  assert.equal(selectRoute(pages, 5).memory.get("range"), 52);
  assert.equal(selectRoute(pages, 4).contract, undefined);
  assert.equal(selectRoute(pages, "hire").memory.get("peopleView"), 1);
  assert.equal(selectRoute(pages, "free").memory.get("free"), true);
});
