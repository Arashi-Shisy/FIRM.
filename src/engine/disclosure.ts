import { publicFinancialQuarter } from "./companyFinancials";
import { publicSegmentQuarter } from "./companySegments";
import { A, earnings, closedStatements } from "./accounting";
import { assertMoney, resolveMoneyUnit, requirePlayableMoneyWorld } from "./money";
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
import { groupAuthority } from "./groupManagement";
import { ownershipGraph } from "./ownership";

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

function yenPublicInputs(g: Game, id: number, week: number, beforeClose: boolean) {
  const e=g.economy, x=e.exchange![id], f=e.firms[id];
  const launch=x.ir && x.ir.week<=week && week-x.ir.week<13 &&
    x.ir.message.endsWith(" 発売") ? x.ir.impact : 0;
  return {moneyUnit:"JPY" as const,seed:e.capitalSeed??0,issuer:f?id:-1,
    // Until native lot capitalization is connected, do not use legacy price.
    analysts:3,founded:f?f.foundedWeek:(g.playerFoundedWeek??1),beforeClose,
    clarity:x.ir && x.ir.week<=week && week-x.ir.week<13 ? x.ir.clarity : undefined,
    sectorGrowth:(week===g.week&&Number.isFinite(e.demand)?(e.demand-100)/200:0)+
      (week===g.week&&Number.isFinite(e.rate)?(20-e.rate)/500:0)+launch*0.015+
      (x.releaseAttention && x.releaseAttention.week<=week?x.releaseAttention.value*0.06:0)};
}
function yenIssuer(g:Game,id:number) {
  const home=g.companies.length,x=g.economy.exchange?.[id];
  const b=id===home?g.book:g.economy.firms[id]?.book;
  if(g.moneyUnit!=="JPY"||g.homeView||!Number.isSafeInteger(id)||id<0||id>home||
    !x?.listed||!b||b.moneyUnit!=="JPY"||b.failed!=null||b.closed||
    (id===home&&g.economy.firms.some(f=>f.book===b))||
    (id!==home&&(g.book===b||g.economy.firms.some((f,i)=>i!==id&&f.book===b))))
    throw Error("円公表予想の上場法人または帳簿が不正です");
  return x;
}
function yenExpectations(g:Game,id:number,week:number,beforeClose:boolean,old:ReturnType<typeof emptyOutlook>) {
  if(!Number.isSafeInteger(week)||week!==g.week)throw Error("円予想時点が不正です");
  if([...old.actuals,...old.guidance,...old.consensus,...old.surprises,...old.reviews].some(r=>r.moneyUnit!=="JPY"))
    throw Error("円と旧万円の公表情報を混在できません");
  const snapshot=estimateConsensus({...yenPublicInputs(g,id,week,beforeClose),week,
    actuals:old.actuals,guidance:old.guidance,trust:old.reviews.findLast(r=>r.week<=week)?.score});
  return snapshot?{...old,consensus:appendConsensus(old.consensus,snapshot)}:old;
}

/** Publish complete native-yen historical facts and independent public forecasts.
 * Share prices remain disconnected until native lot pricing is implemented. */
function publishYenQuarter(g: Game, id: number, row: number[], week: number, beforeClose = false) {
  const home = g.companies.length, x = g.economy.exchange?.[id];
  if (g.moneyUnit !== "JPY" || g.homeView || !Number.isSafeInteger(id) || id < 0 || id > home ||
      !x || !Number.isSafeInteger(week) || week > g.week)
    throw Error("円公表の法人または時点が不正です");
  const b = id === home ? g.book : g.economy.firms[id]?.book;
  if (!b || b.moneyUnit !== "JPY" || (id === home && g.economy.firms.some(f=>f.book===b)) ||
      (id !== home && g.economy.firms.some((f,i)=>i!==id && f.book===b)) ||
      (id !== home && g.book===b))
    throw Error("円公表の実法人帳簿が不正です");
  if (!x.listed) return;
  const first = row[A.Count], last = row[A.Count+1];
  if (row.length !== A.Count+2 || !Number.isSafeInteger(first) || !Number.isSafeInteger(last) ||
      first<1 || last>week || row.some(n=>!Number.isSafeInteger(n)))
    throw Error("円公表実績の対象期間が不正です");
  const actualRow = b.quarters.find(r=>r[A.Count]===first && r[A.Count+1]===last);
  if (!actualRow || !actualRow.every((n,i)=>n===row[i]))
    throw Error("円公表実績が実帳簿と一致しません");
  const statement = closedStatements(b,13).find(r=>r.first===first && r.last===last);
  if (!statement?.complete || statement.observedWeeks!==13) return;
  const old = x.outlook ?? emptyOutlook();
  if (old.actuals.some(r=>r.moneyUnit!=="JPY") ||
      x.publicFinancials?.some(r=>r.moneyUnit!=="JPY") ||
      x.publicSegments?.some(r=>r.moneyUnit!=="JPY") ||
      [...old.guidance,...old.consensus,...old.surprises,...old.reviews].some(r=>r.moneyUnit!=="JPY"))
    throw Error("円公表と旧予想/財務単位の混在は禁止です");
  if (old.actuals.some(r=>r.first===first && r.last===last)) return;
  if (old.actuals.some(r=>r.last>=first))
    throw Error("円公表実績の期間が重複しています");
  const result = {sales:assertMoney(statement.sales),operating:assertMoney(statement.operating),net:assertMoney(statement.net)};
  if(result.sales<0) throw Error("円公表売上が不正です");
  const actual = {moneyUnit:"JPY" as const,complete:true as const,first,last,published:week,result};
  const financial = publicFinancialQuarter(b,actual);
  if(!financial) throw Error("円公表財務が実績と一致しません");
  const segment = publicSegmentQuarter(b,first,last,result.sales,week);
  const financials = [...(x.publicFinancials??[]),financial].sort((a,b)=>a.last-b.last).slice(-8);
  const segments = segment ? [...(x.publicSegments??[]),segment].sort((a,b)=>a.last-b.last).slice(-8) : undefined;
  const outlook = recordPublicQuarter(old,actual,yenPublicInputs(g,id,week,beforeClose));
  // Commit all available output together only after factual validation.
  x.publicFinancials=financials;
  if (segments) x.publicSegments=segments;
  x.outlook=outlook;
}

export function publishQuarter(
  g: Game,
  id: number,
  row: number[],
  week: number,
  beforeClose = false,
) {
  if (resolveMoneyUnit(g.moneyUnit) === "JPY")
    return publishYenQuarter(g,id,row,week,beforeClose);
  if (resolveMoneyUnit((g.economy.firms[id]?.book ?? g.book)?.moneyUnit) === "JPY")
    throw Error("世界と帳簿の金額単位が不一致です");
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
  if (resolveMoneyUnit(g.moneyUnit)==="JPY") {
    const x=yenIssuer(g,id);
    x.outlook=yenExpectations(g,id,week,beforeClose,x.outlook??emptyOutlook());
    return;
  }
  requirePlayableMoneyWorld(g);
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

export function publishGuidance(g: Game, id: number, result: FinancialResult, moneyUnit?: "JPY") {
  if (resolveMoneyUnit(g.moneyUnit)==="JPY") {
    const x=yenIssuer(g,id),home=g.companies.length;
    if(moneyUnit!=="JPY" || id!==(g.controlledId??home) ||
        (id!==home && !groupAuthority(g.economy.exchange!,ownershipGraph(g.economy.exchange!),home,id,
          new Set(g.economy.firms.flatMap((f,i)=>f.book.failed!=null||f.book.closed?[i]:[]))).mayDirect))
      throw Error("円公表予想の単位または経営権限が不正です");
    const inputs=yenPublicInputs(g,id,g.week,true), period=fiscalPeriod(g.week,inputs.founded);
    const old=recordGuidance(x.outlook??emptyOutlook(),{...period,moneyUnit:"JPY",
      published:g.week,result:{sales:result.sales,operating:result.operating,net:result.net}});
    x.outlook=yenExpectations(g,id,g.week,true,old);
    return;
  }
  if(moneyUnit!==undefined) throw Error("万円世界へ円公表予想は適用できません");
  requirePlayableMoneyWorld(g);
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

export type GuidanceCommand = { type: "guidance"; result: FinancialResult; moneyUnit?: "JPY" };
export function guidanceOrder(state: Game, id: number, c: GuidanceCommand) {
  const exchange = state.economy.exchange!.slice(),
    x = exchange[id];
  const book =
    id === state.companies.length ? state.book : state.economy.firms[id]?.book;
  if (!x?.listed || book?.failed != null)
    throw Error("経営中の上場企業だけが公表できます");
  const g = { ...state, economy: { ...state.economy, exchange } };
  exchange[id] = { ...x };
  publishGuidance(g, id, c.result,c.moneyUnit);
  return g;
}

export function npcGuidance(g: Game, id: number, plan: Plan, staff: number[]) {
  requirePlayableMoneyWorld(g);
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
