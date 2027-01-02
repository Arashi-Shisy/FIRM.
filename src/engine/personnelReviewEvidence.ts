import { addMoney } from "./money";
import type { YenObservationPatch } from "./yenTradeObservations";
import { recordRetailMetric } from "./careerMetrics";
import { recordAssignmentMilestone } from "./careerMilestones";
import type { Game, Unit } from "./types";
import { ownerOf } from "./portfolio";
import {
  appendReview,
  classifyEvidence,
  operationConstraint,
  type WorkEvidence,
  type WorkObservation,
} from "./personnelReview";

type WeekWork = {
  week: number;
  executed: boolean;
  actual?: number;
  expected?: number;
  comparable?: boolean;
  constraint?: string;
};
const observations = new WeakMap<Unit, WeekWork>();

function entry(u: Unit, week: number) {
  const root = ownerOf(u);
  let row = observations.get(root);
  if (row?.week !== week) {
    row = { week, executed: false };
    observations.set(root, row);
  }
  return row;
}

/** A successful transfer or actual executed task, not a display estimate. */
export function recordReviewExecution(
  u: Unit,
  week: number,
  data: WorkEvidence,
) {
  if (week < 1) return;
  const row = entry(u, week);
  row.executed ||= data.executed;
  if (data.comparable && data.actual != null && data.expected != null) {
    row.actual = (row.actual ?? 0) + data.actual;
    row.expected = (row.expected ?? 0) + data.expected;
    row.comparable = true;
  }
  row.constraint ??= data.constraint;
}

export function prepareYenProductionReview(
  u: Unit, week: number, actual: number, expected?: number,
): YenObservationPatch | undefined {
  if (week < 1) return;
  const root=ownerOf(u), prior=observations.get(root), snapshot=JSON.stringify(prior);
  const row: WeekWork=prior?.week===week ? {...prior} : {week,executed:false};
  row.executed ||= actual>0;
  if (expected != null && actual>=expected) {
    row.actual=addMoney(row.actual ?? 0,actual);
    row.expected=addMoney(row.expected ?? 0,expected);
    row.comparable=true;
  }
  if (expected != null && actual<expected) row.constraint ??= "素材・設備・資金";
  return {
    check() {
      if (observations.get(root)!==prior || JSON.stringify(prior)!==snapshot)
        throw Error("生産人材評価観測の計画が古くなりました");
    },
    apply() { observations.set(root,row); },
  };
}

export function recordReviewTrade(
  u: Unit | undefined,
  week: number,
  done: number,
  reason?: string,
) {
  if (!u || week < 1) return;
  recordReviewExecution(u, week, {
    executed: done > 0,
    constraint: operationConstraint(reason),
  });
}

function unitObservation(u: Unit, week: number): WorkObservation {
  const recorded = observations.get(u);
  if (recorded?.week === week) {
    // A contract or another successful route may supply the full planned
    // quantity despite a blocked optional spot purchase. Count the achieved
    // objective, and otherwise retain the constraint rather than blaming staff.
    const contract = u.status?.match(/契約履行\s+(\d+)\s*\/\s*(\d+)個/);
    if (
      (u.role === 2 || u.role === 6) &&
      !((u.task?.role === 2 || u.task?.role === 6) && u.task.more?.length) &&
      contract &&
      +contract[2] > 0 &&
      +contract[1] >= +contract[2]
    )
      return classifyEvidence({
        executed: true,
        actual: +contract[1],
        expected: +contract[2],
        comparable: true,
      });
    return classifyEvidence(recorded);
  }
  if (u.role === 3 && u.retailSales?.week === week)
    return classifyEvidence({
      executed: Object.values(u.retailSales.items).some((r) => r.qty > 0),
    });
  if (u.task?.role === 5) {
    if (u.task.lastRun === week) return classifyEvidence({ executed: true });
    return classifyEvidence({
      executed: false,
      constraint: operationConstraint(u.status),
    });
  }
  return { outcome: "unobserved" };
}

/** Compact per-employee observations. Record each real assignment once per
 * week. Company/team results are not automatically an individual's achievement. */
export function recordPersonnelReviewWeek(
  g: Game,
  company: number,
  week: number,
) {
  if (week < 1) return;
  const seen = new Set<number>();
  const record = (id: number, outcome: WorkObservation) => {
    if (seen.has(id) || !g.economy.profiles[id]) return;
    seen.add(id);
    const p = g.economy.profiles[id];
    p.reviews = appendReview(p.reviews, company, week, outcome);
    recordAssignmentMilestone(g, company, id, week, outcome);
  };
  for (const u of g.units) {
    if (!u.ids.length) continue;
    const observation = unitObservation(u, week);
    if (u.role === 3) recordRetailMetric(g, u, week);
    for (const id of u.ids) record(id, observation);
  }
  // A manager's observed scope is a department outcome, not the
  // personal creation of all its revenue. Do not attribute a shortfall
  // in an underfunded department to its manager.
  for (const group of g.economy.groups) {
    if (group.manager == null) continue;
    const actual = group.actual;
    const target = group.plan?.revenue;
    if (actual?.week !== week) {
      record(group.manager, { outcome: "unobserved" });
      continue;
    }
    if (target != null && target > 0) {
      record(
        group.manager,
        classifyEvidence({
          executed: actual.sales > 0,
          actual: actual.sales,
          expected: target,
          comparable: actual.sales >= target,
          constraint: actual.sales < target ? "部門の経営条件" : undefined,
        }),
      );
    } else
      record(
        group.manager,
        classifyEvidence({
          executed:
            actual.activity > 0 ||
            actual.sales > 0 ||
            Object.values(actual.production).some((n) => n > 0),
        }),
      );
  }
}
