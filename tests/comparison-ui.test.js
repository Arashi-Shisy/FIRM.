import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { ChoiceTable, compareValues } from "../src/components/Comparison.tsx";
import { SessionContext } from "../src/components/ui.tsx";
import { Page } from "../src/components/navigation.tsx";
import { Management } from "../src/features/Management.tsx";
import { Organization } from "../src/features/Personnel.tsx";
import {
  OfferComparison,
  OfferDetails,
} from "../src/features/OfferComparison.tsx";
import { offers } from "../src/engine/partners.ts";
import { world } from "../src/engine/index.ts";

test("比較表の数値ソートは実数を使用し、0と未記録値を区別する", () => {
  const input = [undefined, 100, 0, 9, null, 23];
  assert.deepEqual(
    input.slice().sort((a, b) => compareValues(a, b, 1)),
    [0, 9, 23, 100, null, undefined],
  );
  assert.deepEqual(
    input.slice().sort((a, b) => compareValues(a, b, -1)),
    [100, 23, 9, 0, null, undefined],
  );
});

test("選択が表示ページ外でも全IDをフォームに保持し、空の候補も表示する", () => {
  const rows = Array.from({ length: 24 }, (_, i) => ({
    id: i,
    name: "候補" + i,
  }));
  const config = {
    rows,
    keyOf: (r) => r.id,
    search: (r) => r.name,
    columns: [{ label: "氏名", value: (r) => r.name }],
    label: "メンバー",
    name: "ids",
    multiple: true,
    initial: [23, 0],
  };
  const html = render(h(ChoiceTable, config));
  assert.match(html, /name="ids" value="0"/);
  assert.match(html, /name="ids" value="23"/);
  assert.match(html, /選択中 2件/);
  assert.doesNotMatch(html, /候補23を選択/);
  assert.match(
    render(h(ChoiceTable, { ...config, rows: [] })),
    /該当する候補なし/,
  );
});

test("取引先と人事の選択UIを実データで描画する", () => {
  const g = world("比較UI", 42, "test", { companies: 20 });
  const p = g.people.find((p) => !p.hired);
  p.hired = true;
  const id = g.people.indexOf(p);
  p.known = true;
  const original = JSON.stringify(g);
  const screen = (component, props) =>
    render(
      h(
        SessionContext.Provider,
        { value: { g, go: () => {}, open: () => {}, dispatch: () => {} } },
        h(Page, { page: 0, memory: new Map() }, h(component, props)),
      ),
    );
  const team = screen(Management, { popup: { kind: "team" } });
  assert.match(team, /aria-label="メンバー"/);
  assert.match(team, /開発/);
  assert.match(team, /調達/);
  assert.match(team, new RegExp(p.name));
  const organization = screen(Organization, { index: -1, close: () => {} });
  assert.match(organization, /推奨管理数/);
  assert.match(organization, /name="manager" value="-1"/);
  const market = g.items.findIndex((_, i) => offers(g, i, true).length > 1);
  assert.ok(market >= 0);
  const candidates = offers(g, market, true);
  const [main, backup] = candidates;
  const markup = screen(OfferComparison, {
    rows: candidates,
    buy: true,
    company: main.company,
    backups: [backup.company],
    onMain: () => {},
    onBackups: () => {},
  });
  assert.match(markup, /推計余力\(個\/週\)/);
  assert.match(markup, /新規取引候補/);
  assert.match(markup, /新規契約・担当目標/);
  const productDetail = screen(OfferDetails, { offer: main });
  assert.match(productDetail, /供給元の製品別実在庫/);
  assert.match(productDetail, /閲覧用/);
  assert.match(
    markup,
    new RegExp('name="company" value="' + main.company + '"'),
  );
  assert.match(
    markup,
    new RegExp('name="backup0" value="' + backup.company + '"'),
  );
  assert.equal(JSON.stringify(g), original);
});
