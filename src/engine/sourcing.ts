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

function procurement(g: Game, id: number, preferred?: Unit) {
  const eligible = (u: Unit) =>
    u.role === 6 &&
    u.ids.length &&
    (u.task?.role === 6
      ? u.task.item === id
      : !u.task && !u.vacancy && u.inbound == null);
  const u =
    preferred?.role === 6 && preferred.ids.length
      ? preferred
      : (g.units.find((u) => eligible(u) && u.task?.role === 6) ??
        g.units.find(eligible));
  const wages = u
    ? u.ids.reduce((n, i) => n + g.people[i].salary, 0)
    : g.economy.wage;
  return { ability: u ? skill(g, u) : 60, wages, newWorkers: u ? 0 : 1 };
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
  const points = tradePoints(staff.ability);
  const partners = Math.min(3, Math.floor(points / loadPoints.spot));
  const candidates = quoted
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
  const labor = staff.wages / volume;
  return {
    ...best,
    ...staff,
    points,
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
