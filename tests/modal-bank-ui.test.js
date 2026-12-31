import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import { world } from "../src/engine/index.ts";
import { Modal, SessionContext } from "../src/components/ui.tsx";
import { BankEquipment } from "../src/features/Financials.tsx";
import { Page, selectRoute } from "../src/components/navigation.tsx";
const g = world("試験", 42, "fixed", { companies: 20 });
function screen(tab) {
  return render(
    h(
      SessionContext.Provider,
      { value: { g, go: () => {}, dispatch: () => {}, open: () => {} } },
      h(
        Page,
        { page: 5, memory: new Map() },
        h(BankEquipment, { tab, select: () => {} }),
      ),
    ),
  );
}
test("銀行・設備の各タブは別の操作面を表示し、資本政策リンクを共通化", () => {
  const before = JSON.stringify(g);
  const bank = screen(0),
    cash = screen(1),
    equipment = screen(2);
  assert.match(bank, /借り入れる/);
  assert.doesNotMatch(bank, /前週操業費|契約の即時決済見込/);
  assert.match(cash, /契約の即時決済見込/);
  assert.doesNotMatch(cash, /借り入れる|前週操業費/);
  assert.match(equipment, /前週操業費/);
  assert.doesNotMatch(equipment, /借り入れる|契約の即時決済見込/);
  for (const html of [bank, cash, equipment]) assert.match(html, /資本政策へ/);
  assert.equal(JSON.stringify(g), before);
  const pages = new Map([[5, new Map([["bankTab", 2]])]]);
  assert.equal(selectRoute(pages, "bank").memory.get("bankTab"), 0);
});
test("詳細モーダルの幅は子の内容でなく明示したサイズで決まる", () => {
  const a = render(
    h(
      Modal,
      { title: "比較", close: () => {} },
      h("div", { className: "comparison" }),
    ),
  );
  const b = render(
    h(Modal, { title: "比較", close: () => {} }, h("div", null, "概要")),
  );
  assert.match(a, /data-modal-size="wide"/);
  assert.match(b, /data-modal-size="wide"/);
  assert.match(
    render(h(Modal, { title: "確認", size: "compact", close: () => {} })),
    /data-modal-size="compact"/,
  );
});
