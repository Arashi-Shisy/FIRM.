import type { Game } from "./types";
import type { GroupState } from "./groupControl";
import type { ReorganizationDraft } from "./reorganization";
import type { Allocation } from "./restructure";
import {
  A,
  assets,
  liabilities,
  post,
  carrying,
  receiveExactTotal,
  closedStatements,
} from "./accounting";
import { auditYenGroupBasis, absorptionMovement } from "./yenGroupBasis";
import { addMoney, sumMoney, subtractMoney } from "./money";
import { markNoncashReorganization } from "./equipmentCash";
import { auditFacilityCohortWorld } from "./facilityCohorts";
import { auditFieldStaffWorld } from "./fieldStaff";
import { yenEquipmentSummary } from "./yenEquipment";
import { facilityAllocation } from "./facilities";
import { live } from "./contracts";
import {
  verifySuccession,
  succeedContracts,
  transferContractParties,
} from "./yenContractSuccession";
import { lines } from "./portfolio";
import { firmState } from "./business";
import { freezeLegacyOriginQuality } from "./inventoryLots";

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}
export interface YenAbsorption {
  week: number;
  id: number;
  basis: GroupState["basis"][number];
  balance: number[];
  loan: number;
  movement: number[];
}

function mergeOffice(g: Game, id: number) {
  const f = g.economy.firms[id],
    b = f.business!,
    ceo = f.ceo.person,
    home = g.companies.length;
  const members = new Set<number>(),
    unitNames = new Set(g.units.map((u) => u.name));
  const prior = facilityAllocation(firmState(g, id));
  const slots = b.units.map((u) => prior.assigned.get(u)?.[0]);
  const placed = new Set<number>();
  function assign(i: number) {
    check(
      members.has(i) && !placed.has(i) && i !== ceo,
      "吸収する人員が重複または所属不明です",
    );
    placed.add(i);
  }
  for (const [i, p] of g.economy.profiles.entries())
    if (p.employer === id) {
      const person = g.people[i];
      check(
        person &&
          !person.hired &&
          !p.retired &&
          (i === ceo ? p.executive === id : p.executive == null) &&
          Number.isSafeInteger(person.salary) &&
          person.salary >= 0 &&
          !g.units.some((u) => u.ids.includes(i)) &&
          !g.economy.groups.some((o) => o.manager === i) &&
          g.economy.firms.every(
            (other, j) =>
              j === id ||
              (!other.business?.units.some((u) => u.ids.includes(i)) &&
                !other.business?.groups.some((o) => o.manager === i)),
          ),
        "吸収する実人員の所属が不正です",
      );
      members.add(i);
      p.employer = null;
      delete p.executive;
      person.hired = true;
      person.unit = null;
      p.career.push("第" + g.week + "週 吸収合併により" + g.name + "へ移籍");
    }
  check(ceo != null && members.has(ceo), "吸収会社の実CEOが不明です");
  (f.formerExecutives ??= []).push({
    ...f.ceo,
    reason: "吸収合併",
    retiredWeek: g.week,
  });
  delete f.ceo.person;
  const unitOffset = g.units.length,
    groupOffset = g.economy.groups.length,
    children = new Set<string>();
  for (const o of b.groups) {
    check(
      !o.proposal && !o.delegation && !o.actual && !o.decisions?.length,
      "委任・当週実績のある組織は吸収できません",
    );
    if (o.manager != null) assign(o.manager);
    o.children = o.children.map((i) => {
      const key = o.division + ":" + i;
      check(
        Number.isSafeInteger(i) &&
          !children.has(key) &&
          (o.division ? b.groups[i] && !b.groups[i].division : b.units[i]),
        "吸収する組織階層が不正です",
      );
      children.add(key);
      return i + (o.division ? groupOffset : unitOffset);
    });
  }
  for (const u of b.units) {
    const t = u.task ?? u.vacancy;
    check(
      !unitNames.has(u.name) &&
        !(u.task && u.vacancy) &&
        (!t || (t.role === u.role && [1, 2, 3, 6].includes(t.role))) &&
        !u.trades?.length &&
        !u.retailSales &&
        !u.milestoneMetric &&
        u.inbound == null &&
        !Object.keys(u.usage ?? {}).length,
      "吸収するユニットの同名・実績・タスクが未対応です",
    );
    for (const l of lines(t))
      check(
        l.company !== home &&
          l.company !== id &&
          !l.backups?.includes(id) &&
          !l.backups?.includes(home),
        "吸収による内部取引は未対応です",
      );
    unitNames.add(u.name);
    for (const i of u.ids) {
      assign(i);
      g.people[i].unit = u.name;
    }
  }
  g.units.push(...b.units);
  g.economy.groups.push(...b.groups);
  const offset = g.book!.equipment.length;
  g.book!.equipment.push(...f.book.equipment);
  if (f.book.facilityCohorts?.length)
    (g.book!.facilityCohorts ??= []).push(...f.book.facilityCohorts);
  const after = facilityAllocation(g);
  for (const [i, u] of b.units.entries())
    if (u.facilityLine)
      check(
        slots[i] != null && after.assigned.get(u)?.[0] === slots[i]! + offset,
        "専用設備の実割当が変わります",
      );
  b.units = [];
  b.groups = [];
  f.book.equipment = [];
  delete f.book.facilityCohorts;
}

export function absorbYenLeaf(
  source: Game,
  d: ReorganizationDraft,
  allocation?: Allocation,
) {
  const { graph, scope, a } = auditYenGroupBasis(source),
    id = d.source,
    home = source.companies.length;
  const ls = source.group,
    child = source.economy.firms[id],
    basis = ls?.basis[id];
  check(
    d.kind === "absorb" &&
      Number.isSafeInteger(id) &&
      scope.has(id) &&
      graph.parent.get(id) === home &&
      ls &&
      basis?.ratio === 1 &&
      basis.week < source.week &&
      !graph.investments.get(id)?.length &&
      !a.stocks[id].listed &&
      child.business &&
      !child.business.absorbed &&
      !d.selected.length &&
      !Object.keys(d.placement).length &&
      Object.keys(allocation ?? {}).every((k) => k === "contracts"),
    "円吸収は本社直下の完全支配・非上場単独子会社のみ接続しています",
  );
  check(
    child.debt ===
      subtractMoney(
        -child.book.balance[A.Loan],
        child.book.internalDebt ?? 0,
      ) &&
      child.assets === assets(child.book.balance, "JPY") &&
      !ls.exits?.length &&
      !ls.formationNoncash?.length &&
      !ls.absorption &&
      !ls.absorbedPL &&
      !ls.noncash &&
      !ls.moves.some((m) => m.from === id || m.to === id) &&
      ls.rows.at(-1)?.week === source.week - 1 &&
      [
        ls.sales,
        ls.credit,
        ls.income,
        ls.capital ?? 0,
        ls.exitCash ?? 0,
        ls.exitGain ?? 0,
      ].every((v) => v === 0),
    "円吸収の当週取引・契約・未精算の依存があります",
  );
  const contracts = new Set(allocation?.contracts ?? []);
  const desks = child.business.units
    .flatMap((u) => lines(u.task ?? u.vacancy))
    .filter((l) => l.contractId != null);
  const active = source.economy.contracts.filter(
    (c) => live(c) && (c.seller === id || c.buyer === id || c.owner === id),
  );
  check(
    contracts.size === (allocation?.contracts?.length ?? 0) &&
      active.length === contracts.size &&
      desks.length === contracts.size,
    "円吸収は担当する全契約の明示選択が必要です",
  );
  for (const c of active) {
    const l = desks.find((l) => l.contractId === c.id);
    check(
      contracts.has(c.id) &&
        l &&
        c.owner === id &&
        !c.internal &&
        ["active", "pending"].includes(c.status) &&
        c.price > 0 &&
        Number.isSafeInteger(c.price) &&
        c.count === l.count &&
        c.count > 0 &&
        Number.isSafeInteger(c.count) &&
        c.credit === !!l.credit &&
        l.company >= 0 &&
        l.company < home &&
        l.company !== id &&
        c.buyer === (l.buy ? id : l.company) &&
        c.seller === (l.buy ? l.company : id) &&
        (l.buy ? c.item : c.sku) === l.item &&
        JSON.stringify(l.selection) === JSON.stringify(c.selection) &&
        !source.economy.contracts.some(
          (other) =>
            live(other) &&
            other.buyer === (l.buy ? home : l.company) &&
            other.seller === (l.buy ? l.company : home) &&
            other.sku === c.sku &&
            other.item === c.item,
        ),
      "円吸収の契約主体・担当または重複が不正です",
    );
    verifySuccession(source, c);
  }
  const field = auditFieldStaffWorld({ ...source, controlledId: home });
  auditFacilityCohortWorld({ ...source, controlledId: home });
  for (const i of [id, home]) {
    const b = a.books[i],
      items = i === id ? Object.values(child.business.inventory) : source.items;
    check(
      !b.closed &&
        b.failed == null &&
        !b.delta.some(Boolean) &&
        closedStatements(b, 1)[0]?.last === source.week - 1 &&
        !b.balance[A.Receivable] &&
        !b.balance[A.Payable] &&
        b.balance[A.Cash] >= 0 &&
        b.balance[A.Unpaid] === 0 &&
        items.every(
          (p) =>
            Number.isSafeInteger(p.deferred ?? 0) &&
            ((p.qty ?? 0) > 0
              ? (p.deferred ?? 0) <= carrying(p, "JPY")
              : !p.deferred),
        ) &&
        sumMoney(items.map((p) => carrying(p, "JPY"))) ===
          b.balance[A.Inventory],
      "円吸収は前週決算済み・債権債務精算済みの実帳簿が必要です",
    );
    yenEquipmentSummary(b);
  }
  const loans = ls.loans.filter((l) => l.from === id || l.to === id);
  check(
    loans.every((l) => l.from === home && l.to === id) &&
      !child.book.balance[A.Securities],
    "第三者貸付・持株が残っています",
  );
  const loan = sumMoney(loans.map((l) => l.amount)),
    balance = child.book.balance.slice(),
    movement = absorptionMovement(balance, basis.cost, loan);
  const g = structuredClone(source),
    group = g.group!,
    f = g.economy.firms[id],
    b = f.business!,
    to = g.book!,
    x = g.economy.exchange![id];
  for (const u of g.units)
    for (const line of [...lines(u.task), ...lines(u.vacancy)])
      check(
        line.company !== id && !line.backups?.includes(id),
        "親会社の取引先に消滅会社が残っています",
      );
  for (const [k, p] of Object.entries(b.inventory)) {
    const target = g.items[+k];
    check(
      String(+k) === k &&
        target &&
        !target.own &&
        !p.own &&
        p.name === target.name &&
        !p.batches?.length &&
        !p.weekly,
      "円吸収の製品権利または在庫が未対応です",
    );
    const n = p.qty ?? 0,
      cost = carrying(p, "JPY");
    check(
      (p.deferred ?? 0) <= cost &&
        (n || !p.deferred) &&
        sumMoney((p.origins ?? []).map((r) => r.qty)) <= n,
      "吸収在庫の内訳が不正です",
    );
    if (!n) continue;
    freezeLegacyOriginQuality(p);
    receiveExactTotal(target, n, cost, p.quality ?? p.q, "JPY");
    if (p.origins?.length) (target.origins ??= []).push(...p.origins);
    if (p.deferred)
      target.deferred = addMoney(target.deferred ?? 0, p.deferred);
    to.stock[+k] = [target.qty!, carrying(target, "JPY")];
  }
  const inherited = succeedContracts(g, contracts);
  mergeOffice(g, id);
  transferContractParties(g, inherited, id, home);
  markNoncashReorganization(to);
  for (const [i, n] of movement.entries())
    if (i !== A.Retained && n)
      post(to, n > 0 ? i : A.Retained, n > 0 ? A.Retained : i, Math.abs(n));
  check(
    to.delta.every((v, i) => v === movement[i]),
    "円吸収の移管仕訳が不一致です",
  );
  group.absorption = {
    id,
    week: g.week,
    basis: group.basis[id],
    balance,
    movement,
    loan,
  };
  group.mergedGoodwill = addMoney(group.mergedGoodwill ?? 0, basis.goodwill);
  delete group.basis[id];
  group.loans = group.loans.filter((l) => l.to !== id);
  if (group.focus === id) delete group.focus;
  if (g.controlledId === id) g.controlledId = home;
  x.holders[home].qty = x.holders[home].cost = 0;
  x.treasury = x.issued;
  b.absorbed = { by: home, week: g.week };
  b.inventory = {};
  b.direct = false;
  f.book.balance.fill(0);
  f.book.internalDebt = 0;
  f.book.stock = {};
  f.book.closed = true;
  f.book.failed = g.week;
  f.assets = f.debt = 0;
  f.products = [];
  g.companies[id].makes = [];
  g.companies[id].buys = [];
  g.cash = to.balance[A.Cash];
  g.debt = subtractMoney(-to.balance[A.Loan], to.internalDebt ?? 0);
  check(
    g.cash === addMoney(source.cash, balance[A.Cash]) &&
      sumMoney(g.items.map((p) => carrying(p, "JPY"))) ===
        to.balance[A.Inventory] &&
      assets(to.balance, "JPY") ===
        sumMoney([
          assets(source.book!.balance, "JPY"),
          assets(balance, "JPY"),
          -basis.cost,
          -loan,
        ]) &&
      liabilities(to.balance, "JPY") ===
        sumMoney([
          liabilities(source.book!.balance, "JPY"),
          liabilities(balance, "JPY"),
          -loan,
        ]),
    "吸収の実資産・負債が不一致です",
  );
  yenEquipmentSummary(to);
  auditFacilityCohortWorld({ ...g, controlledId: home });
  check(
    JSON.stringify(auditFieldStaffWorld({ ...g, controlledId: home })) ===
      JSON.stringify(field),
    "吸収で労働人口が変化しました",
  );
  auditYenGroupBasis(g);
  return g;
}
