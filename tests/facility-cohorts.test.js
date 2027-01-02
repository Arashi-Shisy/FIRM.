import test from "node:test";
import assert from "node:assert/strict";
import {
  aggregateFacilityPackage,
  aggregateFacilityTotals,
  allocateFacilityCohort,
  beginFacilityCohortWeek,
  depreciateFacilityCohorts,
  disposeFacilityCohort,
  facilityUnitCapacity,
  purchaseFacilityCohort,
  recordFacilityCohortUse,
  releaseFacilityCohort,
  transferFacilityCohort,
  auditFacilityCohortBook,
  auditFacilityCohortWorld,
} from "../src/engine/facilityCohorts.ts";
import { packageFor, retail, facility } from "../src/engine/facilities.ts";
import { A, openBook } from "../src/engine/accounting.ts";
import {
  createFieldLaborPool,
  emptyFieldCohort,
} from "../src/engine/fieldStaff.ts";
import { seedWorld, world } from "../src/engine/catalog.ts";
import { apply, restore } from "../src/engine/commands.ts";
import { firmState } from "../src/engine/business.ts";
import { directView } from "../src/engine/groupControl.ts";
import { encode, decode } from "../src/storage/cloud.ts";

const key = "自動車製造設備";
const large = aggregateFacilityPackage(key, 1, true);
const target = (id = "line", role = 1, k = key) => ({ id, role, key: k });
const stock = (count = 100) =>
  purchaseFacilityCohort([], "batch", large, count).cohorts;
const total = aggregateFacilityTotals;

test("従来の設備規模10/30pt、費用、寿命を維持し、100万台も単一コホート", () => {
  for (const k of [key, retail])
    for (const big of [false, true]) {
      const s = aggregateFacilityPackage(k, 1, big),
        old = packageFor(k, big);
      assert.equal(s.capacity, big ? 30 : 10);
      assert.equal(s.unitFee, old.fee);
      assert.equal(s.unitCost, old.cost);
      assert.equal(s.life, old.life);
    }
  const first = purchaseFacilityCohort([], "batch", large, 1000000);
  const second = purchaseFacilityCohort(first.cohorts, "new", large, 10);
  assert.equal(second.cohortId, "batch");
  assert.equal(second.cohorts.length, 1);
  assert.equal(second.plantDelta, 10 * large.unitCost);
  assert.deepEqual(total(second.cohorts), {
    count: 1000010,
    capacity: 1000010 * 30,
    fee: 1000010 * large.unitFee,
    cost: 1000010 * large.unitCost,
    value: 1000010 * large.unitCost,
    allocated: 0,
    used: 0,
  });
  const later = purchaseFacilityCohort(
    second.cohorts,
    "later",
    { ...large, acquiredWeek: 2 },
    2,
  );
  assert.equal(later.cohorts.length, 2);
  assert.throws(
    () =>
      purchaseFacilityCohort(
        later.cohorts,
        "batch",
        { ...large, acquiredWeek: 2 },
        2,
      ),
    /衝突/,
  );
});

test("台数予約・解放・使用を厳密に分離し、同一週の再初期化で使用を消さない", () => {
  const base = stock(10);
  let rows = allocateFacilityCohort(base, "batch", target("a"), 7);
  rows = allocateFacilityCohort(rows, "batch", target("b"), 3);
  assert.throws(
    () => allocateFacilityCohort(rows, "batch", target("c"), 1),
    /空き/,
  );
  rows = recordFacilityCohortUse(rows, "batch", target("a"), 1, 200);
  assert.deepEqual(facilityUnitCapacity(rows, target("a")), {
    count: 7,
    capacity: 210,
    used: 200,
    remaining: 10,
  });
  assert.throws(
    () => recordFacilityCohortUse(rows, "batch", target("a"), 1, 11),
    /上限/,
  );
  assert.throws(() => releaseFacilityCohort(rows, "batch", "a", 1), /使用済み/);
  assert.throws(() => disposeFacilityCohort(rows, "batch", 1), /未割当/);
  assert.equal(total(beginFacilityCohortWeek(rows, 1)).used, 200);
  assert.throws(() => beginFacilityCohortWeek(rows, 0), /週/);
  rows = beginFacilityCohortWeek(rows, 2);
  assert.equal(total(rows).used, 0);
  assert.throws(
    () => recordFacilityCohortUse(rows, "batch", target("a"), 1, 1),
    /週/,
  );
  rows = releaseFacilityCohort(rows, "batch", "a", 2);
  rows = allocateFacilityCohort(rows, "batch", target("b"), 2);
  assert.equal(facilityUnitCapacity(rows, target("b")).count, 5);
  assert.deepEqual(total(base), {
    count: 10,
    capacity: 300,
    fee: 10 * large.unitFee,
    cost: 10 * large.unitCost,
    value: 10 * large.unitCost,
    allocated: 0,
    used: 0,
  });
});

test("施設種類・整数・安全な金額上限・予約重複を拒否する", () => {
  const rows = stock(5);
  for (const r of [0, 2, 3, 4, 5, 6])
    assert.throws(
      () => allocateFacilityCohort(rows, "batch", target("x", r), 1),
      /一致/,
    );
  assert.throws(
    () => allocateFacilityCohort(rows, "batch", target("x", 1, retail), 1),
    /一致/,
  );
  for (const n of [-1, 0, 0.5, Infinity, NaN, Number.MAX_SAFE_INTEGER])
    assert.throws(
      () => purchaseFacilityCohort([], "x", large, n),
      /不正|範囲外/,
    );
  assert.throws(
    () => purchaseFacilityCohort([], "x", { ...large, kind: "retail" }, 1),
    /仕様/,
  );
  assert.throws(() => total([rows[0], rows[0]]), /重複/);
  assert.throws(
    () =>
      total([
        {
          ...rows[0],
          allocations: [
            { unitId: "a", count: 1, used: 0 },
            { unitId: "a", count: 1, used: 0 },
          ],
        },
      ]),
    /重複/,
  );
  assert.throws(
    () =>
      total([
        { ...rows[0], allocations: [{ unitId: "a", count: 6, used: 0 }] },
      ]),
    /保有数/,
  );
  assert.throws(
    () =>
      total([
        { ...rows[0], allocations: [{ unitId: "a", count: 1, used: 31 }] },
      ]),
    /超過/,
  );
  const store = purchaseFacilityCohort(
    [],
    "store",
    aggregateFacilityPackage(retail, 1),
    100,
  ).cohorts;
  assert.equal(
    facilityUnitCapacity(
      allocateFacilityCohort(store, "store", target("shop", 3, retail), 60),
      target("shop", 3, retail),
    ).capacity,
    600,
  );
});

test("減価償却・移管・売却は残存簿価を一度だけ除外し、そのほかの保有量を保存", () => {
  const source = allocateFacilityCohort(stock(10), "batch", target("a"), 3);
  const closed = depreciateFacilityCohorts(source);
  assert.equal(
    total(source).value - total(closed.cohorts).value,
    closed.depreciation,
  );
  assert.equal(closed.plantDelta, -closed.depreciation);
  const moved = transferFacilityCohort(closed.cohorts, [], "batch", "dest", 4);
  assert.equal(total(moved.source).count + total(moved.destination).count, 10);
  for (const field of [
    "value",
    "cost",
    "capacity",
    "fee",
    "count",
    "allocated",
    "used",
  ])
    assert.equal(
      total(moved.source)[field] + total(moved.destination)[field],
      total(closed.cohorts)[field],
    );
  assert.equal(moved.sourcePlantDelta + moved.destinationPlantDelta, 0);
  assert.equal(moved.destinationPlantDelta, total(moved.destination).value);
  assert.deepEqual(moved.destination[0].allocations, []);
  assert.throws(
    () => transferFacilityCohort(source, [], "batch", "dest", 8),
    /未割当/,
  );
  assert.throws(
    () => transferFacilityCohort(source, source, "batch", "dest", 1),
    /移管先/,
  );
  const disposed = disposeFacilityCohort(moved.destination, "dest", 3);
  assert.equal(total(disposed.cohorts).count, 1);
  assert.equal(
    total(moved.destination).value + disposed.plantDelta,
    total(disposed.cohorts).value,
  );
  assert.equal(total(moved.source).allocated, 3);
  const last = depreciateFacilityCohorts([
    { ...source[0], remaining: 1, unitValue: 7 },
  ]);
  assert.equal(last.depreciation, 70);
  assert.equal(total(last.cohorts).value, 0);
  assert.equal(total(last.cohorts).fee, 10 * large.unitFee);
});

test("帳簿の旧設備と新コホートは重複計上せず、法人内の設備割当を監査", () => {
  const p = { name: "試験素材", mat: true, price: 1, q: 50 };
  const spec = aggregateFacilityPackage(facility(p), 1);
  const u = {
    name: "生産",
    role: 1,
    ids: [],
    facilityAllocationId: "stable",
    task: { role: 1, item: 0 },
  };
  const buy = purchaseFacilityCohort([], "batch", spec, 3);
  const rows = allocateFacilityCohort(
    buy.cohorts,
    "batch",
    target("stable", 1, spec.key),
    2,
  );
  const book = openBook(1000, 0, 0, 50);
  book.facilityCohorts = rows;
  book.balance[A.Plant] += buy.plantDelta;
  assert.equal(auditFacilityCohortBook(book, [u], [p]).value, buy.plantDelta);
  assert.equal(
    auditFacilityCohortBook(book, [{ ...u, name: "改名済み" }], [p]).allocated,
    2,
  );
  assert.throws(() => auditFacilityCohortBook(book, [], [p]), /割当先/);
  assert.throws(
    () => auditFacilityCohortBook(book, [u, { ...u, name: "別名" }], [p]),
    /重複/,
  );
  assert.throws(
    () => auditFacilityCohortBook(book, [{ ...u, facilityLine: "small" }], [p]),
    /重複/,
  );
  assert.throws(
    () =>
      auditFacilityCohortBook(
        { ...book, balance: openBook(1000, 0, 0, 50).balance },
        [u],
        [p],
      ),
    /簿価/,
  );
});

test("旧セーブは基盤を生成せず、明示拡張セーブのみルート・完全子会社の設備を復元", async () => {
  const old = seedWorld("旧", 42, "legacy-facility-cohort", { companies: 6 });
  assert.equal(auditFacilityCohortWorld(old), undefined);
  const restoredOld = restore(old);
  assert.equal(restoredOld.book?.facilityCohorts, undefined);
  assert.ok(
    restoredOld.economy.firms.every(
      (f) => f.book?.facilityCohorts === undefined,
    ),
  );
  let g = world("新", 42, "new-facility-cohort", { companies: 6 });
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
  g.economyScale = "expanded-v1";
  g.fieldStaffPool = createFieldLaborPool({
    1: emptyFieldCohort(),
    3: emptyFieldCohort(),
  });
  const add = (book, units, id) => {
    const trade = purchaseFacilityCohort(
      [],
      id,
      aggregateFacilityPackage(retail, g.week),
      10,
    );
    const u = {
      name: "店舗",
      role: 3,
      ids: [],
      facilityAllocationId: "local-shop",
      task: { role: 3, name: "店舗", list: [], rate: 1 },
    };
    units.push(u);
    book.facilityCohorts = allocateFacilityCohort(
      trade.cohorts,
      id,
      target("local-shop", 3, retail),
      10,
    );
    book.balance[A.Plant] += trade.plantDelta;
    book.balance[A.Capital] -= trade.plantDelta;
  };
  add(g.book, g.units, "home");
  const child = g.economy.firms[subsidiary];
  add(child.book, child.business.units, "child");
  assert.doesNotThrow(() => auditFacilityCohortWorld(g));
  const view = firmState(g, subsidiary);
  assert.strictEqual(view.book.facilityCohorts, child.book.facilityCohorts);
  assert.throws(() => auditFacilityCohortWorld(view), /元の世界/);
  assert.throws(
    () => auditFacilityCohortWorld(directView(g, subsidiary)),
    /元の世界/,
  );
  const restored = await decode({ state: await encode(g), revision: 1 });
  assert.deepEqual(restored.book.facilityCohorts, g.book.facilityCohorts);
  assert.deepEqual(
    restored.economy.firms[subsidiary].book.facilityCohorts,
    child.book.facilityCohorts,
  );
  const invalid = structuredClone(g);
  invalid.economy.firms[
    subsidiary
  ].book.facilityCohorts[0].allocations[0].unitId = "missing";
  assert.throws(() => restore(invalid), /割当先/);
});
