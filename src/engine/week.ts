import { markets } from "./economy";
import { careers } from "./careers";
import type { Game, Task, Unit } from "./types";
import { skill, random } from "./catalog";
import { execute } from "./operations";

enum Phase {
  Planning,
  Purchasing,
  Production,
  Wholesale,
  Retail,
}
function phase(t: Task) {
  switch (t.role) {
    case 1:
      return Phase.Production;
    case 2:
      return t.buy ? Phase.Purchasing : Phase.Wholesale;
    case 3:
      return Phase.Retail;
    default:
      return Phase.Planning;
  }
}
function depth(g: Game, t: Task) {
  if (t.role !== 1) return 0;
  const item = g.items[t.item];
  return item.category === "ホームシアター"
    ? 3
    : item.own
      ? 2
      : item.component
        ? 1
        : 0;
}
function schedule(g: Game) {
  const active = g.units.filter(
    (u): u is Unit & { task: Task } => !!u.task && !!u.ids.length,
  );
  return active.sort(
    (a, b) =>
      phase(a.task) - phase(b.task) || depth(g, a.task) - depth(g, b.task),
  );
}
function settleMarkets(g: Game, net: number) {
  for (const p of g.items) if (p.ad) p.ad--;
  for (const c of g.companies)
    c.rate = Math.min(110, Math.max(90, c.rate + random(g, 7) - 3));
  g.stock = Math.max(1, g.stock + Math.sign(net));
}
// Mutates only the private draft owned by the caller.
export function advance(g: Game) {
  const before = g.cash,
    wages = g.people.reduce((v, p) => v + (p.hired ? p.salary : 0), 0),
    interest = Math.ceil(
      (g.debt * (g.economy.rate - 3 * g.economy.bank)) / 10000,
    );
  g.cash -= wages + interest;
  const active = schedule(g),
    ledger = { sales: 0 };
  for (const u of active) u.status = execute(g, u.task, skill(g, u), ledger);
  markets(g, g.week, ledger);
  const net = g.cash - before;
  settleMarkets(g, net);

  const events = careers(g);
  if (g.history.length >= 104) g.history.splice(0, g.history.length - 103);
  g.history.push({
    week: g.week++,
    cash: g.cash,
    sales: ledger.sales,
    wages,
    interest,
    net,
    stock: g.stock,
    log: active.map((u) => u.name + "　" + u.status).concat(events),
  });
}
export function nextWeek(state: Game): Game {
  const draft = {
    ...structuredClone({ ...state, history: [] }),
    history: [...state.history],
  };
  advance(draft);
  return draft;
}
