import type { Game, Unit } from "./types";
import type { Allocation } from "./restructure";
import {
  reorganizationDependencies,
  type ReorganizationDraft,
} from "./reorganization";
import { firmState } from "./business";
import { facilityAllocation, keyFor } from "./facilities";
import { lines } from "./portfolio";
import { live } from "./contracts";
import { assertMoney } from "./money";
import { economyScale } from "./fieldStaff";
import { auditFacilityCohortWorld } from "./facilityCohorts";
import type { VerifiedFormationEquipment } from "./yenFormationEquipment";

function check(ok: unknown, text: string): asserts ok {
  if (!ok) throw Error(text);
}
function distinct(ids: number[]) {
  check(
    Array.isArray(ids) &&
      new Set(ids).size === ids.length &&
      ids.every((i) => Number.isSafeInteger(i) && i >= 0),
    "円再編の明示選択が重複または不正です",
  );
  return new Set(ids);
}
const view = (g: Game, id: number) =>
  id === g.companies.length ? g : firmState(g, id);
export function planYenFormation(
  g: Game,
  d: ReorganizationDraft,
  a: Allocation,
) {
  check(
    !g.homeView &&
      g.moneyUnit === "JPY" &&
      Number.isSafeInteger(d.source) &&
      d.source >= 0 &&
      d.source <= g.companies.length,
    "円移管の原本法人が不正です",
  );
  const parent = d.source,
    s = view(g, parent),
    book = s.book!,
    picked = new Set(d.selected);
  const moving = new Set<number>(),
    moved: Unit[] = [],
    left: Unit[] = [];
  for (const [i, u] of s.units.entries()) {
    if (!picked.has(parent + ":unit:" + i)) {
      left.push(u);
      continue;
    }
    moving.add(i);
    moved.push(u);
    const t = u.task ?? u.vacancy;
    if (!t) continue;
    check(
      !(u.task && u.vacancy) &&
        t.role === u.role &&
        [1, 2, 3, 6].includes(t.role) &&
        (!u.task ||
          u.ids.some(
            (id) => id !== d.ceo && picked.has(parent + ":person:" + id),
          )),
      "円移管の稼働タスク・配置人員が不正または未接続です",
    );
    if (t.role === 3) {
      check(t.list.length > 0, "取扱商品がありません");
      distinct(t.list);
    } else
      check(
        t.item != null && Number.isSafeInteger(t.item) && s.items[t.item],
        "稼働タスクの品目が不明です",
      );
    for (const l of lines(t))
      check(
        l.buy === (u.role === 6) &&
          l.role === u.role &&
          Number.isSafeInteger(l.count) &&
          l.count > 0 &&
          Number.isSafeInteger(l.company) &&
          l.company >= -1 &&
          l.company <= g.companies.length &&
          l.company !== parent,
        "円移管の取引担当が不正です",
      );
  }
  check(moved.length, "円現物出資はユニットの依存選択のみ接続しています");
  auditFacilityCohortWorld({ ...g, controlledId: g.companies.length });
  const deps = reorganizationDependencies(s, parent, moved, left, false);
  const eligible = new Set(deps.products.map((p) => p.id)),
    products = distinct(a.products ?? []);
  const item = (i: number) => {
    check(
      Number.isSafeInteger(i) &&
        i >= 0 &&
        s.items[i] &&
        (!s.items[i].own || products.has(i)),
      "円移管の実SKUと製品権利を一緒に選択してください",
    );
  };
  const contracts = distinct(a.contracts ?? []),
    bound = new Set<number>();
  const slots = distinct(a.equipment ?? []),
    cohorts = new Map(Object.entries(a.cohorts ?? {}));
  const keys = new Set(deps.facilities.map((f) => f.name));
  check(!deps.untypedEquipment, "用途不明の設備があります");
  check(
    !cohorts.size || economyScale(g) === "expanded-v1",
    "集計設備は拡張世界のみ接続しています",
  );
  for (const sku of Object.keys(a.inventory ?? {}))
    check(eligible.has(+sku), "移管ユニットが使う在庫のみ接続しています");
  for (const u of moved) {
    const t = u.task ?? u.vacancy;
    if (t?.item != null) item(t.item);
    if (t?.role === 3) {
      t.list.forEach(item);
      for (const i of Object.keys(t.selections ?? {}))
        check(t.list.includes(+i), "店頭選択の商品が不明です");
    }
    const key = keyFor(s, t);
    if (key) {
      const reserved = book.facilityCohorts?.some(
        (c) =>
          cohorts.has(c.id) &&
          c.allocations.some((r) => r.unitId === u.facilityAllocationId),
      );
      check(
        u.facilityAllocationId
          ? reserved
          : deps.facilities.some(
              (f) =>
                f.name === key &&
                f.lots.some(
                  (l) => slots.has(l.index) && (u.facilityLine || !l.dedicated),
                ),
            ),
        "稼働タスクの実設備を選択してください",
      );
    }
    for (const l of lines(t)) {
      item(l.item);
      if (l.contractId == null) continue;
      const matches = g.economy.contracts.filter((c) => c.id === l.contractId),
        c = matches[0];
      check(
        matches.length === 1 &&
          contracts.has(c.id) &&
          !bound.has(c.id) &&
          c.owner === parent &&
          (c.status === "pending" || c.status === "active") &&
          !c.internal &&
          !c.credit &&
          !l.credit &&
          Number.isSafeInteger(c.opened) &&
          c.opened <= g.week &&
          Number.isSafeInteger(c.start) &&
          Number.isSafeInteger(c.end) &&
          c.start! >= c.opened &&
          c.end! >= g.week &&
          c.end! >= c.start! &&
          c.last == null &&
          !c.history?.length &&
          c.due === 0 &&
          c.delivered === 0 &&
          c.amount === 0 &&
          c.profit === 0 &&
          assertMoney(c.price) > 0 &&
          assertMoney(c.term) > 0 &&
          c.count === l.count &&
          c.buyer === (l.buy ? parent : l.company) &&
          c.seller === (l.buy ? l.company : parent) &&
          (l.buy ? c.item : c.sku) === l.item &&
          l.company >= 0 &&
          JSON.stringify(l.selection) === JSON.stringify(c.selection),
        "円契約の承継選択・当事者・履行または精算状態が不正です",
      );
      bound.add(c.id);
    }
  }
  check(contracts.size === bound.size, "契約と担当を一緒に選択してください");
  for (const u of left)
    for (const l of [...lines(u.task), ...lines(u.vacancy)])
      check(
        !contracts.has(l.contractId!),
        "残留担当と承継契約が重複しています",
      );
  for (const c of g.economy.contracts)
    if (live(c) && c.seller === parent && products.has(c.sku))
      check(bound.has(c.id), "稼働中の製品契約が残留します");
  for (const [i, o] of s.economy.groups.entries()) {
    if (
      !picked.has(
        parent + ":" + (o.division ? "division" : "department") + ":" + i,
      ) ||
      !o.plan
    )
      continue;
    const p = o.plan;
    for (const n of [p.people, p.revenue, p.budget])
      if (n != null) check(assertMoney(n) >= 0, "組織計画が不正です");
    for (const r of p.production ?? []) {
      item(r.item);
      check(
        eligible.has(r.item) &&
          assertMoney(r.quantity) >= 0 &&
          assertMoney(r.stock ?? 0) >= 0,
        "組織計画の生産対象が不正です",
      );
    }
  }
  const inventory = Object.entries(a.inventory ?? {}).map(([k, quantity]) => {
    check(String(+k) === k, "円移管の在庫IDが不正です");
    return { sku: +k, quantity, original: s.items[+k] };
  });
  const rights = [...products]
    .sort((a, b) => a - b)
    .map((sku) => ({ sku, original: s.items[sku] }));
  const equipment: VerifiedFormationEquipment[] = [];
  const allowed = new Set<number | string>(
    deps.facilities.flatMap((f) => f.lots.map((l) => l.index)),
  );
  for (const index of [...slots].sort((a, b) => a - b))
    equipment.push({
      kind: "individual",
      index,
      original: book.equipment[index],
    });
  for (const [id, count] of cohorts) {
    const original = book.facilityCohorts?.find((c) => c.id === id);
    check(
      original &&
        keys.has(original.key) &&
        original.usageWeek <= g.week &&
        original.allocations.some((r) =>
          moved.some((u) => u.facilityAllocationId === r.unitId),
        ),
      "円設備の予約対象が不明です",
    );
    allowed.add(id);
    equipment.push({ kind: "cohort", id, count, original });
  }
  const before = facilityAllocation(s);
  function finish(q: Game, owner: number, child: number) {
    for (const c of q.economy.contracts)
      if (contracts.has(c.id)) {
        c.owner = child;
        if (c.seller === owner) c.seller = child;
        else c.buyer = child;
        for (const b of [...q.economy.firms.map((f) => f.business!), q])
          for (const u of b.units)
            for (const l of [...lines(u.task), ...lines(u.vacancy)])
              if (l.contractId === c.id) l.company = l.buy ? c.seller : c.buyer;
      }
    for (const [id, units] of [
      [owner, left],
      [child, moved],
    ] as const) {
      const after = view(q, id),
        assignment = facilityAllocation(after);
      units.forEach((u, i) => {
        const slot = before.assigned.get(u)?.[0];
        if (slot == null) return;
        const index = assignment.assigned.get(after.units[i])?.[0];
        check(
          index != null &&
            index ===
              book.equipment
                .slice(0, slot)
                .filter((_, j) => slots.has(j) === (id === child)).length,
          "円移管後の専用設備が変わりました",
        );
      });
    }
    auditFacilityCohortWorld({ ...q, controlledId: q.companies.length });
  }
  return {
    moving,
    eligible,
    inventory,
    rights,
    equipment: { eligible: allowed, requests: equipment },
    finish,
    contracts,
  };
}
