import { addMoney, assertMoney, sumMoney } from "./money";
import { closedStatements } from "./accounting";
import type { YenObservationPatch } from "./yenTradeObservations";
import type { YenSaleObservation } from "./yenTransactions";
import type { Book } from "./accounting";
import type { Game, Item } from "./types";
import type { StockSlice } from "./inventoryLots";
import { field } from "./catalog";
import { catalogueOf, itemAt, publicProduct } from "./lifecycle";

export type Manufacturer = "home" | `firm:${number}`;
export const manufacturerOf = (id: number, home: number): Manufacturer =>
  id === home ? "home" : `firm:${id}`;
export type SegmentChannel = "wholesale" | "retail";
export interface SegmentLine {
  category: string;
  field: string;
  material?: true;
  wholesaleOwn?: number;
  wholesalePurchased?: number;
  wholesaleUnknown?: number;
  retailOwn?: number;
  retailPurchased?: number;
  retailUnknown?: number;
  produced?: true;
  consumed?: true;
}
export interface SegmentPeriod {
  quarterFirst: number;
  first?: number;
  last?: number;
  weeks: number;
  sales: number;
  pending: number;
  pendingWeek?: number;
  invalid?: boolean;
  lines: Record<string, SegmentLine>;
}
export interface SegmentBook {
  current?: SegmentPeriod;
  sealed?: SegmentPeriod;
}
export interface PublicSegments {
  moneyUnit?: "JPY";
  first: number;
  last: number;
  published: number;
  sales: number;
  lines: SegmentLine[];
}
const fields = [
  "wholesaleOwn",
  "wholesalePurchased",
  "wholesaleUnknown",
  "retailOwn",
  "retailPurchased",
  "retailUnknown",
] as const;
export const segmentSales = (line: SegmentLine) =>
  fields.reduce((s, k) => s + (line[k] ?? 0), 0);
const segmentAmount = (line: SegmentLine, yen: boolean) =>
  yen ? sumMoney(fields.map(k=>{
    const n = assertMoney(line[k] ?? 0);
    if(n < 0) throw Error("売上観測が不正です");
    return n;
  })) : segmentSales(line);
const sumSales = (p: SegmentPeriod, yen = false) =>
  yen ? sumMoney(Object.values(p.lines).map(l=>segmentAmount(l,true))) :
    Object.values(p.lines).reduce((s, l) => s + segmentSales(l), 0);
const quarter = (week: number) => Math.floor((week - 1) / 13) * 13 + 1;
function observe(b: Book | undefined, week: number) {
  if (!b || week < 1 || !Number.isInteger(week)) return undefined;
  const state = (b.segments ??= {}),
    first = quarter(week);
  if (state.current?.quarterFirst !== first)
    state.current = {
      quarterFirst: first,
      weeks: 0,
      sales: 0,
      pending: 0,
      lines: {},
    };
  const p = state.current;
  if (p.pendingWeek != null && p.pendingWeek !== week) p.invalid = true;
  p.pendingWeek = week;
  return p;
}
function segment(g: Game, id: number, p: SegmentPeriod) {
  const product = g.items[id];
  const category = product?.own ? product.category : product?.name;
  const canonical = product?.own
    ? g.items.find((x) => !x.own && x.name === category)
    : product;
  const name = canonical && category ? category : "不明";
  return (p.lines[`category:${name}`] ??= {
    category: name,
    field: canonical ? field(canonical) : "不明",
    ...(canonical?.mat ? { material: true } : {}),
  });
}
/** Read-only sale accounting: never post on the buyer, never infer unattributed origin. */
export function recordSegmentSale(
  g: Game,
  sku: number,
  qty: number,
  price: number,
  channel: SegmentChannel,
  seller: Manufacturer,
  parts: readonly StockSlice[],
) {
  if (qty <= 0) return;
  const p = observe(g.book, g.week);
  if (!p) return;
  const l = segment(g, sku, p);
  const counts = { Own: 0, Purchased: 0, Unknown: 0 };
  for (const s of parts) {
    const maker = s.manufacturer;
    counts[maker === seller ? "Own" : maker ? "Purchased" : "Unknown"] += s.qty;
  }
  const missing = qty - counts.Own - counts.Purchased - counts.Unknown;
  if (missing < 0) {
    p.invalid = true;
    return;
  }
  counts.Unknown += missing;
  for (const origin of ["Own", "Purchased", "Unknown"] as const) {
    if (!counts[origin]) continue;
    const key = `${channel}${origin}` as const;
    l[key] = (l[key] ?? 0) + counts[origin] * price;
  }
  p.pending += qty * price;
}
// Stage the current sparse row and pending total, not the sealed history.
// The input is the already reconciled event: its parts are a breakdown only.
export function prepareSegmentYenSale(
  g: Game, event: YenSaleObservation, seller: Manufacturer,
): YenObservationPatch | undefined {
  const book = g.book, week = g.week;
  if (g.moneyUnit !== "JPY" || book?.moneyUnit !== "JPY") throw Error("円会計のセグメント観測ではありません");
  if (!book || week < 1 || !Number.isInteger(week)) return;
  const first = quarter(week), oldState = book.segments, oldPeriod = oldState?.current;
  const same = oldPeriod?.quarterFirst === first;
  if (oldPeriod?.pending && (!same || oldPeriod.pendingWeek !== week))
    throw Error("セグメントの未締め売上が残っています");
  const period: SegmentPeriod = same ? oldPeriod! : {
    quarterFirst: first, weeks: 0, sales: 0, pending: 0, lines: {},
  };
  const key = `category:${g.items[event.category].name}`;
  const prior = period.lines[key], previous = { ...prior };
  const canonical = g.items[event.category];
  const row: SegmentLine = prior ? { ...prior } : {
    category: canonical.name, field: field(canonical),
    ...(canonical.mat ? { material: true } : {}),
  };
  for (const part of event.parts) {
    const origin = part.manufacturer === seller ? "Own" : part.manufacturer ? "Purchased" : "Unknown";
    const column = `${event.channel}${origin}` as const;
    row[column] = addMoney(row[column] ?? 0, part.amount);
  }
  const pending = addMoney(period.pending, event.amount);
  // Validate the full affected row, not only one of its individual fields.
  fields.reduce((sum, column) => addMoney(sum, row[column] ?? 0), 0);
  const oldPending = period.pending, oldPendingWeek = period.pendingWeek;
  return {
    check() {
      if (g.book !== book || g.week !== week || book.segments !== oldState ||
          oldState?.current !== oldPeriod || period.lines[key] !== prior ||
          period.pending !== oldPending || period.pendingWeek !== oldPendingWeek ||
          Object.keys(prior ?? {}).length !== Object.keys(previous).length ||
          Object.entries(previous).some(([k,v]) => prior?.[k as keyof SegmentLine] !== v))
        throw Error("セグメントの取引観測計画が古くなりました");
    },
    apply() {
      period.lines[key] = row;
      period.pending = pending;
      period.pendingWeek = week;
      if (!same) (book.segments ??= {}).current = period;
    },
  };
}
export function prepareSegmentYenProduction(
  g: Game, sku: number, inputs: readonly number[],
): YenObservationPatch | undefined {
  const book = g.book, week = g.week;
  if (g.moneyUnit !== "JPY" || book?.moneyUnit !== "JPY") throw Error("円会計のセグメント観測ではありません");
  if (week < 1 || !Number.isInteger(week)) return;
  const first = quarter(week), oldState = book.segments, oldPeriod = oldState?.current;
  const same = oldPeriod?.quarterFirst === first;
  if (oldPeriod?.pending && (!same || oldPeriod.pendingWeek !== week))
    throw Error("セグメントの未締め売上が残っています");
  const period: SegmentPeriod = same ? oldPeriod! : {
    quarterFirst: first, weeks: 0, sales: 0, pending: 0, lines: {},
  };
  const prior = new Map<string, SegmentLine | undefined>(), snapshots = new Map<string, Partial<SegmentLine>>();
  const rows = new Map<string, SegmentLine>();
  function activity(id: number, kind: "consumed" | "produced") {
    const product = g.items[id];
    const base = product?.own ? g.items.find((p) => !p.own && p.name === product.category) : product;
    if (!base) throw Error("生産セグメントの品目が不明です");
    const key = `category:${base.name}`;
    let row = rows.get(key);
    if (!row) {
      const old = period.lines[key];
      prior.set(key,old); snapshots.set(key,{...old});
      row = old ? {...old} : {category:base.name,field:field(base),...(base.mat ? {material:true} : {})};
      rows.set(key,row);
    }
    row[kind] = true;
  }
  for (const input of inputs) activity(input,"consumed");
  activity(sku,"produced");
  const oldPending = period.pending, oldPendingWeek = period.pendingWeek;
  return {
    check() {
      if (g.book !== book || g.week !== week || book.segments !== oldState ||
          oldState?.current !== oldPeriod || period.pending !== oldPending || period.pendingWeek !== oldPendingWeek)
        throw Error("セグメントの生産観測計画が古くなりました");
      for (const [key, before] of snapshots) {
        const live = period.lines[key];
        if (live !== prior.get(key) || Object.keys(live ?? {}).length !== Object.keys(before).length ||
            Object.entries(before).some(([k,v]) => live?.[k as keyof SegmentLine] !== v))
          throw Error("セグメントの生産観測計画が古くなりました");
      }
    },
    apply() {
      for (const [key,row] of rows) period.lines[key]=row;
      period.pendingWeek=week;
      if (!same) (book.segments ??= {}).current=period;
    },
  };
}
export function recordSegmentActivity(
  g: Game,
  sku: number,
  kind: "produced" | "consumed",
  qty: number,
) {
  if (qty <= 0) return;
  const p = observe(g.book, g.week);
  if (!p) return;
  const l = segment(g, sku, p);
  l[kind] = true;
}
/** Called once at closeBook, including zero-sales weeks; never manufacture missing rows. */
export function closeSegments(b: Book, week: number, sales: number) {
  const p = observe(b, week);
  if (!p) return;
  if (p.last != null && p.last !== week - 1) p.invalid = true;
  p.first ??= week;
  p.last = week;
  const yen = b.moneyUnit === "JPY";
  if (yen && [p.weeks, p.sales, p.pending, sales].some((n) => assertMoney(n) < 0))
    throw Error("売上観測が不正です");
  p.weeks = yen ? addMoney(p.weeks, 1) : p.weeks + 1;
  if (p.pending !== sales) p.invalid = true;
  p.sales = yen ? addMoney(p.sales, sales) : p.sales + sales;
  p.pending = 0;
  delete p.pendingWeek;
  if (week % 13 === 0) {
    const total = yen
      ? Object.values(p.lines).reduce((sum, line) => fields.reduce((n, k) => {
          const value = assertMoney(line[k] ?? 0);
          if (value < 0) throw Error("売上観測が不正です");
          return addMoney(n, value);
        }, sum), 0)
      : sumSales(p);
    if (total !== p.sales) p.invalid = true;
    b.segments!.sealed = p;
    delete b.segments!.current;
  }
}
export function publicSegmentQuarter(
  b: Book,
  first: number,
  last: number,
  sales: number,
  published: number,
): PublicSegments | undefined {
  const p = b.segments?.sealed;
  const yen = b.moneyUnit === "JPY";
  if (yen && !closedStatements(b,13).some(r=>r.complete && r.first===first && r.last===last && r.sales===sales))
    return;
  if (
    !p ||
    p.invalid ||
    p.weeks !== 13 ||
    p.first !== first ||
    p.quarterFirst !== first ||
    p.last !== last ||
    last - first !== 12 ||
    p.sales !== sales ||
    sales <= 0 ||
    sumSales(p,yen) !== sales ||
    published < last
  )
    return;
  return {
    ...(yen ? {moneyUnit:"JPY" as const} : {}),
    first,
    last,
    published,
    sales,
    lines: Object.values(p.lines)
      .filter(
        (l) => segmentAmount(l,yen) > 0 || (l.material && l.produced && l.consumed),
      )
      .map((l) => ({ ...l })),
  };
}
function dominant(rows: Record<string, number>, total: number, yen = false) {
  if (total <= 0) return "不明";
  const sorted = Object.entries(rows).sort((a, b) => b[1] - a[1]);
  const known = sorted.find(([key]) => key !== "不明");
  return known && (yen ? BigInt(assertMoney(known[1])) * 5n >= BigInt(assertMoney(total)) * 3n : known[1] * 5 >= total * 3)
    ? known[0]
    : (rows["不明"] ?? 0) > 0
      ? "不明"
      : "複合";
}
export function classifySegments(p?: PublicSegments) {
  const yen = p?.moneyUnit === "JPY";
  if (
    !p ||
    p.sales <= 0 ||
    (yen ? sumMoney(p.lines.map(l=>segmentAmount(l,true))) : p.lines.reduce((s, l) => s + segmentSales(l), 0)) !== p.sales
  )
    return { industry: "不明", business: "不明", upstream: [] as string[] };
  const industries: Record<string, number> = {},
    business: Record<string, number> = {};
  const add = (r: Record<string, number>, key: string, n: number) => {
    r[key] = yen ? addMoney(r[key] ?? 0,n) : (r[key] ?? 0) + n;
  };
  for (const l of p.lines) {
    add(industries, l.field || "不明", segmentAmount(l,yen));
    add(business, "メーカー", l.wholesaleOwn ?? 0);
    add(business, "卸売", l.wholesalePurchased ?? 0);
    add(business, "小売", l.retailPurchased ?? 0);
    add(business, "垂直統合", l.retailOwn ?? 0);
    add(business, "不明", yen ? sumMoney([l.wholesaleUnknown ?? 0,l.retailUnknown ?? 0]) : (l.wholesaleUnknown ?? 0) + (l.retailUnknown ?? 0));
  }
  return {
    industry: dominant(industries, p.sales,yen),
    business: dominant(business, p.sales,yen),
    upstream: p.lines
      .filter((l) => l.produced && l.consumed)
      .map((l) => l.category),
  };
}
/** Non-listed labels are strictly public and explicitly provisional, never revenue estimates. */
export function companySegmentLabel(g: Game, id: number) {
  const x = g.economy.exchange?.[id];
  if (x?.listed)
    return {
      ...classifySegments(
        x.publicSegments?.filter((p) => p.published <= g.week && (p.moneyUnit === "JPY") === (g.moneyUnit === "JPY")).at(-1),
      ),
      source: "公表決算" as const,
    };
  if (id < 0 || id > g.companies.length)
    return {
      industry: "不明",
      business: "不明",
      upstream: [],
      source: "暫定" as const,
    };
  const products = catalogueOf(g, id)
    .map((r) => itemAt(g, r))
    .filter((p): p is Item => !!p && publicProduct(p));
  const known = new Set(products.map(field));
  const company = g.companies[id];
  return {
    industry:
      known.size === 1 ? [...known][0] : known.size > 1 ? "複合" : "不明",
    business: company?.channel ?? "不明",
    upstream: [],
    source: "暫定" as const,
  };
}
