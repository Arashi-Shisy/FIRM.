import { requirePlayableMoneyWorld, resolveMoneyUnit, transactionAmount } from "./money";
import { planYenProductionQuantity, produceJPY, yenOperatingCost } from "./yenProduction";
import { assertYenCompany } from "./yenTradeExecution";
import {productionExperience} from "./yenFieldCapacity";
import { remainingYenCohort } from "./yenCohortUse";
import type { Company } from "./business";
import type { Unit } from "./types";
import { recordSegmentActivity, manufacturerOf, type Manufacturer } from "./companySegments";
import { recordCareerFact } from "./careerMilestones";
import { productionCoefficient } from "./productionCoefficients";
import {
  ensureOwnBatches,
  stockSlices,
  sliceRange,
  sliceQuality,
} from "./inventoryLots";
import {
  operatingCost,
  recordUse,
  facility,
  facilityRemaining, laborOutput,
} from "./facilities";
import { progress } from "./recruitment";
import { note, start, available } from "./lifecycle";
import { publicize } from "./publicity";
import { forecast, throughput, stage, learn } from "./design";
import {
  recordProjectResearch,
  finishProfitProject,
  recordProfitMaterial,
} from "./productProfitCapture";
import { A, playerPost, withdraw } from "./accounting";
import type { Game, Task } from "./types";
import { capacity, materials, inputIds, inputQty } from "./catalog";
import { negotiate, receive } from "./exchange";
export function quote(
  g: Game,
  t: { item: number; company: number; buy: boolean },
  ability = 60,
) {
  return negotiate(g, t, ability).price;
}
function pay(g: Game, n: number, account = A.Inventory) {
  if (g.cash < n) return false;
  playerPost(g, account, A.Cash, n);
  return true;
}
function develop(
  g: Game,
  t: Extract<Task, { role: 0 }>,
  s: number,
  ids: number[],
) {
  const p = g.items[t.item];

  if (t.done) return "完了・解除待ち";
  const spec = forecast(g, t, s, ids.length);
  if (p.own && spec.q === p.q && spec.efficiency <= (p.efficiency ?? 1))
    return "改良限界・後継開発を検討";
  if (!pay(g, spec.fee, A.Research)) return "開発費不足";
  recordProjectResearch(g, t, spec.fee);
  if (t.started == null && !t.progress) {
    t.started = g.week;
    if (p.own) note((p.life ??= start(g.week)), g.week, "改良開始", ids);
  }
  t.contributors = [...new Set([...(t.contributors ?? []), ...ids])];
  t.project = spec.next;
  t.abilityWork = spec.abilityWork;
  t.progress = Math.min(100, (t.progress ?? 0) + spec.step);
  if (t.progress < 100)
    return (
      stage(t.progress) +
      " " +
      t.progress +
      "% ・ 残り約" +
      (spec.weeks - 1) +
      "週"
    );
  learn(g, p);
  const detail =
    spec.kind +
    " ・ " +
    spec.next.weeks +
    "週 ・ " +
    spec.next.cost +
    "万円 ・ 性能 " +
    spec.q +
    " ・ 生産効率 " +
    Math.round(100 * spec.efficiency) +
    "%";
  if (p.own || !t.prepareLaunch)
    for (const id of t.contributors)
      g.economy.profiles[id].career.push(
        "第" +
          g.week +
          "週 " +
          g.name +
          "「" +
          (t.name ?? p.name) +
          "」" +
          detail +
          " ・ 参加" +
          t.contributors.length +
          "名",
      );
  if (p.own) {
    ensureOwnBatches(p);
    p.q = spec.q;
    p.efficiency = spec.efficiency;
    p.version = (p.version ?? 1) + 1;
    const l = (p.life ??= start(g.week));
    note(l, g.week, "改良 v" + p.version + "　" + detail, t.contributors);
  } else {
    const life = start(g.week);
    if (t.started != null) note(life, t.started, "開発開始");
    note(life, g.week, "開発完了", t.contributors);
    note(life, g.week, detail, t.contributors);
    if (t.prepareLaunch) {
      life.launch = { completed: g.week };
      note(life, g.week, "発売準備開始");
    } else {
      note(life, g.week, "発売", t.contributors);
      recordCareerFact(
        g,
        t.contributors,
        g.name,
        `「${t.name ?? p.name}」発売（開発参加者）`,
      );
    }
    life.effort = t.effort ?? 1;
    life.focus = t.focus ?? 0;
    if (t.predecessor != null) {
      life.predecessor = t.predecessor;
      const parent = g.items[t.predecessor];
      if (!t.prepareLaunch)
        note(
          (parent.life ??= start(g.week)),
          g.week,
          "後継製品「" + t.name + "」発売",
        );
    }
    g.items.push({
      life,
      efficiency: spec.efficiency,
      price: spec.price,
      inputs: p.inputs,
      group: p.group,
      ...(!t.prepareLaunch ? { launched: g.week } : {}),
      name: t.name!,
      category: p.name,
      own: true,
      q: spec.q,
      qty: 0,
      version: 1,
      ad: 0,
    });
  }
  finishProfitProject(g, t, p.own ? t.item : g.items.length - 1);
  t.done = true;
  return t.prepareLaunch && !p.own ? "開発完了・発売準備中" : "開発完了";
}
// Team throughput already includes a square-root headcount advantage.
// Quality depends on the effective skill of individual workers instead.
export function productionQualityAbility(ability: number, members = 1) {
  return Math.max(0, Math.min(100, ability / Math.sqrt(Math.max(1, members))));
}
function produce(
  g: Game,
  t: Extract<Task, { role: 1 }>,
  s: number,
  members: number,
  planned?: number,
  facilityLots?: number[],
  onProduced?: (quantity: number, quality: number) => void,
  manufacturer?: Manufacturer,
) {
  const p = g.items[t.item];
  const key = facility(p);
  const remaining = facilityRemaining(g.book, key, facilityLots);
  const cap = Math.min(
    Math.floor(remaining * productionCoefficient(p) + 1e-9),
    planned ??
      Math.min(
        throughput(p, s, 0),
        t.target ?? Infinity,
        Math.max(0, (t.stock ?? Infinity) - (p.qty ?? 0)),
      ),
  );
  if (!cap)
    return t.target === 0
      ? "計画休止"
      : !remaining
        ? "生産設備不足"
        : "在庫充足";

  const n = Math.min(cap, capacity(g, p));
  if (!n)
    return (
      "不足：" +
      materials(p)
        .filter(({ id, count }) => inputQty(g, id) < count)
        .map((x) => x.name)
        .join("・")
    );
  const fee = operatingCost(p);
  if (!pay(g, n * fee)) return "操業資金不足";
  g.book!.running = (g.book!.running ?? 0) + n * fee;
  recordUse(g.book!, facility(p), n / productionCoefficient(p), facilityLots);
  let cost = fee,
    quality = 0,
    parts = 0;
  for (const { id, count } of materials(p)) {
    let needed = n * count;
    for (const source of inputIds(g, id)) {
      const input = g.items[source];
      const used = Math.min(needed, input.qty ?? 0);
      if (!used) continue;
      const inputQuality = sliceQuality(
        sliceRange(stockSlices(input), used),
        input.quality ?? input.q,
      );
      const margin = input.deferred ?? 0;
      const actual = withdraw(input, used);
      cost += actual / n;
      recordProfitMaterial(g, t.item, source, used, actual);
      recordSegmentActivity(g, source, "consumed", used);
      if (margin)
        p.deferred = (p.deferred ?? 0) + margin - (input.deferred ?? 0);
      quality += inputQuality * used;
      parts += used;

      needed -= used;
    }
  }
  const workmanship = productionQualityAbility(s, members);
  const batchQuality = Math.round(
    parts
      ? (quality / parts) * 0.45 + p.q * 0.35 + workmanship * 0.2
      : workmanship,
  );
  receive(p, n, cost, batchQuality, manufacturer);
  recordSegmentActivity(g, t.item, "produced", n);
  onProduced?.(n, batchQuality);
  const summary = (p.weekly ??= { sold: 0, revenue: 0 });
  summary.made = (summary.made ?? 0) + n;
  p.batch = Math.round(
    ((p.batch || 0) * (p.qty! - n) + workmanship * n) / p.qty!,
  );
  return n + " 個 生産";
}
function recruit(g: Game, t: Extract<Task, { role: 4 }>, s: number) {
  let a = g.people
    .filter(
      (x, i) =>
        !x.hired &&
        !x.known &&
        !g.economy.profiles[i].retired &&
        !g.economy.profiles[i].founder &&
        g.economy.profiles[i].executive == null,
    )
    .slice(0, 1 + Math.floor(s / 30));
  a.forEach((x) => (x.known = true));
  return a.length + " 名を調査";
}
export interface YenProductionContext { company: Company; unit: Unit }

function executeYenProduction(
  g: Game, t: Extract<Task,{role:1}>, s: number, ids: number[],
  planned: number | undefined, facilityLots: number[] | undefined,
  manufacturer: Manufacturer | undefined, context: YenProductionContext,
) {
  const {company,unit}=context;
  assertYenCompany(company);
  if(company.state!==g || !g.units.includes(unit) || unit.task!==t || unit.role!==1 ||
     ids.length!==unit.ids.length || ids.some((id,i)=>id!==unit.ids[i]) ||
     new Set(ids).size!==ids.length ||
     ids.some((id)=>!Number.isSafeInteger(id) || id<0 || !g.economy.profiles[id] || !company.employees.includes(id)) ||
     (manufacturer!==undefined && manufacturer!==manufacturerOf(company.id,g.companies.length)))
    throw Error("円会計の実生産法人またはユニット所属が不一致です");
  const p=g.items[t.item];
  if(!p)throw Error("生産対象が不正です");
  if(!available(p,t))return "終了済み";
  if(!ids.length)return "人員不足";
  if(!Number.isFinite(s)||s<0 ||
      [planned,t.target,t.stock].some((n)=>n!==undefined&&(!Number.isSafeInteger(n)||n<0)))
    throw Error("生産能力または計画数量が不正です");
  if(facilityLots && (new Set(facilityLots).size!==facilityLots.length ||
      facilityLots.some((i)=>!Number.isSafeInteger(i)||i<0||i>=g.book!.equipment.length)))
    throw Error("生産設備参照が不正です");
  const key=facility(p);
  for(const i of facilityLots??g.book!.equipment.map((_,i)=>i)){
    const spec=g.book!.equipment[i]?.[2];
    if(spec?.key===key && (!Number.isFinite(spec.capacity)||!Number.isFinite(spec.used)||
      spec.capacity<0||spec.used<0||spec.used>spec.capacity))
      throw Error("生産設備残容量が不正です");
  }
  const remaining=unit.facilityAllocationId!=null
    ? remainingYenCohort(g,unit,key)
    : facilityRemaining(g.book,key,facilityLots);
  const labor=unit.fieldStaff?.count?laborOutput(g,unit,p):undefined;
  const cap=Math.min(
    Math.floor(remaining*productionCoefficient(p)+1e-9),
    labor??Infinity,
    planned??Math.min(labor??throughput(p,s,0),t.target??Infinity,Math.max(0,(t.stock??Infinity)-(p.qty??0))),
  );
  if(!Number.isSafeInteger(cap)||cap<0)throw Error("生産能力数量が不正です");
  if(!cap)return t.target===0?"計画休止":!remaining?"生産設備不足":"在庫充足";
  const plan=planYenProductionQuantity(g,t.item,cap);
  if(!plan.quantity)return "不足："+plan.missing.join("・");
  const fee=yenOperatingCost(p);
  if(g.cash<transactionAmount(fee,plan.quantity))return "操業資金不足";
  const staff=labor?productionExperience(g,unit,plan.quantity,labor):undefined;
  const result=produceJPY({
    company,sku:t.item,quantity:plan.quantity,operatingFeePerUnit:fee,
    workmanship:productionQualityAbility(s,ids.length),unit,facilityIndices:facilityLots,
    personnel:{planned},
  });
  if(staff)unit.fieldStaff=staff;
  return result.quantity+" 個 生産";
}
export function execute(
  g: Game,
  t: Task,
  s: number,
  ids: number[] = [],
  planned?: number,
  facilityLots?: number[],
  onProduced?: (quantity: number, quality: number) => void,
  manufacturer?: Manufacturer,
  yenContext?: YenProductionContext,
) {
  if (resolveMoneyUnit(g.moneyUnit)==="JPY") {
    if (t.role!==1 || !yenContext || onProduced) throw Error("円会計のゲーム実行はまだ未接続です");
    return executeYenProduction(g,t,s,ids,planned,facilityLots,manufacturer,yenContext);
  }
  requirePlayableMoneyWorld(g);
  if (t.item != null && !available(g.items[t.item], t)) return "終了済み";
  switch (t.role) {
    case 0:
      return develop(g, t, s, ids);
    case 1:
      return produce(
        g,
        t,
        s,
        ids.length,
        planned,
        facilityLots,
        onProduced,
        manufacturer,
      );
    case 6:
    case 2:
      throw Error("企業間取引には取引先が必要です");
    case 3:
      return "市場集計中";
    case 4:
      return t.campaign ? progress(g, t.campaign, s) : recruit(g, t, s);
    case 5:
      return publicize(g, t, s);
  }
}
