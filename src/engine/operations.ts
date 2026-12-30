import { progress } from "./recruitment";
import { note, start, available } from "./lifecycle";
import { forecast, throughput } from "./design";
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
  const spec = forecast(p, s, t.focus, t.effort, t);
  if (p.own && spec.q === p.q) return "改良限界・後継開発を検討";
  if (!pay(g, spec.fee, A.Research)) return "開発費不足";
  if (t.started == null && !t.progress) {
    t.started = g.week;
    if (p.own) note((p.life ??= start(g.week)), g.week, "改良開始", ids);
  }
  t.contributors = [...new Set([...(t.contributors ?? []), ...ids])];
  t.abilityWork = spec.abilityWork;
  t.progress = Math.min(100, (t.progress ?? 0) + spec.step);
  if (t.progress < 100) return "開発 " + t.progress + "%";
  if (p.own) {
    p.q = spec.q;
    p.version = (p.version ?? 1) + 1;
    const l = (p.life ??= start(g.week));
    note(l, g.week, "改良 v" + p.version + "　性能 " + p.q, t.contributors);
  } else {
    const life = start(g.week);
    if (t.started != null) note(life, t.started, "開発開始");
    note(life, g.week, "開発完了", t.contributors);
    note(life, g.week, "発売");
    life.effort = t.effort ?? 1;
    life.focus = t.focus ?? 0;
    if (t.predecessor != null) {
      life.predecessor = t.predecessor;
      const parent = g.items[t.predecessor];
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
      launched: g.week,
      name: t.name!,
      category: p.name,
      own: true,
      q: spec.q,
      qty: 0,
      version: 1,
      ad: 0,
    });
  }
  t.done = true;
  return "開発完了";
}
function produce(
  g: Game,
  t: Extract<Task, { role: 1 }>,
  s: number,
  planned?: number,
) {
  const p = g.items[t.item];
  const cap =
    planned ??
    Math.min(
      throughput(p, s, 0),
      t.target ?? Infinity,
      Math.max(0, (t.stock ?? Infinity) - (p.qty ?? 0)),
    );
  if (!cap) return t.target === 0 ? "計画休止" : "在庫充足";

  const n = Math.min(cap, capacity(g, p));
  if (!n)
    return (
      "不足：" +
      materials(p)
        .filter(({ id, count }) => inputQty(g, id) < count)
        .map((x) => x.name)
        .join("・")
    );
  if (p.mat && !p.component && !pay(g, n * 2)) return "生産費不足";
  let cost = p.mat && !p.component ? 2 : 0,
    quality = 0,
    parts = 0;
  for (const { id, count } of materials(p)) {
    let needed = n * count;
    for (const source of inputIds(g, id)) {
      const input = g.items[source];
      const used = Math.min(needed, input.qty ?? 0);
      if (!used) continue;
      cost += withdraw(input, used) / n;
      quality += (input.quality ?? input.q) * used;
      parts += used;

      needed -= used;
    }
  }
  receive(
    p,
    n,
    cost,
    Math.round(parts ? (quality / parts) * 0.45 + p.q * 0.35 + s * 0.2 : s),
  );
  const summary = (p.weekly ??= { sold: 0, revenue: 0 });
  summary.made = (summary.made ?? 0) + n;
  p.batch = Math.round(((p.batch || 0) * (p.qty! - n) + s * n) / p.qty!);
  return n + " 個 生産";
}
function recruit(g: Game, t: Extract<Task, { role: 4 }>, s: number) {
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
function publicity(g: Game, t: Extract<Task, { role: 5 }>, s: number) {
  if (!pay(g, 5, A.Ads)) return "広報費不足";
  let n = Math.ceil(s / 15);
  if (t.mode === 0) {
    const p = g.items[t.item];
    p.ad = Math.min(30, (p.ad || 0) + n);
    return "広告効果 " + p.ad;
  }
  if (t.mode === 1) g.brand = Math.min(100, g.brand + n);
  if (t.mode === 2) {
    if (!g.economy.listed)
      g.stock += n; // 未上場時の公開価格の目安
    else g.economy.announcement = { message: t.message, impact: n };
    g.items
      .filter((x) => x.own)
      .forEach((x) => (x.ad = Math.min(30, (x.ad || 0) + n)));
    return "製品・株式市場に発信「" + t.message + "」";
  }
  return "ブランド " + g.brand;
}
export function execute(
  g: Game,
  t: Task,
  s: number,
  ids: number[] = [],
  planned?: number,
) {
  if (t.item != null && !available(g.items[t.item], t)) return "終了済み";
  switch (t.role) {
    case 0:
      return develop(g, t, s, ids);
    case 1:
      return produce(g, t, s, planned);
    case 2:
      throw Error("企業間取引には取引先が必要です");
    case 3:
      return "市場集計中";
    case 4:
      return t.campaign ? progress(g, t.campaign, s) : recruit(g, t, s);
    case 5:
      return publicity(g, t, s);
  }
}
