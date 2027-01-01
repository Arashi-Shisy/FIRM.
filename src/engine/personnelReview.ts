/**
 * Human performance assessment is an observation, not a second hidden skill.
 * All input is attributable team work and explicit operating constraints.
 * The caller must never use innate sense/growth or enterprise profit as an
 * individual performance metric.
 */
export type ReviewOutcome =
  "exceeded" | "met" | "below" | "blocked" | "unobserved";
export const reviewLabels = {
  exceeded: "期待以上",
  met: "期待通り",
  below: "改善余地",
  unobserved: "判断材料不足",
} as const;
export type ReviewGrade = keyof typeof reviewLabels;

export type WorkEvidence = {
  /** Completed work demonstrable in operation results. */
  executed: boolean;
  /** Comparable actual and feasible planned work in the same unit. */
  actual?: number;
  expected?: number;
  /** An independently documented impediment, not an employee fault. */
  constraint?: string;
  /** A shortfall is assessable only when the comparison is attributable
   * to the team and material/capacity/finance/market constraints were checked. */
  comparable?: boolean;
};
export type WorkObservation = { outcome: ReviewOutcome; constraint?: string };

export function classifyEvidence(e: WorkEvidence): WorkObservation {
  if (e.constraint) return { outcome: "blocked", constraint: e.constraint };
  if (
    e.comparable &&
    e.expected != null &&
    e.actual != null &&
    Number.isFinite(e.expected) &&
    Number.isFinite(e.actual) &&
    e.expected > 0 &&
    e.actual >= 0
  ) {
    if (e.actual > e.expected && e.actual >= e.expected * 1.1)
      return { outcome: "exceeded" };
    return { outcome: e.actual >= e.expected ? "met" : "below" };
  }
  return { outcome: e.executed ? "met" : "unobserved" };
}

/** Concrete evidence of a blocked operation. Idle and plan-satisfied work
 * are explicitly not failures; unknown/rejected results are not imputed. */
export function operationConstraint(status = ""): string | undefined {
  if (/不足：|素材不足|材料不足|供給不足|販売在庫なし/.test(status))
    return "素材・供給";
  if (/資金不足|資金枠なし|開発費不足|広報費不足|活動費不足/.test(status))
    return "資金・予算";
  if (/設備不足|店舗能力不足|人員不足|取引管理能力不足/.test(status))
    return "設備・人員体制";
  if (/先方|取引停止|発表前・広告不可/.test(status)) return "取引先・市場条件";
  return undefined;
}

export type ReviewCounts = Record<ReviewOutcome, number>;
export type ReviewRecord = {
  company: number;
  /** Last calendar week of this 13-week quarter. */
  quarterEnd: number;
  /** An employee can provide at most one observed work outcome per week. */
  lastWeek: number;
  counts: ReviewCounts;
  constraints?: Partial<Record<string, number>>;
};
export type PersonnelReviews = ReviewRecord[];
export const REVIEW_QUARTERS = 8;
export const quarterEndOf = (week: number) => Math.ceil(week / 13) * 13;

export function emptyCounts(): ReviewCounts {
  return { exceeded: 0, met: 0, below: 0, blocked: 0, unobserved: 0 };
}

/** The current company/quarter is the only mutable observation bucket.
 * Historical reviews retain employer attribution without an all-company×people table.
 * Nothing before migration is fabricated. */
export function appendReview(
  records: PersonnelReviews | undefined,
  company: number,
  week: number,
  observation: WorkObservation,
): PersonnelReviews {
  if (!Number.isInteger(week) || week < 1 || company < 0) return records ?? [];
  const end = quarterEndOf(week);
  const existing = records ?? [];
  if (existing.some((r) => r.lastWeek >= week)) return existing;
  const retained = existing.filter(
    (r) => r.quarterEnd > end - REVIEW_QUARTERS * 13,
  );
  const index = retained.findIndex(
    (r) => r.company === company && r.quarterEnd === end,
  );
  const previous = index >= 0 ? retained[index] : undefined;
  const row: ReviewRecord = {
    company,
    quarterEnd: end,
    lastWeek: week,
    counts: { ...(previous?.counts ?? emptyCounts()) },
    ...(previous?.constraints
      ? { constraints: { ...previous.constraints } }
      : {}),
  };
  row.counts[observation.outcome]++;
  if (observation.constraint) {
    row.constraints ??= {};
    row.constraints[observation.constraint] =
      (row.constraints[observation.constraint] ?? 0) + 1;
  }
  if (index >= 0) retained[index] = row;
  else retained.push(row);
  return retained;
}

export function reviewGrade(counts: ReviewCounts): ReviewGrade {
  const assessed = counts.exceeded + counts.met + counts.below;
  // An employee must have actually had a fair opportunity to do their work.
  if (assessed < 4 || counts.blocked > assessed) return "unobserved";
  const rate = (counts.exceeded + counts.met) / assessed;
  if (counts.exceeded >= 2 && rate >= 0.8) return "exceeded";
  if (rate >= 0.7) return "met";
  return "below";
}

export function quarterReview(
  records: PersonnelReviews | undefined,
  company: number,
  now: number,
) {
  return (records ?? [])
    .filter((r) => r.company === company && r.quarterEnd < now)
    .sort((a, b) => b.quarterEnd - a.quarterEnd)
    .map((r) => ({ ...r, grade: reviewGrade(r.counts) }));
}
