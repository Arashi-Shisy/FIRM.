import { A } from "./accounting";
import { upkeep } from "./facilities";
import type { Game } from "./types";
import { quarterReview } from "./personnelReview";
import { viewerCompany } from "./personnelKnowledge";
export const salaryPolicies = [
  "市場相場へ引上げ",
  "期待以上の社員に昇給",
  "全従業員に昇給",
] as const;
export type SalaryPolicy = "market" | "merit" | "all";
export type MeritRaise = { company: number; quarterEnd: number };
export type SalaryChange = {
  id: number;
  before: number;
  after: number;
  merit?: MeritRaise;
};
export const maxWeeklySalary = 100;
/** Preview and application share exactly the same calculation; no hidden skills. */
export function salaryReviewPlan(
  g: Game,
  policy: SalaryPolicy,
): SalaryChange[] {
  if (!["market", "merit", "all"].includes(policy))
    throw Error("給与見直し方針を確認してください");
  const company = viewerCompany(g);
  const end = Math.floor((g.week - 1) / 13) * 13;
  return g.people.flatMap((person, id) => {
    const p = g.economy.profiles[id];
    if (
      !person.hired ||
      p.retired ||
      p.executive != null ||
      person.salary >= maxWeeklySalary
    )
      return [];
    const before = person.salary;
    let after = before,
      merit: MeritRaise | undefined;
    if (policy === "market")
      after = Math.min(maxWeeklySalary, Math.max(before, g.economy.wage));
    else if (policy === "all") after = before + 1;
    else {
      const review = quarterReview(p.reviews, company, g.week)[0];
      if (
        !review ||
        review.quarterEnd !== end ||
        review.grade !== "exceeded" ||
        (p.lastMeritRaise?.company === company &&
          p.lastMeritRaise.quarterEnd === end)
      )
        return [];
      after = before + 1;
      merit = { company, quarterEnd: end };
    }
    return after > before
      ? [{ id, before, after, ...(merit ? { merit } : {}) }]
      : [];
  });
}
export function changeSalary(
  g: Game,
  id: number,
  after: number,
  merit?: MeritRaise,
) {
  const person = g.people[id],
    p = g.economy.profiles[id];
  if (
    !person?.hired ||
    p?.retired ||
    p?.executive != null ||
    !Number.isInteger(after) ||
    after <= person.salary ||
    after > maxWeeklySalary
  )
    throw Error("昇給額・所属を確認してください");
  const before = person.salary;
  person.salary = after;
  if (merit) p.lastMeritRaise = merit;
  // No instant satisfaction bonus: the actual weekly wage/role/environment
  // determines morale through the existing career simulation.
  p.career.push(`第${g.week}週 昇給：週給${before}→${after}万円`);
}

/** NPC companies review pay after the quarter closes. Both cash and sustained
 * earnings cap the recurring cost; no automatic raises for direct control. */
export function reviewNpcPay(
  g: Game,
  company: number,
  ids: number[],
  payroll: number,
  commitments: number,
): number {
  const f = g.economy.firms[company];
  if (
    g.week < 1 ||
    g.week % 13 ||
    company === g.controlledId ||
    !f?.business ||
    f.business.direct ||
    f.book.failed != null
  )
    return 0;
  const history = f.history.slice(-13);
  if (history.length < 13) return 0;
  const profit = history.reduce((n, h) => n + h.profit, 0);
  const fixed =
    payroll +
    upkeep(f.book) +
    Math.ceil((Math.max(0, -f.book.balance[A.Loan]) * g.economy.rate) / 10000);
  const reserve = Math.max(13 * fixed, f.business.reserve ?? 0);
  const cash =
    f.book.balance[A.Cash] +
    f.book.balance[A.Payable] +
    f.book.balance[A.Unpaid] -
    commitments -
    reserve;
  const budget = Math.max(
    0,
    Math.floor(Math.min(cash / 13, (profit * 0.15) / 13)),
  );
  if (!budget) return 0;
  const candidates = ids
    .flatMap((id) => {
      const person = g.people[id],
        p = g.economy.profiles[id];
      if (
        p.employer !== company ||
        p.retired ||
        p.executive != null ||
        person.salary >= maxWeeklySalary
      )
        return [];
      const r = quarterReview(p.reviews, company, g.week + 1)[0];
      const merit =
        r?.quarterEnd === g.week &&
        r.grade === "exceeded" &&
        !(
          p.lastMeritRaise?.company === company &&
          p.lastMeritRaise.quarterEnd === g.week
        );
      const gap = g.economy.wage - person.salary;
      // Market correction first; a demonstrated strong quarter may justify a
      // modest premium, but not unlimited quarterly compounding.
      if (gap <= 0 && (!merit || person.salary >= g.economy.wage + 2))
        return [];
      return [{ id, gap, merit }];
    })
    .sort(
      (a, b) =>
        b.gap - a.gap || Number(b.merit) - Number(a.merit) || a.id - b.id,
    );
  let count = 0;
  for (const { id, merit } of candidates.slice(0, budget)) {
    const person = g.people[id],
      p = g.economy.profiles[id];
    const before = person.salary++;
    if (merit) p.lastMeritRaise = { company, quarterEnd: g.week };
    p.career.push(`第${g.week}週 昇給：週給${before}→${person.salary}万円`);
    count++;
  }
  return count;
}
