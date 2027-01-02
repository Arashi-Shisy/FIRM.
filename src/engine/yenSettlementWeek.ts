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
import { live } from "./contracts";
import { auditFieldStaffWorld } from "./fieldStaff";
import {
  auditFacilityCohortWorld,
  beginFacilityCohortWeek,
} from "./facilityCohorts";
import { auditYenGroupBasis } from "./yenGroupBasis";
import { closeYenGroup } from "./yenConsolidation";
import { payYenPayroll } from "./yenPayroll";
import { weeklyYenInterest } from "./yenCashPlan";
import { yenEquipmentSummary } from "./yenEquipment";
import { sumMoney, subtractMoney, addMoney } from "./money";
import { PLAYER_BOOK_WEEKS } from "./history";
import { closeYenStartup } from "./yenStartup";

// Integration boundary for real books in weeks with no market activity.
// Never advance a production, retail, trading or development assignment
// through a financial close without running its operating phase.
export function advanceYenSettlementWeek(source: Game) {
  const { scope } = auditYenGroupBasis(source),
    home = source.companies.length,
    w = source.week;
  if (
    source.homeView ||
    source.book!.failed != null ||
    source.book!.closed ||
    source.economy.contracts.some(live) ||
    source.units.some((u) => u.task) ||
    source.economy.firms.some(
      (f) => !f.business || f.business.units.some((u) => u.task),
    )
  )
    throw Error("円決算週の営業・稼働依存は未接続です");
  auditFieldStaffWorld(source);
  auditFacilityCohortWorld(source);
  let g = structuredClone(source);
  for (const [id, f] of source.economy.firms.entries())
    if (f.business?.management?.entry?.closing) g = closeYenStartup(g, id);
  for (const c of companiesForWeek(g, w)) {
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
      settle(b);
      s.cash = b.balance[A.Cash];
      payYenPayroll(c);
      playerPost(s, A.Interest, A.Cash, weeklyYenInterest(s));
      playerPost(s, A.Admin, A.Cash, yenEquipmentSummary(b).fee);
      closeBook(b, w, c.id === home ? PLAYER_BOOK_WEEKS : undefined);
    }
    s.cash = b.balance[A.Cash];
    s.debt = subtractMoney(-b.balance[A.Loan], b.internalDebt ?? 0);
    if (f) {
      f.assets = assets(b.balance, "JPY");
      f.debt = s.debt;
    }
  }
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
