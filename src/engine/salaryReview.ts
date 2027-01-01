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
