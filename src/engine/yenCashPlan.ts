import { A, type Book } from "./accounting";
import { activitySpending } from "./activitySpending";
import { upkeep } from "./facilities";
import { addMoney, assertMoney, multiplyMoney, subtractMoney, mulDivMoney, transactionAmount } from "./money";
import { yenPayrollSummary } from "./yenPayroll";
import { yenOperatingCost } from "./yenProduction";
import { assertYenCompany } from "./yenTradeExecution";
import type { Company } from "./business";
import type { Game } from "./types";

// An explicit funding scenario, not a command or a manufactured quotation.
// The eventual planning engine must supply the full list of quantities and
// accepted spot quotations for the same company/week and excluded unit.
export interface YenWeekPlan {
  moneyUnit: "JPY";
  company: number;
  week: number;
  excludeUnit?: number;
  production: readonly { item: number; quantity: number }[];
  spotPurchases: readonly { moneyUnit: "JPY"; seller: number; item: number; quantity: number; price: number; credit: boolean }[];
  unquotedItems: number;
}
export interface YenCashPlanInput { company: Company; plan: YenWeekPlan }
function nonnegative(n: number) {
  if (assertMoney(n) < 0) throw Error("資金計画の金額または数量が不正です");
  return n;
}
function sum(...values: number[]) { return values.reduce(addMoney, 0); }
function subtract(start: number, ...values: number[]) { return values.reduce(subtractMoney, start); }
function actualBook(g: Game): Book {
  const b = g.book;
  if (g.moneyUnit !== "JPY" || b?.moneyUnit !== "JPY" || b.closed ||
      g.cash !== b.balance[A.Cash] ||
      g.debt !== subtractMoney(-b.balance[A.Loan], nonnegative(b.internalDebt ?? 0)))
    throw Error("円資金計画の実帳簿が不正です");
  return b;
}
export function weeklyYenInterest(g: Game) {
  actualBook(g);
  // Same weekly basis-points rate as legacy. No change to the loan制度 yet.
  const rate = nonnegative(subtractMoney(g.economy.rate, multiplyMoney(3, g.economy.bank)));
  return mulDivMoney(nonnegative(g.debt), rate, 10000, "ceil");
}
function counterparty(g: Game, own: number, id: number) {
  if (!Number.isSafeInteger(id) || id < 0 || id > g.companies.length || id === own)
    throw Error("資金計画の取引法人が不正です");
}
function quantity(n: number) {
  if (!nonnegative(n)) throw Error("資金計画の数量が不正です");
  return n;
}
function variable(c: Company, plan: YenWeekPlan, excludeUnit?: number) {
  const g = c.state;
  if (!plan || plan.moneyUnit !== "JPY" || plan.company !== c.id || plan.week !== g.week ||
      plan.excludeUnit !== excludeUnit || !Array.isArray(plan.production) || !Array.isArray(plan.spotPurchases))
    throw Error("明示円の生産計画・見積がありません");
  if (nonnegative(plan.unquotedItems) !== 0)
    throw Error("未見積品目があるため資金予測は未算出です");
  let operating = 0, spotOut = 0, spotCreditOut = 0;
  const made = new Set<number>(), quoted = new Set<string>();
  for (const row of plan.production) {
    const p = g.items[row.item];
    if (!Number.isSafeInteger(row.item) || !p || (!p.mat && !p.own) || made.has(row.item))
      throw Error("生産見込み品目が不正または重複しています");
    made.add(row.item);
    operating = addMoney(operating, transactionAmount(yenOperatingCost(p), quantity(row.quantity)));
  }
  for (const q of plan.spotPurchases) {
    counterparty(g, c.id, q.seller);
    const p = g.items[q.item], key = q.seller + ":" + q.item;
    if (q.moneyUnit !== "JPY" || !Number.isSafeInteger(q.item) || !p || p.own ||
        typeof q.credit !== "boolean" || quoted.has(key))
      throw Error("明示円の仕入見積が不正または重複しています");
    quoted.add(key);
    if (!nonnegative(q.price)) throw Error("円仕入見積の単価は1円以上が必要です");
    const amount = transactionAmount(q.price, quantity(q.quantity));
    if (q.credit) spotCreditOut = addMoney(spotCreditOut, amount);
    else spotOut = addMoney(spotOut, amount);
  }
  return { operating, spotOut, spotCreditOut, unquotedItems: 0 };
}

export function yenCashPlan(c: Company, plan: YenWeekPlan, excludeUnit?: number) {
  assertYenCompany(c);
  const g = c.state, b = actualBook(g);
  if (b.failed != null) throw Error("倒産済み法人の通常資金計画は未算出です");
  if (excludeUnit !== undefined && (!Number.isSafeInteger(excludeUnit) || !g.units[excludeUnit]))
    throw Error("除外ユニットが不正です");
  const projected = variable(c, plan, excludeUnit);
  const wages = yenPayrollSummary(c).total, interest = weeklyYenInterest(g), maintenance = upkeep(b);
  const receivable = nonnegative(b.balance[A.Receivable]), payable = nonnegative(-b.balance[A.Payable]);
  const { research, advertising, recruiting } = activitySpending(g, excludeUnit);
  const activities = sum(research, advertising, recruiting);
  let contractIn = 0, contractOut = 0, creditIn = 0, creditOut = 0;
  const ids = new Set<number>();
  if (!Array.isArray(g.economy.contracts)) throw Error("円資金計画の契約データがありません");
  for (const d of g.economy.contracts) {
    if (d.status !== "pending" && d.status !== "active") continue;
    if (d.seller !== c.id && d.buyer !== c.id) continue;
    if (ids.has(d.id) || !Number.isSafeInteger(d.id) || d.id < 0 || d.seller === d.buyer ||
        (d.credit !== undefined && typeof d.credit !== "boolean"))
      throw Error("契約の重複または取引条件が不正です");
    ids.add(d.id);
    counterparty(g,c.id,d.seller === c.id ? d.buyer : d.seller);
    if (d.price === undefined || !nonnegative(d.price)) throw Error("円契約の単価が未確定です");
    const amount = transactionAmount(d.price, quantity(d.count));
    if (d.seller === c.id) {
      if (d.credit) creditIn = addMoney(creditIn, amount);
      else contractIn = addMoney(contractIn, amount);
    } else {
      if (d.credit) creditOut = addMoney(creditOut, amount);
      else contractOut = addMoney(contractOut, amount);
    }
  }
  const fixedForecast = subtract(addMoney(g.cash, receivable), payable, wages, interest, maintenance);
  const contractForecast = subtract(addMoney(subtractMoney(fixedForecast, activities), contractIn), contractOut);
  return { wages, interest, receivable, payable, maintenance, research, advertising, recruiting,
    activities, fixedForecast, contractIn, contractOut, creditIn, creditOut, ...projected,
    contractForecast, forecast: subtract(contractForecast, projected.operating, projected.spotOut) };
}
