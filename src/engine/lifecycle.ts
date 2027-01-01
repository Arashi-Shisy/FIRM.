import type { Manufacturer } from "./companySegments";
import { recordCareerFact } from "./careerMilestones";
import type { Game, Item, Task } from "./types";
import type { Product } from "./exchange";
import type { Company } from "./business";
import { announcementSnapshot, type LaunchPlan } from "./launchPlanning";
import { sameRevision, type Revision } from "./inventoryLots";
export type Ref = { company: number; sku: number };
export type Row = [
  week: number,
  made: number,
  sold: number,
  revenue: number,
  gross: number,
  inventory: number,
  share: number | null,
  rank: number | null,
];
type Milestone = {
  week: number;
  text: string;
  people?: number[];
  private?: boolean;
};
export interface Life {
  publishedFinal?: boolean;
  published?: { total: number[]; best: (number | null)[]; bestWeek: number[] };
  consumers?: number;
  volume?: number;
  since: number;
  events: Milestone[];
  rows: Row[];
  quarters?: Row[];
  total: number[];
  best: (number | null)[];
  bestWeek: number[];
  predecessor?: number;
  focus?: number;
  effort?: number;
  price?: number;
  // Only staged new products carry this field; old products with unknown release dates remain saleable.
  launch?: LaunchPlan;
  productionEnd?: number;
  salesEnd?: number;
}
export const start = (since: number): Life => ({
  since,
  events: [],
  rows: [],
  total: [0, 0, 0, 0, 0],
  best: Array(8).fill(null),
  bestWeek: Array(8).fill(0),
});
export function note(l: Life, week: number, text: string, people?: number[]) {
  l.events.push({
    week,
    text,
    ...(people?.length ? { people: [...people] } : {}),
  });
}
export function itemAt(g: Game, r: Ref) {
  return r.company === g.companies.length
    ? (g.homeView?.items ?? g.items)[r.sku]
    : g.economy.firms[r.company]?.business?.inventory[r.sku];
}
export function catalogueOf(g: Game, company: number): Ref[] {
  const source =
    company === g.companies.length
      ? (g.homeView?.items ?? g.items)
      : g.economy.firms[company].business!.inventory;
  return Object.entries(source).flatMap(([id, p]) =>
    p.own ? [{ company, sku: +id }] : [],
  );
}
export function migrateLife(g: Game, seed = false) {
  for (let company = 0; company <= g.companies.length; company++)
    for (const r of catalogueOf(g, company)) {
      const p = itemAt(g, r)!;
      p.life ??= start(seed ? g.week - 13 : g.week);
      if (!p.life.quarters && p.life.rows.some((r) => r[0] % 13 === 0)) {
        const rows = p.life.rows;
        p.life.quarters = rows.flatMap((r, i) =>
          r[0] % 13 === 0
            ? [productPeriod(rows.slice(Math.max(0, i - 12), i + 1))]
            : [],
        );
      }
      if (p.launched != null && !p.life.events.length)
        note(p.life, p.launched, "発売");
    }
}
export const preparing = (p?: Item) =>
  p?.life?.launch != null && p.launched == null;
export const saleable = (p?: Item) =>
  !!p && p.life?.salesEnd == null && !preparing(p);
export const publicProduct = (p?: Item) =>
  !!p && (!preparing(p) || p.life?.launch?.announced != null);
export const productState = (p: Item) =>
  p.life?.salesEnd != null
    ? "販売終了"
    : p.life?.productionEnd != null
      ? "生産終了"
      : preparing(p)
        ? p.life?.launch?.announced != null
          ? "発表済み"
          : "発売準備中"
        : "販売可能";
export function visibleCatalogue(g: Game, company: number) {
  return catalogueOf(g, company).filter(
    (r) =>
      company === (g.controlledId ?? g.companies.length) ||
      publicProduct(itemAt(g, r)),
  );
}
export function available(p: Item, t: Task) {
  if (!p?.life) return true;
  if (p.life.salesEnd != null) return false;
  if (
    preparing(p) &&
    (t.role === 0 ||
      (t.role === 5 && t.mode === 0 && p.life.launch!.announced == null))
  )
    return false;
  return p.life.productionEnd == null || (t.role !== 1 && t.role !== 0);
}
export type Strategy = {
  type: "product";
  item: number;
  action: "price" | "stop" | "end" | "announce" | "launch" | "schedule";
  price?: number;
  week?: number;
};
export function strategy(
  g: Game,
  c: Strategy,
  company = g.controlledId ?? g.companies.length,
) {
  const old = g.items[c.item];
  if (!old?.own || old.life?.salesEnd != null)
    throw Error("販売中の自社製品を選択してください");
  const p = (g.items[c.item] = {
    ...old,
    life: structuredClone(old.life ?? start(g.week)),
  });
  const l = p.life!;
  if (c.action === "schedule") {
    if (!preparing(p)) throw Error("発売準備中の製品を選択してください");
    const plan = l.launch!;
    const date = c.week;
    if (
      date != null &&
      (!Number.isSafeInteger(date) || date <= g.week || date > g.week + 52)
    )
      throw Error("発売予定は次週から52週先まで指定できます");
    if (date === plan.scheduled) throw Error("現在と同じ設定です");
    const prior = plan.scheduled;
    if (
      plan.announced != null &&
      prior != null &&
      (date == null || date > prior)
    ) {
      plan.delays = (plan.delays ?? 0) + 1;
      plan.delayedAt = g.week;
    }
    if (date == null) delete plan.scheduled;
    else plan.scheduled = date;
    plan.revision = (plan.revision ?? 0) + 1;
    note(
      l,
      g.week,
      date == null ? "発売予定を取り消し" : "発売予定 第" + date + "週",
    );
    if (plan.announced == null) l.events.at(-1)!.private = true;
    return;
  }
  if (c.action === "announce" || c.action === "launch") {
    if (!preparing(p)) throw Error("発売準備中の製品を選択してください");
    if (c.action === "announce" && l.launch!.announced != null)
      throw Error("発表済みです");
    if (l.launch!.announced == null) {
      const milestone = l.events.findIndex(
        (event) => event.text === "開発完了",
      );
      const people = l.events[milestone]?.people ?? [];
      const detail = l.events[milestone + 1]?.text;
      if (people.length && detail) {
        g.economy.profiles = g.economy.profiles.slice();
        for (const id of people) {
          const profile = g.economy.profiles[id];
          if (!profile) continue;
          g.economy.profiles[id] = {
            ...profile,
            career: [
              ...profile.career,
              "第" +
                l.launch!.completed +
                "週 " +
                g.name +
                "「" +
                p.name +
                "」" +
                detail +
                " ・ 参加" +
                people.length +
                "名",
            ],
          };
        }
      }
    }
    if (c.action === "announce") {
      Object.assign(l.launch!, announcementSnapshot(g, p, company), {
        announced: g.week,
      });
      note(l, g.week, "製品発表");
    } else {
      p.launched = g.week;
      delete l.launch!.scheduled;
      const contributors =
        l.events.find((event) => event.text === "開発完了")?.people ?? [];
      note(l, g.week, "発売", contributors);
      recordCareerFact(
        g,
        contributors,
        g.name,
        `「${p.name}」発売（開発参加者）`,
        g.week,
        true,
      );
      if (l.predecessor != null) {
        const prior = g.items[l.predecessor];
        if (prior?.own) {
          g.items[l.predecessor] = {
            ...prior,
            life: structuredClone(prior.life ?? start(g.week)),
          };
          note(
            g.items[l.predecessor].life!,
            g.week,
            "後継製品「" + p.name + "」発売",
          );
        }
      }
    }
    return;
  }
  if (preparing(p) && c.action !== "price")
    throw Error("発売前は生産終了・終売できません");
  if (c.action === "price") {
    if (
      c.price != null &&
      (!Number.isSafeInteger(c.price) || c.price < 1 || c.price > 1000000)
    )
      throw Error("価格は1〜100万の整数です");
    if (l.price === c.price) throw Error("現在と同じ設定です");
    if (c.price == null) delete l.price;
    else l.price = c.price;
    note(
      l,
      g.week,
      c.price == null
        ? "店舗別の価格設定に戻す"
        : "直販価格 " + c.price + " 万円",
    );
    return;
  }
  if (l.productionEnd == null) {
    l.productionEnd = g.week;
    note(l, g.week, "生産終了");
  } else if (c.action === "stop") throw Error("生産終了済みです");
  if (c.action === "end") {
    l.salesEnd = g.week;
    note(l, g.week, "販売終了");
  }
  for (const u of g.units) {
    for (const key of ["task", "vacancy"] as const) {
      const t = u[key];
      if (!t) continue;
      if (t.role === 3 && l.salesEnd != null && t.list.includes(c.item)) {
        const list = t.list.filter((i) => i !== c.item);
        if (list.length) {
          u[key] = {
            ...t,
            list,
            label: t.name + " / " + list.map((i) => g.items[i].name).join("・"),
          };
          continue;
        }
      } else if (
        t.item !== c.item ||
        available(p, t) ||
        (t.role === 0 && t.done)
      )
        continue;
      if (key === "vacancy") delete u.vacancy;
      else {
        u.task = null;
        u.status = c.action === "end" ? "販売終了" : "生産終了";
      }
    }
  }
}
export type Origin = Ref & {
  qty: number;
  revision?: Revision;
  manufacturer?: Manufacturer;
};
export function removeLots(p: Item, n: number, source?: Ref) {
  const taken: Origin[] = [];
  if (!p.origins) return taken;
  for (const lot of p.origins) {
    if (source && (lot.company !== source.company || lot.sku !== source.sku))
      continue;
    const qty = Math.min(lot.qty, n);
    if (qty) taken.push({ ...lot, qty });
    lot.qty -= qty;
    n -= qty;
    if (!n) break;
  }
  p.origins = p.origins.filter((a) => a.qty > 0);
  return taken;
}
export function addLots(p: Item, lots: Origin[]) {
  const origins = (p.origins ??= []);
  for (const lot of lots) {
    const existing = origins.at(-1);
    if (
      existing &&
      existing.company === lot.company &&
      existing.sku === lot.sku &&
      sameRevision(existing.revision, lot.revision)
    ) {
      existing.qty += lot.qty;
      if (existing.manufacturer !== lot.manufacturer)
        delete existing.manufacturer;
    } else
      origins.push({
        ...lot,
        ...(lot.revision ? { revision: { ...lot.revision } } : {}),
      });
  }
}
export function byProduct(list: Product[]) {
  const items = new Map<string, Product>();
  for (const x of list) {
    const key = x.ref
      ? x.ref.company + "/" + x.ref.sku
      : JSON.stringify([x.maker, x.name]);
    const line = items.get(key);
    if (!line) {
      items.set(key, { ...x, bySegment: x.bySegment.slice() });
      continue;
    }
    const sold = line.sold + x.sold;
    if (sold)
      line.price =
        Math.round((100 * (line.price * line.sold + x.price * x.sold)) / sold) /
        100;
    // SKU share remains aggregated. Offered performance and quality represent
    // the actual mix of versions, not whichever listing was encountered first.
    const supply = line.supply + x.supply;
    if (supply) {
      for (const k of ["performance", "reliability"] as const)
        line[k] = (line[k] * line.supply + x[k] * x.supply) / supply;
    }
    if (!line.supply && x.supply) {
      line.version = x.version;
      line.versionMixed = x.versionMixed;
    } else if (x.supply && (line.version !== x.version || x.versionMixed)) {
      delete line.version;
      line.versionMixed = true;
    }
    line.sold = sold;
    line.supply = supply;
    x.bySegment.forEach((n, i) => (line.bySegment[i] += n));
  }
  return [...items.values()].map((p) => {
    if (p.versionMixed) delete p.efficiency;
    p.performance = Math.round(p.performance);
    p.reliability = Math.round(p.reliability);
    return p;
  });
}
export function recordWeek(g: Game, companies: Company[], week: number) {
  const results = new Map<string, [number | null, number | null, number]>();
  const active = new Map<string, number>();
  for (const market of g.economy.markets) {
    if (!market?.products.length) continue;
    const units = new Map<string, number>();
    let total = 0;
    for (const x of market.products) {
      const key = x.ref
        ? x.ref.company + "/" + x.ref.sku
        : x.maker + "/" + x.name;
      units.set(key, (units.get(key) ?? 0) + x.sold);
      total += x.sold;
    }
    if (!total) continue;
    active.set(g.items[market.id].name, total);
    const ranks = new Map<number, number>();
    [...units.values()]
      .sort((a, b) => b - a)
      .forEach((v, i) => {
        if (!ranks.has(v)) ranks.set(v, i + 1);
      });
    for (const [k, n] of units)
      results.set(k, [(n * 100) / total, n ? ranks.get(n)! : null, n]);
  }
  for (const c of companies) {
    if (c.state.book?.failed != null) continue;
    for (const [sku, p] of c.state.items.entries()) {
      if (!p.own) continue;
      const l = (p.life ??= start(week));
      if (l.salesEnd != null) {
        if (week % 13 === 0 && !l.publishedFinal) {
          publish(l);
          l.publishedFinal = true;
        }
        continue;
      }
      const w = p.weekly;
      const [share, rank, sold] = preparing(p)
        ? ([null, null, 0] as const)
        : (results.get(c.id + "/" + sku) ?? [
            active.has(p.category!) ? 0 : null,
            null,
            0,
          ]);
      l.consumers = (l.consumers ?? 0) + sold;
      l.volume =
        (l.volume ?? 0) + (preparing(p) ? 0 : (active.get(p.category!) ?? 0));
      const row: Row = [
        week,
        w?.made ?? 0,
        w?.sold ?? 0,
        w?.revenue ?? 0,
        (w?.revenue ?? 0) - (w?.cost ?? 0),
        p.qty ?? 0,
        share,
        rank,
      ];
      const before = l.total[2];
      for (let i = 1; i <= 4; i++) l.total[i] += row[i]!;
      if (l.total[1] === row[1] && row[1])
        note(
          l,
          week,
          l.launch || l.since === p.launched ? "初生産" : "集計開始後の初生産",
        );
      if (!before && row[2])
        note(
          l,
          week,
          l.launch || l.since === p.launched ? "初販売" : "集計開始後の初販売",
        );
      for (let n = 10; n <= l.total[2]; n *= 10)
        if (before < n)
          note(l, week, "累計販売 " + n.toLocaleString("ja-JP") + " 個突破");
      if (rank === 1 && l.best[7] !== 1)
        note(
          l,
          week,
          l.launch || l.since === p.launched
            ? "市場シェア初の1位"
            : "集計開始後の市場シェア初の1位",
        );
      for (let i = 1; i <= 7; i++) {
        const v = row[i],
          old = l.best[i];
        if (v != null && (old == null || (i === 7 ? v < old : v > old))) {
          l.best[i] = v;
          l.bestWeek[i] = week;
        }
      }
      l.rows.push(row);
      if (week % 13 === 0) {
        const period = l.rows.filter((r) => r[0] > week - 13);
        (l.quarters ??= []).push(productPeriod(period));
      }
      if (l.rows.length > 104) l.rows.shift();
      if (week % 13 === 0 && !preparing(p)) publish(l);
    }
  }
}
function publish(l: Life) {
  l.published = {
    total: l.total.slice(),
    best: l.best.slice(),
    bestWeek: l.bestWeek.slice(),
  };
}
export function productPeriod(rows: Row[]): Row {
  const end = rows.at(-1)!;
  const result: Row = [end[0], 0, 0, 0, 0, end[5], null, null];
  let count = 0,
    share = 0;
  for (const r of rows) {
    for (let i = 1; i <= 4; i++) result[i] = result[i]! + r[i]!;
    if (r[6] != null) {
      share += r[6];
      count++;
    }
    if (r[7] != null) result[7] = Math.min(result[7] ?? Infinity, r[7]);
  }
  if (count) result[6] = share / count;
  return result;
}
