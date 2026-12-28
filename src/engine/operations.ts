import type { Game, Task } from "./types";
import { capacity, materials } from "./catalog";
export function quote(
  g: Game,
  t: { item: number; company: number; buy: boolean },
) {
  let p = g.items[t.item];
  return Math.round(
    ((p.price *
      g.companies[t.company].rate *
      (g.economy.prices[
        p.own ? g.items.findIndex((x) => x.name === p.category) : t.item
      ] ?? 100)) /
      100 /
      100) *
      (t.buy ? 1 : 0.92 + (p.q - 60) / 200 + (p.ad || 0) / 200 + g.brand / 500),
  );
}
export interface Ledger {
  sales: number;
}
function pay(g: Game, n: number) {
  if (g.cash < n) return false;
  g.cash -= n;
  return true;
}
function develop(
  g: Game,
  t: Extract<Task, { role: 0 }>,
  s: number,
  ledger: Ledger,
) {
  const p = g.items[t.item];

  if (t.done) return "完了・解除待ち";
  if (!pay(g, 12)) return "開発費不足";
  t.progress = (t.progress || 0) + Math.round(10 + s * 0.38);
  if (t.progress < 100) return "開発 " + t.progress + "%";
  if (p.own) {
    p.q += Math.max(1, Math.round(s / 10));
    p.version = (p.version ?? 1) + 1;
  } else
    g.items.push({
      ...p,
      name: t.name!,
      category: p.name,
      own: true,
      q: 40 + Math.round(s * 0.6),
      qty: 0,
      version: 1,
      ad: 0,
    });
  t.done = true;
  return "開発完了";
}
function produce(
  g: Game,
  t: Extract<Task, { role: 1 }>,
  s: number,
  ledger: Ledger,
) {
  const p = g.items[t.item];
  const cap = 3 + Math.floor(s / 12);

  const n = Math.min(cap, capacity(g, p));
  if (!n)
    return (
      "不足：" +
      materials(p)
        .filter(({ id, count }) => (g.items[id].qty || 0) < count)
        .map((x) => x.name)
        .join("・")
    );
  if (p.mat && !pay(g, n * 2)) return "生産費不足";
  for (const { id, count } of materials(p))
    g.items[id].qty = (g.items[id].qty ?? 0) - n * count;
  p.qty = (p.qty || 0) + n;
  p.batch = Math.round(
    ((p.batch || 0) * (p.qty - n)) / p.qty + (s * n) / p.qty,
  );
  return n + " 個 生産";
}
function trade(
  g: Game,
  t: Extract<Task, { role: 2 }>,
  s: number,
  ledger: Ledger,
) {
  const p = g.items[t.item];
  const cap = 3 + Math.floor(s / 12);

  let n = Math.min(cap, t.count, t.buy ? Infinity : p.qty || 0),
    sum = n * quote(g, t);
  if (!n) return "販売在庫なし";
  if (t.buy) {
    if (!pay(g, sum)) return "仕入資金不足";
    p.qty = (p.qty || 0) + n;
  } else {
    p.qty = (p.qty ?? 0) - n;
    g.cash += sum;
    ledger.sales += sum;
  }
  const partner = g.companies[t.company].name;
  g.economy.trades.push({
    week: g.week,
    from: t.buy ? partner : g.name,
    to: t.buy ? g.name : partner,
    item: t.item,
    qty: n,
    amount: sum,
  });

  return (t.buy ? "仕入 " : "売却 ") + n + " 個 / " + sum + "万円";
}
function retail(
  g: Game,
  t: Extract<Task, { role: 3 }>,
  s: number,
  ledger: Ledger,
) {
  const cap = 3 + Math.floor(s / 12);

  let total = 0;
  for (let id of t.list) {
    let a = g.items[id],
      n = Math.min(
        a.qty || 0,
        Math.max(
          1,
          Math.floor(
            (cap +
              g.brand / 10 +
              (a.ad || 0) +
              a.q / 20 +
              (a.batch || 0) / 50) *
              (1.65 - t.rate / 100) *
              (g.economy.demand / 100),
          ),
        ),
      );
    total += n * Math.round((a.price * t.rate) / 100);
    a.qty = (a.qty || 0) - n;
  }
  ledger.sales += total;
  g.cash += total;
  return "店頭売上 " + total + "万円";
}
function recruit(
  g: Game,
  t: Extract<Task, { role: 4 }>,
  s: number,
  ledger: Ledger,
) {
  let a = g.people
    .filter(
      (x, i) =>
        !x.hired &&
        !x.known &&
        !g.economy.profiles[i].retired &&
        !g.economy.profiles[i].founder,
    )
    .slice(0, 1 + Math.floor(s / 30));
  a.forEach((x) => (x.known = true));
  return a.length + " 名を調査";
}
function publicity(
  g: Game,
  t: Extract<Task, { role: 5 }>,
  s: number,
  ledger: Ledger,
) {
  if (!pay(g, 5)) return "広報費不足";
  let n = Math.ceil(s / 15);
  if (t.mode === 0) {
    const p = g.items[t.item];
    p.ad = Math.min(30, (p.ad || 0) + n);
    return "広告効果 " + p.ad;
  }
  if (t.mode === 1) g.brand = Math.min(100, g.brand + n);
  if (t.mode === 2) {
    g.stock += n;
    g.items
      .filter((x) => x.own)
      .forEach((x) => (x.ad = Math.min(30, (x.ad || 0) + n)));
    return "製品・株式市場に発信「" + t.message + "」";
  }
  return "ブランド " + g.brand;
}
export function execute(g: Game, t: Task, s: number, ledger: Ledger) {
  switch (t.role) {
    case 0:
      return develop(g, t, s, ledger);
    case 1:
      return produce(g, t, s, ledger);
    case 2:
      return trade(g, t, s, ledger);
    case 3:
      return retail(g, t, s, ledger);
    case 4:
      return recruit(g, t, s, ledger);
    case 5:
      return publicity(g, t, s, ledger);
  }
}
