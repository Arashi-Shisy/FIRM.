import type { Game, Unit } from "./types";
import { loadPoints, tradePoints } from "./types";
import { skill } from "./catalog";
import { throughput } from "./design";
import {
  estimate,
  facility,
  holdings,
  keyFor,
  loadFor,
  packageFor,
} from "./facilities";
import { offers } from "./partners";
import { lines, ownerOf } from "./portfolio";

type Quote = Pick<
  ReturnType<typeof offers>[number],
  "company" | "price" | "capacity"
>;

// Management estimates only: never post to the ledger or change assignments.
export function makeCost(g: Game, id: number, volume: number) {
  const p = g.items[id],
    key = facility(p);
  const direct = estimate(g, id, volume).direct;
  const assigned = g.units.filter(
    (u) => u.ids.length && u.task?.role === 1 && u.task.item === id,
  );
  const pay = (u: Unit) => u.ids.reduce((n, i) => n + g.people[i].salary, 0);
  let capacity = assigned.reduce(
    (n, u) => n + throughput(p, skill(g, u), 0),
    0,
  );
  let existingWages = assigned.reduce((n, u) => n + pay(u), 0);
  for (const u of g.units) {
    if (capacity >= volume) break;
    if (
      u.role !== 1 ||
      !u.ids.length ||
      u.task ||
      u.vacancy ||
      u.inbound != null
    )
      continue;
    capacity += throughput(p, skill(g, u), 0);
    existingWages += pay(u);
  }
  const newWorkers = Math.ceil(
    Math.max(0, volume - capacity) / throughput(p, 60, 0),
  );
  const newWages = newWorkers * g.economy.wage;
  const otherLoad = g.units.reduce(
    (n, u) =>
      n +
      (keyFor(g, u.task) === key && !(u.task?.role === 1 && u.task.item === id)
        ? loadFor(g, u)
        : 0),
    0,
  );
  const pool = holdings(g.book).get(key);
  const owned = pool?.capacity ?? 0;
  const available = Math.max(0, owned - otherLoad);
  const used = Math.min(volume, available);
  // Allocate shared existing overhead by planned use; no double charge across products.
  const existingFixed =
    pool && used
      ? ((pool.fee + pool.depreciation) * used) / (used + otherLoad)
      : 0;
  const s = packageFor(key);
  const extra = Math.ceil(Math.max(0, volume - available) / s.capacity);
  const investment = extra * s.cost;
  const newFixed = extra * (s.fee + s.cost / s.life);
  const labor = (existingWages + newWages) / volume;
  const fixed = (existingFixed + newFixed) / volume;
  return {
    direct,
    labor,
    fixed,
    total: direct + labor + fixed,
    additional: direct + (newWages + newFixed) / volume,
    newWorkers,
    investment,
    feasible: owned + extra * s.capacity <= 999,
  };
}

// Conservative weekly estimate: other lines retain their commitments and
// at least their basic spot/contract workload or the observed recent load.
function otherManagement(g: Game, u: Unit, id: number) {
  return lines(u.task).reduce((sum, t) => {
    if (t.item === id || !t.buy) return sum;
    const d =
      t.contractId == null
        ? undefined
        : g.economy.contracts.find((x) => x.id === t.contractId);
    let minimum: number = loadPoints.spot;
    if (d) {
      if (d.status === "active" || d.status === "pending")
        minimum =
          loadPoints.contract + (t.count > d.count ? loadPoints.spot : 0);
      else if (d.status === "talk")
        minimum = d.negotiated ? 0 : loadPoints.talk;
      else return sum; // Waiting on a response, closed or expired.
    }
    return sum + Math.max(minimum, u.usage?.[t.item] ?? 0);
  }, 0);
}

function procurement(g: Game, id: number, preferred?: Unit) {
  const eligible = (u: Unit) => u.role === 6 && u.ids.length > 0;
  const info = (u?: Unit) => {
    // An editor can supply a draft unit with the same member array but new
    // assignments. Keep the draft's portfolio and the real unit's leadership.
    const real =
      u &&
      (g.units.includes(u)
        ? u
        : (g.units.find((x) => x.role === u.role && x.ids === u.ids) ?? u));
    const ability = real ? skill(g, real) : 60;
    const totalPoints = tradePoints(ability);
    const reservedPoints = u
      ? Math.min(totalPoints, otherManagement(g, u, id))
      : 0;
    return {
      ability,
      totalPoints,
      reservedPoints,
      points: totalPoints - reservedPoints,
      teamWages: u
        ? u.ids.reduce((n, i) => n + g.people[i].salary, 0)
        : g.economy.wage,
      unitName: u?.name,
      newWorkers: u ? 0 : 1,
    };
  };
  if (preferred) {
    const u = ownerOf(preferred);
    if (eligible(u)) return info(u);
  }
  const suitable = g.units
    .filter(
      (u) => eligible(u) && lines(u.task).some((t) => t.buy && t.item === id),
    )
    .map(info)
    .filter((x) => x.points >= loadPoints.spot)
    .sort((a, b) => b.points - a.points || b.ability - a.ability);
  if (suitable.length) return suitable[0];
  const idle = g.units.find(
    (u) => eligible(u) && !u.task && !u.vacancy && u.inbound == null,
  );
  return info(idle);
}

function bundle(quotes: Quote[], volume: number, partners: number) {
  let left = volume;
  const lines = [];
  for (const q of quotes) {
    if (!left || lines.length >= partners) break;
    const count = Math.min(left, q.capacity);
    if (count <= 0) continue;
    lines.push({ company: q.company, price: q.price, count });
    left -= count;
  }
  return {
    lines,
    covered: volume - left,
    amount: lines.reduce((n, q) => n + q.price * q.count, 0),
  };
}

export function buyCost(
  g: Game,
  id: number,
  volume: number,
  preferred?: Unit,
  quoted?: Quote,
) {
  if (!Number.isInteger(volume) || volume < 1)
    throw Error("週次数量を確認してください");
  const staff = procurement(g, id, preferred);
  const partners = Math.min(3, Math.floor(staff.points / loadPoints.spot));
  const candidates =
    partners === 0
      ? []
      : quoted
        ? [quoted]
        : offers(g, id, true, staff.ability, volume).filter(
            (q) => q.accepted && q.capacity > 0 && q.staffing.candidates > 0,
          );
  const sorted = [...candidates].sort(
    (a, b) => a.price - b.price || b.capacity - a.capacity,
  );
  const plans = [
    bundle(sorted, volume, partners),
    bundle(
      [...sorted].sort((a, b) => b.capacity - a.capacity || a.price - b.price),
      volume,
      partners,
    ),
    ...sorted
      .filter((q) => q.capacity >= volume)
      .slice(0, 1)
      .map((q) => bundle([q], volume, partners)),
  ];
  const best = plans.sort(
    (a, b) => b.covered - a.covered || a.amount - b.amount,
  )[0];
  const full = best.covered >= volume;
  const direct = full ? best.amount / volume : undefined;
  const usedPoints = best.lines.length * loadPoints.spot;
  // Management labor is shared, not charged in full to every portfolio line.
  // The full-cost comparison allocates existing salary only; additional cost
  // still excludes existing staff costs and includes only newly hired salary.
  const wages = staff.reservedPoints
    ? (staff.teamWages * usedPoints) / (usedPoints + staff.reservedPoints)
    : staff.teamWages;
  const labor = wages / volume;
  return {
    ...best,
    ...staff,
    usedPoints,
    wages,
    full,
    direct,
    labor,
    total: direct == null ? undefined : direct + labor,
    additional:
      direct == null ? undefined : direct + (staff.newWorkers ? labor : 0),
  };
}

export function sourcingCost(
  g: Game,
  id: number,
  volume: number,
  preferred?: Unit,
  quoted?: Quote,
) {
  const p = g.items[id];
  const base = p.own
    ? g.items.findIndex((x) => !x.own && x.name === p.category)
    : id;
  const make = makeCost(g, id, volume);
  const buy =
    base < 0 ? undefined : buyCost(g, base, volume, preferred, quoted);
  const liveContract = g.economy.contracts.some(
    (d) =>
      d.buyer === (g.controlledId ?? g.companies.length) &&
      d.item === base &&
      (d.status === "active" || d.status === "pending"),
  );
  return { make, buy, substitute: !!p.own, liveContract };
}

export function sourcingRecommendation(
  c: ReturnType<typeof sourcingCost>,
  cash: number,
) {
  const { make, buy, substitute, liveContract } = c;
  if (substitute)
    return "外部は同カテゴリの別製品です。性能・ブランド差も比較してください。";
  if (buy && buy.points < loadPoints.spot)
    return "他品目の管理枠を確保すると、この担当では仕入に必要な枠が足りません。担当の見直し・増員を検討し、比較は保留しましょう。";
  if (buy?.total == null || buy.additional == null)
    return "全量の外部見積がなく、比較は保留しましょう。";
  if (liveContract)
    return "既存の仕入契約は維持が前提です。追加分の判断に使いましょう。";
  if (!make.feasible || make.investment > cash)
    return "内製は設備上限または取得資金の制約があります。外部見積と仕入資金を確認しましょう。";
  const full = make.total - buy.total;
  const extra = make.additional - buy.additional;
  if (
    Math.abs(full) < 0.01 ||
    Math.abs(extra) < 0.01 ||
    Math.sign(full) !== Math.sign(extra)
  )
    return "既存人員・設備の費用を削減できるかで結論が変わります。供給安定性も合わせて判断しましょう。";
  return full > 0
    ? "費用面では外部調達が有利です。供給安定性と資金を確認しましょう。"
    : "費用面では内製が有利です。設備取得費と材料供給も確認しましょう。";
}
