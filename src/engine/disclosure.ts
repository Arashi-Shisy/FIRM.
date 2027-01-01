import { publicFinancialQuarter } from "./companyFinancials";
import { publicSegmentQuarter } from "./companySegments";
import { A, earnings } from "./accounting";
import { plannedGuidance } from "./forecastDraft";
import type { Plan } from "./planning";
import {
  appendConsensus,
  emptyOutlook,
  estimateConsensus,
  fiscalPeriod,
  guidanceAt,
  recordGuidance,
  recordPublicQuarter,
  type FinancialResult,
} from "./stockOutlook";
import type { Game } from "./types";

function publicInputs(g: Game, id: number, week: number, beforeClose: boolean) {
  const e = g.economy,
    x = e.exchange![id],
    f = e.firms[id];
  const cap = x.price * (x.issued - x.treasury);
  // Product announcements convey a bounded, non-cumulative demand signal.
  // Repeating already reported earnings or a capital purchase adds no profit.
  const launch =
    x.ir &&
    x.ir.week <= week &&
    week - x.ir.week < 13 &&
    x.ir.message.endsWith(" 発売")
      ? x.ir.impact
      : 0;
  return {
    seed: e.capitalSeed ?? 0,
    issuer: f ? id : -1,
    analysts: cap >= 100000 ? 8 : cap >= 20000 ? 5 : 3,
    founded: f ? f.foundedWeek : (g.playerFoundedWeek ?? 1),
    beforeClose,
    clarity:
      x.ir && x.ir.week <= week && week - x.ir.week < 13
        ? x.ir.clarity
        : undefined,
    sectorGrowth:
      (e.demand - 100) / 200 +
      (20 - e.rate) / 500 +
      launch * 0.015 +
      (x.releaseAttention && x.releaseAttention.week <= week
        ? x.releaseAttention.value * 0.06
        : 0),
  };
}

export function publishQuarter(
  g: Game,
  id: number,
  row: number[],
  week: number,
  beforeClose = false,
) {
  const x = g.economy.exchange![id],
    { sales, operating, net } = earnings(row);
  const b = g.economy.firms[id]?.book ?? g.book;
  const segment =
    b && x.listed
      ? publicSegmentQuarter(b, row[A.Count], row[A.Count + 1], sales, week)
      : undefined;
  if (segment)
    x.publicSegments = [
      ...(x.publicSegments ?? []).filter((p) => p.last !== segment.last),
      segment,
    ]
      .sort((a, b) => a.last - b.last)
      .slice(-8);
  const actual = {
    first: row[A.Count],
    last: row[A.Count + 1],
    published: week,
    result: { sales, operating, net },
  };
  const financial =
    b && x.listed ? publicFinancialQuarter(b, actual) : undefined;
  if (financial)
    x.publicFinancials = [
      ...(x.publicFinancials ?? []).filter((p) => p.last !== financial.last),
      financial,
    ]
      .sort((a, b) => a.last - b.last)
      .slice(-8);
  x.outlook = recordPublicQuarter(
    x.outlook,
    actual,
    publicInputs(g, id, week, beforeClose),
  );
}

export function refreshExpectations(
  g: Game,
  id: number,
  week: number,
  beforeClose: boolean,
) {
  const o = g.economy.exchange![id].outlook!;
  const row = estimateConsensus({
    ...publicInputs(g, id, week, beforeClose),
    week,
    actuals: o.actuals,
    guidance: o.guidance,
    trust: o.reviews.findLast((r) => r.week <= week)?.score,
  });
  if (row) o.consensus = appendConsensus(o.consensus, row);
}

export function publishGuidance(g: Game, id: number, result: FinancialResult) {
  const x = g.economy.exchange![id],
    period = fiscalPeriod(g.week, publicInputs(g, id, g.week, true).founded);
  x.outlook = recordGuidance(x.outlook ?? emptyOutlook(), {
    ...period,
    published: g.week,
    result: {
      sales: result.sales,
      operating: result.operating,
      net: result.net,
    },
  });
  refreshExpectations(g, id, g.week, true);
}

export type GuidanceCommand = { type: "guidance"; result: FinancialResult };
export function guidanceOrder(state: Game, id: number, c: GuidanceCommand) {
  const exchange = state.economy.exchange!.slice(),
    x = exchange[id];
  const book =
    id === state.companies.length ? state.book : state.economy.firms[id]?.book;
  if (!x?.listed || book?.failed != null)
    throw Error("経営中の上場企業だけが公表できます");
  const g = { ...state, economy: { ...state.economy, exchange } };
  exchange[id] = { ...x };
  publishGuidance(g, id, c.result);
  return g;
}

export function npcGuidance(g: Game, id: number, plan: Plan, staff: number[]) {
  const f = g.economy.firms[id],
    x = g.economy.exchange![id];
  const period = fiscalPeriod(g.week, f.foundedWeek);
  const prior = guidanceAt(x.outlook?.guidance ?? [], period, g.week);
  if (prior && ((g.week - 1) % 4 || g.week - prior.published < 4)) return;
  const r = plannedGuidance(
    { ...g, controlledId: id },
    period.first,
    plan,
    staff,
    f.ceo.strategy,
  ).expected;
  if (prior) {
    const p = prior.result;
    const scale = Math.max(1, p.sales * 0.05);
    if (
      Math.abs(r.sales - p.sales) < Math.max(1, p.sales * 0.15) &&
      Math.abs(r.net - p.net) < Math.max(scale, Math.abs(p.net) * 0.25) &&
      Math.abs(r.operating - p.operating) <
        Math.max(scale, Math.abs(p.operating) * 0.25)
    )
      return;
  }
  publishGuidance(g, id, r);
}
