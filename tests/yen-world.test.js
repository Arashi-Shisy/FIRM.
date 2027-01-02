import assert from "node:assert/strict";
import test from "node:test";
import { seedYenScenario } from "../src/engine/yenSeed.ts";
import { advanceYenSettlementWeek } from "../src/engine/yenSettlementWeek.ts";
import { auditYenCheckpoint } from "../src/engine/yenCheckpoint.ts";
import { A, post } from "../src/engine/accounting.ts";
import { auditFieldStaffWorld } from "../src/engine/fieldStaff.ts";
import {
  encodeYenCheckpoint,
  decodeYenCheckpoint,
} from "../src/storage/yenCheckpoint.ts";
import { live } from "../src/engine/contracts.ts";

test("内部円500社の破綻は給与・現場人口・契約の両社拘束を整理し保存後の翌週も一致", async () => {
  const g = seedYenScenario(42),
    e = g.economy;
  assert.equal(g.cash, 10000000);
  assert.equal(g.items.length, 150);
  assert.equal(e.firms.length, 500);
  const id = e.firms.findIndex(
    (f, i) =>
      f.business.units.some((u) => u.fieldStaff?.count) &&
      e.contracts.some((d) => d.seller === i),
  );
  assert.ok(id >= 0);
  const staff = e.profiles.flatMap((p, i) => (p.employer === id ? [i] : []));
  const f = e.firms[id];
  post(f.book, A.Admin, A.Cash, f.book.balance[A.Cash] + 1000000000000);
  const before = JSON.stringify(g),
    q = advanceYenSettlementWeek(g);
  assert.equal(JSON.stringify(g), before);
  assert.equal(q.economy.firms[id].book.failed, 1);
  assert.ok(
    staff.length > 0 &&
      staff.every((i) => q.economy.profiles[i].employer === null),
  );
  assert.ok(
    q.economy.firms[id].business.units.every(
      (u) => !u.ids.length && !u.fieldStaff?.count,
    ),
  );
  assert.ok(
    q.economy.contracts
      .filter((d) => d.buyer === id || d.seller === id)
      .every((d) => !live(d) && d.history.length === 1),
  );
  auditFieldStaffWorld(q);
  auditYenCheckpoint(q);
  assert.ok(q.economy.trades.some((t) => t.contractId && t.amount > 0));
  assert.ok(
    q.economy.markets.filter((m) => m.products.some((p) => p.sold)).length >=
      75,
  );
  const restored = await decodeYenCheckpoint(await encodeYenCheckpoint(q));
  assert.ok(
    JSON.stringify(advanceYenSettlementWeek(q)) ===
      JSON.stringify(advanceYenSettlementWeek(restored)),
  );
});

test("円500社で両社が政策経営の黒字納入契約は新番号に更新し、旧履歴と管理点を維持", () => {
  const g = seedYenScenario(7);
  for (const d of g.economy.contracts) d.term = 1;
  const q = advanceYenSettlementWeek(g),
    prior = q.economy.contracts.filter((d) => d.status === "expired"),
    renewals = q.economy.contracts.filter((d) => d.status === "pending");
  assert.equal(prior.length, g.economy.contracts.length);
  assert.ok(renewals.length);
  assert.ok(
    renewals.every(
      (d) =>
        d.id > g.economy.sequence && !d.delivered && !d.amount && !d.history,
    ),
  );
  const z = advanceYenSettlementWeek(q);
  assert.deepEqual(z.economy.contracts.slice(0, prior.length), prior);
  assert.ok(
    z.economy.trades.some(
      (t) => t.week === 2 && t.contractId > g.economy.sequence,
    ),
  );
  for (const f of q.economy.firms)
    for (const u of f.business.units)
      if (u.role === 2 || u.role === 6) assert.ok((u.managed ?? 0) <= 4);
});
