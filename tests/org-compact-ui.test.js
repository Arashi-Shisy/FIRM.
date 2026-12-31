import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { world } from "../src/engine/index.ts";
import { Units } from "../src/features/Units.tsx";
import { Page } from "../src/components/navigation.tsx";
import { SessionContext } from "../src/components/ui.tsx";
const g = world("階層会社", 42, "fixed", { companies: 20 });
g.units = [
  { name: "生産第一", role: 1, ids: [0], task: null, status: "待機中" },
  { name: "生産第二", role: 1, ids: [], task: null, status: "人員不足" },
  { name: "営業本社", role: 2, ids: [1], task: null, status: "待機中" },
];
g.economy.groups = [
  { name: "製造部", division: false, children: [0, 1] },
  { name: "事業部A", division: true, children: [0] },
];
function screen(memory = {}) {
  return render(
    h(
      SessionContext.Provider,
      { value: { g, go: () => {}, dispatch: () => {}, open: () => {} } },
      h(Page, { page: 2, memory: new Map(Object.entries(memory)) }, h(Units)),
    ),
  );
}
test("会社・事業部・部署・職種の閉じた行に配下の人数と要確認数を表示する", () => {
  const before = JSON.stringify(g);
  const root = screen({ closed: { company: true } });
  assert.match(root, /3 ユニット　2名/);
  assert.match(root, /要確認 1/);
  assert.doesNotMatch(root, /class="station"/);
  const branch = screen({ closed: { "branch:1": true } });
  assert.match(branch, /2 ユニット　1名/);
  assert.doesNotMatch(branch, /title="生産第一"/);
  assert.match(branch, /title="営業本社"/);
  assert.equal(JSON.stringify(g), before);
});
test("コンパクトカードの展開状態を保持し、検索は閉じた配下を表示する", () => {
  assert.match(screen(), /class="stationDetail" hidden=""/);
  const selected = screen({ closed: { "unit:生産第一": false } });
  assert.match(selected, /data-expanded="true"/);
  assert.match(selected, /class="stationToggle" aria-expanded="true"/);
  const filtered = screen({
    closed: { company: true, "branch:1": true, "branch:0": true, "0:1": true },
    unitsQuery: "生産第二",
  });
  assert.match(filtered, /title="生産第二"/);
  assert.doesNotMatch(filtered, /title="生産第一"/);
  assert.match(filtered, /data-expanded="true"/);
});
