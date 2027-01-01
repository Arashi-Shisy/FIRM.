import { retailCapacity } from "./retailCoefficients";
import { materials } from "./catalog";
import { forecast, throughput } from "./design";
import {
  facility,
  holdings,
  spareLots,
  operatingCost,
  packageFor,
  retail,
} from "./facilities";
import { indexFor } from "./indexes";
import { negotiate } from "./exchange";
import { canTrade, tradeStaffing } from "./partners";
import type { Game } from "./types";

type Mode = "素材生産" | "製品製造" | "卸売" | "小売";
type Source = { item: number; company: number; count: number; price: number };
export interface EntryPlan {
  item: number;
  mode: Mode;
  volume: number;
  roles: number[];
  equipment: string[];
  sources: Source[];
  buyer?: number;
  weeks: number;
  profit: number;
  budget: {
    plant: number;
    hiring: number;
    development: number;
    purchases: number;
    wages: number;
    reserve: number;
    total: number;
  };
}

export function candidates(
  g: Game,
  cash: number,
  company?: number,
  small = false,
) {
  const e = g.economy,
    idx = indexFor(g),
    owned = holdings(company == null ? undefined : g.book);
  const options: EntryPlan[] = [];
  if (cash < 2 * (e.wage + 1) * 10) return options;
  const quotes = new Map<number, ReturnType<typeof source>>();
  function source(item: number) {
    let best;
    for (const j of idx.sellers[item]) {
      if (
        j === company ||
        g.companies[j].channel === "卸売" ||
        !canTrade(g, item, j, true) ||
        !tradeStaffing(g, item, j, true).candidates
      )
        continue;
      const q = negotiate(g, { item, company: j, buy: true, count: 8 });
      if (
        q.accepted &&
        q.capacity &&
        (!best || q.capacity / q.price > best.capacity / best.price)
      )
        best = { company: j, capacity: q.capacity, price: q.price };
    }
    return best;
  }
  for (const [item, m] of e.markets.entries()) {
    const p = g.items[item];
    if (!m || !p || p.own) continue;
    const gap =
      (m.quantities?.slice(-13) ?? []).reduce((n, [, d, s]) => n + d - s, 0) /
      13;
    const demand = Math.max(
      gap,
      m.demand - (m.deferred ?? 0),
      p.mat ? idx.opportunity[item] : 0,
    );
    if (demand <= 0) continue;
    const buyer = idx.buyers[item].find(
      (j) =>
        j !== company &&
        canTrade(g, item, j, false) &&
        (p.mat || g.companies[j].channel === "小売") &&
        idx.staff[j].count > 0 &&
        tradeStaffing(g, item, j, false).candidates > 0,
    );
    const modes: Mode[] = p.mat ? ["素材生産"] : ["製品製造", "卸売", "小売"];
    for (const mode of modes) {
      const make = mode === "素材生産" || mode === "製品製造";
      const direct = mode === "小売" || mode === "製品製造";
      if (!direct && buyer == null) continue;
      const equipment = make ? [facility(p)] : [];
      if (direct) equipment.push(retail);
      const parts = make ? materials(p) : [{ id: item, count: 1 }];
      const roles = [
        ...parts.map(() => 6),
        ...(make ? [1] : []),
        direct ? 3 : 2,
      ];
      const spec =
        mode === "製品製造"
          ? forecast(g, { role: 0, item, label: "開発", effort: 0 }, 60, 1)
          : undefined;
      const weeks = (spec?.weeks ?? 0) + roles.length + 1;
      const development = (spec?.fee ?? 0) * (spec?.weeks ?? 0);
      const plant = equipment.reduce(
        (n, k) =>
          n + (owned.has(k) && spareLots(g, k) ? 0 : packageFor(k).cost),
        0,
      );
      const fixed = equipment.reduce((n, k) => {
        const s = packageFor(k);
        return n + s.fee + s.cost / s.life;
      }, 0);
      const wage = e.wage + 1;
      const wages = roles.length * wage * weeks,
        hiring = roles.length * wage;
      const reserve = Math.ceil(6 * (roles.length * wage + fixed));
      let volume = Math.min(
        small ? 4 : 8,
        direct ? retailCapacity(8, p) : Infinity,
        make ? throughput(p, 51, 0) : 8,
        Math.ceil(
          demand /
            (1 +
              idx.sellers[item].length +
              idx.pipeline[item] +
              (direct ? m.products.length : 0)),
        ),
      );
      const sources: Source[] = [];
      for (const { id, count } of parts) {
        if (!quotes.has(id)) quotes.set(id, source(id));
        const q = quotes.get(id);
        if (!q) {
          volume = 0;
          break;
        }
        volume = Math.min(volume, Math.floor(q.capacity / count));
        sources.push({ item: id, company: q.company, price: q.price, count });
      }
      const cost = sources.reduce(
        (n, s) => n + s.price * s.count,
        make ? operatingCost(p) : 0,
      );
      const price = direct
        ? Math.round(p.price * 1.15)
        : Math.min(
            m.average,
            negotiate(g, { item, company: buyer!, buy: false, count: volume })
              .price,
          );
      while (volume > 0) {
        const purchases = 2 * volume * cost;
        const total =
          plant + hiring + development + purchases + wages + reserve;
        const profit =
          (price - cost) * volume -
          fixed -
          roles.length * wage -
          development / 52;
        if (profit <= 0) break;
        if (total <= cash) {
          options.push({
            item,
            mode,
            roles,
            equipment,
            sources,
            volume,
            weeks,
            profit,
            ...(!direct ? { buyer } : {}),
            budget: {
              plant,
              hiring,
              development,
              purchases,
              wages,
              reserve,
              total,
            },
          });
          break;
        }
        volume--;
      }
    }
  }
  return options;
}

export function choosePlan(
  g: Game,
  options: EntryPlan[],
  founder?: number,
  previous?: EntryPlan,
) {
  const person = founder == null ? undefined : g.economy.profiles[founder];
  let best,
    score = 0;
  for (const plan of options) {
    const jobs = plan.mode === "製品製造" ? [0, ...plan.roles] : plan.roles;
    const fit =
      founder == null
        ? 0
        : Math.max(...jobs.map((r) => g.people[founder].skills[r]));
    const experience =
      person && jobs.includes(person.job) ? Math.min(52, person.experience) : 0;
    const change =
      previous?.item === plan.item && previous.mode === plan.mode ? 0.25 : 1;
    const match = person && jobs.includes(person.preference) ? 30 : 0;
    const rating =
      (change *
        (plan.profit * 26 - plan.budget.development) *
        (50 + fit + experience + match)) /
      (26 + plan.weeks + plan.budget.total / 100);
    if (rating > score) {
      score = rating;
      best = plan;
    }
  }
  return best;
}
