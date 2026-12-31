import { random } from "./catalog";
import {
  A,
  assets,
  equity,
  earnings,
  post,
  playerBook,
  statements,
  upgradeBook,
  type Book,
} from "./accounting";
import type { Game } from "./types";
import { listingFor } from "./economy";
import {
  initialStockTerms,
  fairStockPrice,
  stockOrderTarget,
  stockAuctionPrice,
} from "./stockPricing";

export interface Holding {
  qty: number;
  cost: number;
  realized: number;
  income: number;
}
export interface Candle {
  week: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}
// Transactions use whole lots and 万円 so cash and ownership always reconcile.
export const shares = (x: Stock, n: number) => n * (x.lot ?? 1);
export const yen = (x: Stock, amount = x.price) =>
  (amount * 10000) / (x.lot ?? 1);
export const sharePrice = (x: Stock, amount = x.price) =>
  yen(x, amount).toLocaleString("ja-JP", { maximumFractionDigits: 2 }) + "円";
export interface Stock {
  lot?: number;
  listed: boolean;
  price: number;
  issued: number;
  treasury: number;
  founder: number;
  founderCash: number;
  funds: number[];
  holders: Record<number, Holding>;
  archive?: Candle[];
  bars: Candle[];
  publicUnits?: [number, number, number][];
  adjustment?: number;
  report?: {
    week: number;
    sales: number;
    annual: number;
    equity: number;
    growth: number;
  };
  ir?: { week: number; message: string; impact: number };
  events: { week: number; text: string }[];
  payouts: { week: number; per: number }[];
}
export type Policy =
  "ipo" | "issue" | "buyback" | "cancel" | "dividend" | "split" | "merge";
export type StockCommand =
  | { type: Policy; qty?: number; price?: number }
  | { type: "buy" | "sell"; target: number; qty: number };
export const outstanding = (x: Stock) => x.issued - x.treasury;
export const cutoff = (week: number) => Math.floor((week - 1) / 13) * 13;
export const percent = (x: Stock, n: number) => (100 * n) / outstanding(x);
export const owner = (g: Game) => g.controlledId ?? g.companies.length;
export const bookOf = (g: Game, id: number) =>
  g.economy.firms[id]?.book ?? (g.book ??= playerBook(g));
const total = (a: number[]) => a.reduce((n, v) => n + v, 0);
function disclose(x: Stock, b: Book, week: number, restoring = false) {
  const rows = b.quarters.filter((d) => d[A.Count + 1] <= week).slice(-4);
  const last = rows.at(-1);
  if (!last) return;
  const sales = earnings(last).sales,
    prior = rows.at(-2);
  const weeks = total(rows.map((d) => d[A.Count + 1] - d[A.Count] + 1));
  const end = restoring
    ? statements(b, 13, week + 1).find((r) => r.last === last[A.Count + 1])?.end
    : b.balance;
  if (!end) return;
  x.adjustment = 0;
  x.report = {
    week: last[A.Count + 1],
    sales,
    annual: (total(rows.map((d) => earnings(d).net)) * 52) / weeks,
    equity: equity(end),
    growth:
      prior && earnings(prior).sales
        ? Math.max(-0.5, Math.min(0.5, sales / earnings(prior).sales - 1))
        : 0,
  };
}
// Seeded ranks do not consume the operating RNG. Targets are per scale,
// not permanent eligibility rules for future IPOs.
export function initialListedCompanies(g: Game): Set<number> {
  const bands = [
    [12, 1],
    [6, 0.6],
    [2, 0.12],
    [0, 0.01],
  ] as const;
  const ranked = g.economy.firms.map((f, id) => ({
    id,
    size: f.plants ?? 1,
    assets: equity(f.book.balance),
    tie: (g.seed ^ Math.imul(id + 1, 2654435761)) >>> 0,
  }));
  const chosen = new Set<number>();
  let ceiling = Infinity;
  for (const [floor, ratio] of bands) {
    const group = ranked.filter((f) => f.size >= floor && f.size < ceiling);
    group.sort((a, b) => b.assets - a.assets || a.tie - b.tie || a.id - b.id);
    for (const f of group.slice(0, Math.round(group.length * ratio)))
      chosen.add(f.id);
    ceiling = floor;
  }
  // Small test worlds still need at least one functioning listed market.
  if (!chosen.size && ranked.length) {
    ranked.sort((a, b) => b.assets - a.assets || a.tie - b.tie || a.id - b.id);
    chosen.add(ranked[0].id);
  }
  return chosen;
}

export function initializeStocks(g: Game, seed = false) {
  if (g.book) upgradeBook(g.book);
  for (const f of g.economy.firms) upgradeBook(f.book);
  const e = g.economy;
  if (e.exchange) return;
  const listedIds = seed ? initialListedCompanies(g) : undefined;
  e.exchange = Array.from({ length: e.firms.length + 1 }, (_, id) => {
    const f = e.firms[id],
      listed = f ? (listedIds?.has(id) ?? true) : !!e.listed;
    const seededFunds = f
      ? (f.business?.shares?.slice() ?? e.investors.map(() => 20))
      : e.investors.map((i) => i.shares);
    const issued = (f ? 40 : 10) + total(seededFunds);
    const funds = seed && !listed ? seededFunds.map(() => 0) : seededFunds;
    const founder = issued - total(funds);
    // New expanded-world NPCs only. Never re-denominate restored shares,
    // player shares, ownership or existing trading history.
    const opening =
      seed && g.industrial && f
        ? initialStockTerms(
            equity(f.book.balance),
            issued,
            0.8 + (((g.seed ^ Math.imul(id + 1, 2654435761)) >>> 0) % 51) / 100,
          )
        : undefined;
    if (opening && f) f.price = opening.price;
    const x: Stock = {
      listed,
      issued,
      treasury: 0,
      founder,
      founderCash: 0,
      ...(g.industrial ? { lot: opening?.lot ?? 10000 } : {}),
      price: opening?.price ?? f?.price ?? g.stock,
      funds,
      holders: {},
      bars: [],
      events: [],
      payouts: [],
    };
    if (f?.business) {
      if (listed) f.business.listed ??= seed && g.industrial ? -52 : -13;
      else delete f.business.listed;
      delete f.business.shares;
    }
    const b = f?.book ?? g.book;
    if (!seed && listed && b) disclose(x, b, cutoff(g.week), true);
    return x;
  });
}
// Issuer-side valuation only. A private company has no observable stock
// quote. Use its actual book and completed quarters for the offering reference.
export function ipoReference(g: Game, id = owner(g)) {
  const x = g.economy.exchange![id];
  const b = g.economy.firms[id]?.book ?? g.book ?? playerBook(g);
  const n = outstanding(x);
  const rows = b.quarters.filter((d) => d[A.Count + 1] < g.week).slice(-4);
  const weeks = total(rows.map((d) => d[A.Count + 1] - d[A.Count] + 1));
  if (!weeks) return initialStockTerms(equity(b.balance), n).price;
  const annual = (total(rows.map((d) => earnings(d).net)) * 52) / weeks;
  const latest = rows.at(-1),
    prior = rows.at(-2);
  const priorSales = prior ? earnings(prior).sales : 0;
  const growth =
    latest && priorSales ? earnings(latest).sales / priorSales - 1 : 0;
  return Math.round(fairStockPrice(equity(b.balance) / n, annual / n, growth));
}

export function valuation(x: Stock, week: number) {
  const r = x.report,
    n = outstanding(x),
    eps = r ? r.annual / n : null,
    bps = r ? (r.equity + (x.adjustment ?? 0)) / n : null;
  return {
    eps,
    bps,
    per: eps != null && eps > 0 ? x.price / eps : null,
    pbr: bps != null && bps > 0 ? x.price / bps : null,
    cap: n * x.price,
    yield:
      (total(x.payouts.filter((d) => week - d.week < 52).map((d) => d.per)) *
        100) /
      x.price,
  };
}
export function addCandle(history: Candle[], next: Candle, span = 13) {
  const last = history.at(-1);
  if (
    !last ||
    Math.floor((last.week - 1) / span) !== Math.floor((next.week - 1) / span)
  ) {
    history.push({ ...next });
    return;
  }
  last.week = next.week;
  if (!next.volume) return;
  if (!last.volume) last.open = last.high = last.low = next.open;
  last.high = Math.max(last.high, next.high);
  last.low = Math.min(last.low, next.low);
  last.close = next.close;
  last.volume += next.volume;
}
export function longCandles(
  x: Stock,
  span = (x.archive?.length ?? 0) > 92 ? 52 : 13,
) {
  const result: Candle[] = [];
  for (const bar of [...(x.archive ?? []), ...x.bars])
    addCandle(result, bar, span);
  return result;
}
function bar(x: Stock, w: number) {
  let row = x.bars.at(-1);
  if (!row || row.week !== w) {
    row = {
      week: w,
      open: x.price,
      high: x.price,
      low: x.price,
      close: x.price,
      volume: 0,
    };
    x.bars.push(row);
    if (x.bars.length > 104) addCandle((x.archive ??= []), x.bars.shift()!);
  }
  return row;
}
function print(g: Game, id: number, w: number, price: number, n: number) {
  const x = g.economy.exchange![id],
    r = bar(x, w);
  if (!r.volume) r.open = r.high = r.low = price;
  r.volume += n;
  r.high = Math.max(r.high, price);
  r.low = Math.min(r.low, price);
  r.close = x.price = price;
  const f = g.economy.firms[id];
  if (f) {
    f.price = price;
    const h = f.history.at(-1);
    if (h?.week === w) f.history[f.history.length - 1] = { ...h, price };
  } else g.stock = price;
}
function event(x: Stock, week: number, text: string) {
  x.events.unshift({ week, text });
  x.events.length = Math.min(12, x.events.length);
}
function sync(g: Game, id: number) {
  const f = g.economy.firms[id],
    b = bookOf(g, id);
  if (f) f.assets = assets(b.balance);
  else g.cash = b.balance[A.Cash];
}
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}
function distribute(g: Game, id: number, amount: number) {
  const x = g.economy.exchange![id],
    b = bookOf(g, id),
    n = outstanding(x);
  check(
    b.balance[A.Cash] >= amount &&
      -b.balance[A.Retained] - b.delta[A.Dividend] >= amount,
    "現金または利益剰余金が不足しています",
  );
  post(b, A.Dividend, A.Cash, amount);
  x.adjustment = (x.adjustment ?? 0) - amount;
  let left = amount;
  function portion(q: number) {
    const a = Math.floor((amount * q) / n);
    left -= a;
    return a;
  }
  for (const [i, q] of x.funds.entries())
    g.economy.investors[i].budget += portion(q);
  for (const [key, h] of Object.entries(x.holders)) {
    if (!h.qty) continue;
    const v = portion(h.qty);
    h.income += v;
    post(bookOf(g, +key), A.Cash, A.Income, v);
    sync(g, +key);
  }
  x.founderCash += left;
  x.payouts = x.payouts.filter((d) => g.week - d.week < 52);
  const prev = x.payouts.at(-1);
  if (prev?.week === g.week) prev.per += amount / n;
  else x.payouts.push({ week: g.week, per: amount / n });
  event(x, g.week, "配当 " + amount + "万円");
  sync(g, id);
}
function dealing(g: Game, id: number, c: StockCommand) {
  const e = g.economy,
    x = e.exchange![id],
    f = e.firms[id],
    b = bookOf(g, id);
  const qty = c.qty ?? (c.type === "ipo" ? 9 : 10);
  check(
    Number.isSafeInteger(qty) && qty > 0 && qty <= 1000000,
    "数量は1〜100万の整数です",
  );
  check(b.failed == null, "倒産した企業は操作できません");
  if ("target" in c) {
    const y = e.exchange![c.target];
    check(
      Number.isInteger(c.target) &&
        c.target !== id &&
        y?.listed &&
        bookOf(g, c.target).failed == null,
      "取引対象を確認してください",
    );
    const buy = c.type === "buy",
      price = quoteStock(y, buy, g.week),
      amount = price * qty;
    const h = (y.holders[id] ??= { qty: 0, cost: 0, realized: 0, income: 0 });
    if (buy) {
      check(b.balance[A.Cash] >= amount, "購入資金が不足しています");
      allocate(g, y, qty, price, false);
      post(b, A.Securities, A.Cash, amount);
      h.qty += qty;
      h.cost += amount;
    } else {
      check(h.qty >= qty, "保有株数が不足しています");
      allocate(g, y, qty, price, true);
      const basis = Math.round((h.cost * qty) / h.qty);
      post(b, A.Cash, A.Securities, basis);
      if (amount >= basis) post(b, A.Cash, A.Gain, amount - basis);
      else post(b, A.Gain, A.Cash, basis - amount);
      h.cost -= basis;
      h.qty -= qty;
      h.realized += amount - basis;
    }
    print(g, c.target, g.week, price, qty);
    sync(g, id);
    return;
  }
  if (c.type === "ipo") {
    check(
      !x.listed && listingFor(g, id).every(([, v, min]) => v >= min),
      "上場条件を確認してください",
    );
  } else check(x.listed, "上場が必要です");
  switch (c.type) {
    case "ipo":
    case "issue": {
      const ipo = c.type === "ipo",
        reference = ipo ? ipoReference(g, id) : Math.round(x.price),
        price = c.price ?? reference;
      check(
        Number.isSafeInteger(price) &&
          price >= Math.ceil(reference * 0.7) &&
          price <= Math.min(1000000, reference * 1.2),
        "発行価格は基準の70〜120%です",
      );
      check(
        qty <= outstanding(x) && x.issued + qty <= 1000000,
        "発行数は流通株数以下・発行後100万取引単位以内です",
      );
      allocate(g, x, qty, price, true);
      post(b, A.Cash, A.Capital, qty * price);
      x.issued += qty;
      x.listed = true;
      if (ipo) {
        if (f) {
          f.business!.listed = g.week;
          f.business!.proceeds = qty * price;
        } else {
          e.listed = g.week;
          e.proceeds = qty * price;
        }
        disclose(x, b, cutoff(g.week), true);
      }
      x.adjustment = (x.adjustment ?? 0) + qty * price;
      print(g, id, g.week, price, qty);
      event(
        x,
        g.week,
        (ipo ? "IPO " : "公募増資 ") +
          shares(x, qty) +
          "株 × " +
          sharePrice(x, price),
      );
      break;
    }
    case "buyback": {
      const price = quoteStock(x, true, g.week);
      check(b.balance[A.Cash] >= qty * price, "買付資金が不足しています");
      allocate(g, x, qty, price, false);
      x.treasury += qty;
      post(b, A.Treasury, A.Cash, qty * price);
      x.adjustment = (x.adjustment ?? 0) - qty * price;
      print(g, id, g.week, price, qty);
      event(x, g.week, "自社株買い " + shares(x, qty) + "株");
      break;
    }
    case "cancel": {
      check(qty <= x.treasury, "自己株式が不足しています");
      const cost = Math.round((b.balance[A.Treasury] * qty) / x.treasury);
      post(b, A.Retained, A.Treasury, cost);
      x.treasury -= qty;
      x.issued -= qty;
      event(x, g.week, "自己株式消却 " + shares(x, qty) + "株");
      break;
    }
    case "dividend":
      distribute(g, id, c.qty == null ? 10 : qty * outstanding(x));
      break;
    case "merge":
    case "split": {
      check(qty >= 2 && qty <= 10, "倍率は2〜10倍です");
      const m = c.type === "split" ? qty : 1 / qty;
      const scale = (n: number) => {
        const v = c.type === "split" ? n * qty : n / qty;
        check(
          Number.isInteger(v) && v <= 1000000,
          "端株が発生するか、100万取引単位を超えます",
        );
        return v;
      };
      check(
        x.price / m >= 1 && x.price / m <= 1000000,
        "変更後の株価が範囲外です",
      );
      x.issued = scale(x.issued);
      x.treasury = scale(x.treasury);
      x.founder = scale(x.founder);
      x.funds = x.funds.map(scale);
      for (const h of Object.values(x.holders)) h.qty = scale(h.qty);
      for (const r of [...(x.archive ?? []), ...x.bars]) {
        r.open /= m;
        r.high /= m;
        r.low /= m;
        r.close /= m;
        r.volume *= m;
      }
      for (const d of x.payouts) d.per /= m;
      x.price /= m;
      if (f) f.price = x.price;
      else g.stock = x.price;
      event(
        x,
        g.week,
        c.type === "split" ? "1株 → " + qty + "株" : qty + "株 → 1株",
      );
      break;
    }
  }
  sync(g, id);
}
function allocate(
  g: Game,
  x: Stock,
  qty: number,
  price: number,
  toFunds: boolean,
) {
  const e = g.economy;
  let left = qty;
  const capacities = x.funds.map((v, i) =>
    toFunds ? Math.floor(e.investors[i].budget / price) : v,
  );
  const counts = capacities.map(() => 0);
  for (const i of capacities
    .map((_, i) => i)
    .sort((a, b) => capacities[a] - capacities[b])) {
    const remaining = capacities.filter(
      (_, j) => counts[j] === 0 && capacities[j] > 0,
    ).length;
    counts[i] = Math.min(
      capacities[i],
      Math.ceil(left / Math.max(1, remaining)),
    );
    left -= counts[i];
  }
  check(
    !left,
    toFunds
      ? "投資家の買付余力が不足しています"
      : "売り出し株数が不足しています",
  );
  counts.forEach((n, i) => {
    const delta = toFunds ? n : -n;
    x.funds[i] += delta;
    e.investors[i].budget -= delta * price;
  });
}
export function quoteStock(x: Stock, buy: boolean, week: number) {
  const r = x.bars.at(-1);
  const price = r?.week === week ? (x.bars.at(-2)?.close ?? r.open) : x.price;
  return Math.max(1, buy ? Math.ceil(price * 1.01) : Math.floor(price * 0.99));
}
export function stockOrder(state: Game, c: StockCommand) {
  const id = owner(state),
    target = "target" in c ? c.target : id;
  check(
    Number.isInteger(target) && target >= 0 && target <= state.companies.length,
    "銘柄が見つかりません",
  );
  const old = state.economy;
  const g = {
    ...state,
    economy: {
      ...old,
      firms: old.firms.slice(),
      investors: old.investors.map((i) => ({ ...i })),
      exchange: old.exchange!.slice(),
    },
  };
  const e = g.economy;
  const x = (e.exchange![target] = structuredClone(e.exchange![target]));
  check(x, "銘柄が見つかりません");
  const touched = new Set([id, target]);
  if (c.type === "dividend")
    for (const key of Object.keys(x.holders)) touched.add(+key);
  for (const i of touched) {
    const f = e.firms[i];
    if (f)
      e.firms[i] = {
        ...f,
        book: structuredClone(f.book),
        business: { ...f.business! },
        history: f.history.slice(),
      };
    else g.book = structuredClone(state.book ?? playerBook(state));
  }
  if (
    c.type === "dividend" &&
    e.listed &&
    !x.listed &&
    id === g.companies.length
  ) {
    x.listed = true;
    x.funds = e.investors.map((i) => i.shares);
    x.issued = x.founder + total(x.funds);
  }
  dealing(g, id, c);
  e.investors.forEach((v, i) => (v.shares = e.exchange!.at(-1)!.funds[i]));
  return g;
}
// Decisions are made before operations. Only the issuer sees its current cash.
export function capitalDecisions(g: Game, week: number) {
  if (week <= 1 || week % 13 !== 1) return;
  for (const [id, x] of g.economy.exchange!.entries()) {
    if (id === owner(g) || !x.listed || !x.report || x.report.annual <= 0)
      continue;
    const b = bookOf(g, id),
      amount = outstanding(x);
    if (
      b.failed == null &&
      b.balance[A.Cash] > amount * 8 &&
      -b.balance[A.Retained] - b.delta[A.Dividend] >= amount &&
      x.report.annual >= amount * 4
    )
      dealing(g, id, { type: "dividend", qty: 1 });
  }
}
export function matchStocks(g: Game, w: number) {
  const sentiment = g.economy.investors.map(() => (random(g, 6) - 2.5) / 200);
  const e = g.economy;
  for (const [id, x] of e.exchange!.entries()) {
    if (!x.listed) continue;
    const b = bookOf(g, id);
    if (b.failed != null) {
      if (x.events[0]?.text !== "倒産・売買停止") event(x, w, "倒産・売買停止");
      continue;
    }
    if (w % 13 === 0) {
      disclose(x, b, w);
      const f = e.firms[id];
      if (f)
        x.publicUnits = f.products.map((i) => [i, f.lastSales[i], f.sold[i]]);
      event(x, w, "四半期決算");
    }
    bar(x, w);
    const r = x.report;

    const v = valuation(x, w);
    const fundamental = r
      ? fairStockPrice(v.bps ?? 0, v.eps ?? 0, r.growth)
      : x.price;
    // A release can surprise the market once. Expensive shares already price in good news.
    const expectations = Math.min(
      1,
      Math.max(-1, (x.price - fundamental) / fundamental),
    );
    const news =
      x.ir?.week === w
        ? 0.01 * x.ir.impact * (1 - Math.sign(x.ir.impact) * expectations * 0.7)
        : 0;
    const expected =
      (x.price * 0.85 + fundamental * 0.15) *
      (1 +
        news +
        (e.demand - 100) / 1200 +
        (20 - e.rate) / 500 +
        Math.min(0.02, v.yield / 1000));
    // Use a separate stream so additional auctions do not alter the business simulation.
    const liquidity = {
      seed: (g.seed ^ Math.imul(id + 1, 2654435761) ^ w) >>> 0,
    };
    const reference = x.price;
    for (let session = 0; session < 3; session++) {
      const target = reference + ((expected - reference) * (session + 1)) / 3;
      const orders = e.investors
        .map((fund, i) => {
          const tilt = (random(liquidity, 101) - 50) / 1000;
          const limit = Math.max(
            1,
            Math.min(
              1000000,
              Math.round(
                stockOrderTarget(reference, target) * (1 + tilt + sentiment[i]),
              ),
            ),
          );
          return { i, fund, limit };
        })
        .sort((a, b) => b.limit - a.limit);
      const buyer = orders[0],
        seller = orders
          .slice(1)
          .reverse()
          .find((o) => x.funds[o.i] > 0);
      if (!seller) continue;
      const price = stockAuctionPrice(reference, buyer.limit, seller.limit);
      if (buyer.limit < price || seller.limit > price) continue;
      const qty = Math.min(
        x.funds[seller.i],
        Math.floor(buyer.fund.budget / price),
        1 + Number(w % 13 === 0),
      );
      if (!qty) continue;
      x.funds[seller.i] -= qty;
      x.funds[buyer.i] += qty;
      buyer.fund.budget -= qty * price;
      seller.fund.budget += qty * price;
      print(g, id, w, price, qty);
    }
  }
  e.investors.forEach((v, i) => (v.shares = e.exchange!.at(-1)!.funds[i]));
}
