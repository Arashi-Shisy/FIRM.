import type { Game } from "./types";
import {
  A,
  settle,
  playerPost,
  closeBook,
  windDown,
  assets,
  carrying,
} from "./accounting";
import { companiesForWeek } from "./business";
import { live, contractRound } from "./contracts";
import { lines, tradeViews } from "./portfolio";
import { verifyCurrentYenContract } from "./yenContractSuccession";
import { saleable } from "./lifecycle";
import type { Company } from "./business";
import { auditFieldStaffWorld } from "./fieldStaff";
import {
  auditFacilityCohortWorld,
  beginFacilityCohortWeek,
} from "./facilityCohorts";
import { auditYenGroupBasis } from "./yenGroupBasis";
import { closeYenGroup } from "./yenConsolidation";
import { payYenPayrollsOnDraft } from "./yenPayroll";
import { weeklyYenInterest } from "./yenCashPlan";
import { yenEquipmentSummary } from "./yenEquipment";
import { sumMoney, subtractMoney, addMoney } from "./money";
import { PLAYER_BOOK_WEEKS } from "./history";
import { closeYenStartup } from "./yenStartup";

import { beginOrgWeek, finishOrgWeek } from "./orgManagement";
import {
  beginProductProfitWeek,
  finishProductProfitWeek,
} from "./productProfitCapture";
import { beginCareerWork, finishCareerWork } from "./careerExperience";
import { facilityAccess, facilityAllocation, lineSkill } from "./facilities";
import { settleYenStoresOnDraft } from "./exchange";
import { materials } from "./catalog";
import { renewPolicyContracts } from "./yenRenewal";
import { expandPolicyRetail } from "./yenPolicyRetail";
import { releaseYenAssignments } from "./yenSettlementExit";
import { execute } from "./operations";
import type { Unit } from "./types";

function unsupported(u: Unit) {
  return (
    u.task &&
    (![1, 2, 3, 6].includes(u.task.role) || u.role !== u.task.role || u.vacancy)
  );
}

function weeklyOperations(g: Game, all: Company[]) {
  const stages = new Map<number, Array<() => void>>();
  const depths = new Map<number, number>(),
    visiting = new Set<number>();
  function depth(id: number): number {
    const known = depths.get(id);
    if (known !== undefined) return known;
    const p = g.items[id];
    if (!p || visiting.has(id) || p.own)
      throw Error("円生産の材料参照が不正または循環しています");
    visiting.add(id);
    let level = 0;
    for (const m of materials(p)) level = Math.max(level, 1 + depth(m.id));
    visiting.delete(id);
    depths.set(id, level);
    return level;
  }
  function schedule(id: number, phase: number, fn: () => void) {
    const stage = depth(id) * 4 + phase;
    const list = stages.get(stage) ?? [];
    list.push(fn);
    stages.set(stage, list);
  }
  return {
    schedule,
    run() {
      const round = prepareDeliveries(g, all);
      if (round)
        for (const d of round.active) {
          const resale =
            g.companies[d.seller]?.channel === "卸売" ||
            all[d.seller].views?.some(
              (u) => u.task?.role === 6 && u.task.item === d.item,
            );
          schedule(d.item, resale ? 3 : 2, () => round.fulfill(d));
        }
      for (const k of Array.from(stages.keys()).sort((a, b) => a - b))
        for (const run of stages.get(k)!) run();
      round?.summarize();
    },
  };
}

function prepareDeliveries(g: Game, all: Company[]) {
  const e = g.economy,
    deals = e.contracts.filter(live);
  if (new Set(e.contracts.map((d) => d.id)).size !== e.contracts.length)
    throw Error("契約番号が重複しています");
  const byId = new Map(deals.map((d) => [d.id, d]));
  for (const d of deals) {
    verifyCurrentYenContract(g, d);
    const item = all[d.seller].state.items[d.sku];
    if (
      ![d.seller, d.buyer].includes(d.owner) ||
      d.seller === d.buyer ||
      !Number.isSafeInteger(d.count) ||
      d.count <= 0 ||
      !Number.isSafeInteger(d.price) ||
      d.price <= 0 ||
      !Number.isSafeInteger(d.sku) ||
      !Number.isSafeInteger(d.item) ||
      !item ||
      !saleable(item) ||
      !g.items[d.item] ||
      g.items[d.item].own ||
      (item.own ? item.category !== g.items[d.item].name : d.sku !== d.item) ||
      (d.status === "pending" && d.start != null && d.start !== g.week)
    )
      throw Error("円契約の当事者・数量・単価・商品が不正です");
  }
  const bound = new Set<string>();
  for (const c of all) {
    c.views = tradeViews(c.state.units);
    for (const u of c.state.units)
      for (const t of lines(u.task)) {
        const d = byId.get(t.contractId!),
          key = c.id + "/" + t.contractId;
        if (
          !d ||
          bound.has(key) ||
          t.role !== u.role ||
          t.buy !== (u.role === 6) ||
          c.id !== (t.buy ? d.buyer : d.seller) ||
          t.company !== (t.buy ? d.seller : d.buyer) ||
          t.item !== (t.buy ? d.item : d.sku) ||
          !Number.isSafeInteger(t.count) ||
          t.count < 1 ||
          u.ids.some((id) => !Number.isFinite(g.people[id]?.skills[u.role]))
        )
          throw Error("円契約の実担当・取引先が不明かスポット営業が未接続です");
        bound.add(key);
      }
  }
  if (!deals.length) return;
  for (const d of deals)
    for (const id of [d.seller, d.buyer])
      if (!bound.has(id + "/" + d.id))
        throw Error("円契約の両社の実担当が未確定です");
  const round = contractRound(g, all, g.week);
  round.review();
  return round;
}

// Internal production and settlement week. Never silently drop market assignments.
export function advanceYenSettlementWeek(source: Game) {
  const { scope } = auditYenGroupBasis(source),
    home = source.companies.length,
    w = source.week;
  if (
    source.homeView ||
    source.book!.failed != null ||
    source.book!.closed ||
    source.economy.contracts.some(
      (d) => live(d) && (!d.id || !["active", "pending"].includes(d.status)),
    ) ||
    source.units.some(unsupported) ||
    source.economy.firms.some(
      (f) => !f.business || f.business.units.some(unsupported),
    )
  )
    throw Error("円決算週の営業・稼働依存は未接続です");
  auditFieldStaffWorld(source);
  auditFacilityCohortWorld(source);
  let g = structuredClone(source);
  for (const [id, f] of source.economy.firms.entries())
    if (f.business?.management?.entry?.closing) g = closeYenStartup(g, id);
  g.economy.trades = g.economy.trades.filter((t) => t.week > w - 13);
  beginCareerWork(g);
  const all = companiesForWeek(g, w);
  for (const c of all) {
    const b = c.state.book!;
    if (!b.closed && b.failed == null) {
      settle(b);
      c.state.cash = b.balance[A.Cash];
    }
  }
  expandPolicyRetail(g, all, scope);
  payYenPayrollsOnDraft(all);
  const operations = weeklyOperations(g, all);
  const active = new Set<number>();
  for (const c of all) {
    const s = c.state,
      b = s.book!,
      f = g.economy.firms[c.id];
    if (b.closed) continue;
    const inventory =
      c.id === home ? g.items : Object.values(f.business!.inventory);
    if (
      sumMoney(inventory.map((p) => carrying(p, "JPY"))) !==
      b.balance[A.Inventory]
    )
      throw Error("円決算週の実在庫原価が不一致です");
    if (b.failed != null) {
      if (
        scope.has(c.id) ||
        c.employees.length ||
        s.units.some((u) => u.fieldStaff?.count)
      )
        throw Error("円破綻法人の支配・人員整理が未完了です");
      windDown(b, w);
    } else {
      const producing = s.units.some((u) => u.task);
      if (producing) {
        active.add(c.id);
        beginOrgWeek(s, w, c.employees);
        beginProductProfitWeek(s, w, c.employees, f ? "firm:" + c.id : "home");
        for (const p of inventory) delete p.weekly;
      }
      b.running = 0;

      playerPost(s, A.Interest, A.Cash, weeklyYenInterest(s));
      playerPost(s, A.Admin, A.Cash, yenEquipmentSummary(b).fee);
      if (producing) {
        const allocation = facilityAllocation(s);
        for (const u of s.units) {
          const t = u.task;
          if (t?.role !== 1) continue;
          const p = s.items[t.item];
          if (!p || !Number.isSafeInteger(t.item))
            throw Error("円生産品目が不正です");
          const indices = u.facilityAllocationId
            ? undefined
            : facilityAccess(allocation, u);
          const category = p.own
            ? g.items.findIndex((x) => !x.own && x.name === p.category)
            : t.item;
          operations.schedule(category, 1, () => {
            u.status = execute(
              s,
              t,
              lineSkill(s, u, p),
              u.ids,
              undefined,
              indices,
              undefined,
              undefined,
              { company: c, unit: u },
            );
          });
        }
      }
    }
  }
  operations.run();
  if (all.some((c) => c.state.units.some((u) => u.task?.role === 3)))
    settleYenStoresOnDraft(g, all);
  for (const c of all) {
    const s = c.state,
      b = s.book!,
      f = g.economy.firms[c.id],
      producing = active.has(c.id);
    if (b.closed) continue;
    if (b.failed == null) {
      if (producing) {
        b.stock = {};
        for (const [id, p] of s.items.entries()) {
          if (p.qty) b.stock[id] = [p.qty, carrying(p, "JPY")];
          if (f && (p.qty || p.own || f.business!.inventory[id]))
            f.business!.inventory[id] = p;
        }
        const after = f ? Object.values(f.business!.inventory) : s.items;
        if (
          sumMoney(after.map((p) => carrying(p, "JPY"))) !==
          b.balance[A.Inventory]
        )
          throw Error("円生産後の実在庫原価が不一致です");
      }
      const result = closeBook(
        b,
        w,
        c.id === home ? PLAYER_BOOK_WEEKS : undefined,
      );
      if (f && f.price != null) {
        f.history.push({
          week: w,
          sales: result.sales,
          profit: result.net,
          price: f.price,
        });
        if (f.history.length > 52) f.history.shift();
      }
      if (producing) {
        finishOrgWeek(s, b.weeks.at(-1)!, w);
        finishProductProfitWeek(s, b.weeks.at(-1)!, w);
        if (f) {
          f.business!.brand = s.brand;
          f.business!.orgWeek = s.orgWeek;
          f.business!.productProfit = s.productProfit;
        }
      }
    }
    s.cash = b.balance[A.Cash];
    s.debt = subtractMoney(-b.balance[A.Loan], b.internalDebt ?? 0);
    if (f) {
      f.assets = assets(b.balance, "JPY");
      f.debt = s.debt;
    }
  }
  finishCareerWork(g);
  renewPolicyContracts(g, all, scope);
  releaseYenAssignments(g, all, scope);
  closeYenGroup(g, w);
  g.week = addMoney(w, 1);
  for (const b of [g.book!, ...g.economy.firms.map((f) => f.book)]) {
    if (b.closed || b.failed != null) continue;
    if (b.facilityCohorts)
      b.facilityCohorts = beginFacilityCohortWeek(b.facilityCohorts, g.week);
    for (const lot of b.equipment) if (lot[2]) lot[2].used = 0;
  }
  auditFieldStaffWorld(g);
  auditFacilityCohortWorld(g);
  auditYenGroupBasis(g);
  return g;
}
