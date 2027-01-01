import type { Item } from "./types";
import { preparing } from "./lifecycle";

export function profitMaturity(item: Item, week: number) {
  return preparing(item) ||
    (item.own && item.launched != null && week - item.launched < 13)
    ? "先行投資"
    : "既存事業";
}

/** Use existing observations and current allocated payroll, not a second P&L. */
export function observedProductProfit(
  weeks: readonly { gross: number }[],
  allocatedPayroll: number,
  protectedDemand: boolean,
  early: boolean,
) {
  const gross = weeks.reduce((n, w) => n + w.gross, 0);
  const partial = gross - allocatedPayroll * weeks.length;
  const lossWeeks = weeks.filter((w) => w.gross < allocatedPayroll).length;
  const weak =
    weeks.length >= 8 &&
    partial < 0 &&
    lossWeeks >= 7 &&
    !protectedDemand &&
    !early;
  return { gross, partial, lossWeeks, weak };
}
