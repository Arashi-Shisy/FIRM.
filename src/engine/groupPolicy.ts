import {
  ownershipGraph,
  ultimateParent,
  subsidiaries,
  votingRatio,
} from "./ownership";
import { A } from "./accounting";
import { appoint, finance, title, notice } from "./groupControl";
import { lines } from "./portfolio";
import { internalDeal, live } from "./contracts";
import { reorganize } from "./restructure";
import type { Game } from "./types";

// Compare one real operating link per subsidiary per quarter. Do not
// override the player's mandates or introduce cash outside the two books.
export function reviewGroups(g: Game) {
  const e = g.economy,
    stocks = e.exchange!,
    home = g.companies.length,
    graph = ownershipGraph(stocks);
  const player = new Set([home, ...subsidiaries(graph, home)]);
  if (!graph.parent.size) return;
  const staff = e.firms.map(() => [] as number[]);
  e.profiles.forEach((p, i) => {
    if (p.employer != null && p.executive == null && !p.retired)
      staff[p.employer].push(i);
  });
  for (const [id, parent] of graph.parent) {
    const f = e.firms[id],
      p = e.firms[parent];
    if (
      !f ||
      !p ||
      player.has(parent) ||
      player.has(id) ||
      parent === g.controlledId ||
      id === g.controlledId ||
      ultimateParent(graph, id) == null ||
      f.book.failed != null ||
      p.book.failed != null ||
      f.history.length < 13
    )
      continue;
    const full = votingRatio(stocks[id], parent) === 1;
    const profit = f.history.slice(-13).reduce((n, a) => n + a.profit, 0);
    const cash = f.book.balance[A.Cash],
      free =
        p.book.balance[A.Cash] +
        p.book.balance[A.Payable] -
        Math.max(500, p.book.balance[A.Plant] / 2);
    const cautious = p.ceo.strategy === "堅実経営",
      b = f.business!;
    const info = (text: string) =>
      notice(
        g,
        [parent, id],
        title(g, parent) + "・" + title(g, id) + " " + text,
      );
    const cost = stocks[id].holders[parent].cost;
    const link = e.trades.find(
      (t) => t.from === title(g, id) && t.to === title(g, parent),
    );
    if (
      full &&
      cautious &&
      profit < 0 &&
      free > 0 &&
      !link &&
      !staff[id].length &&
      !b.units.length &&
      !e.contracts.some(
        (d) => live(d) && (d.buyer === id || d.seller === id),
      ) &&
      cash > cost
    ) {
      reorganize(
        g,
        {
          kind: "absorb",
          source: id,
          selected: [],
          mode: "autonomous",
          capital: 0,
          name: "",
          placement: {},
        },
        {},
        parent,
      );
      continue;
    }
    if (
      profit < 0 &&
      f.history.slice(-13).every((r) => r.profit <= 0) &&
      g.week - (f.ceo.tenure?.from ?? 0) >= 52
    ) {
      const candidate = staff[id]
        .filter(
          (i) =>
            !b.units.some((u) => u.ids.includes(i)) && !e.profiles[i].founder,
        )
        .sort((a, b) => e.profiles[b].management - e.profiles[a].management)[0];
      if (candidate != null && e.profiles[candidate].management >= 80) {
        appoint(g, id, candidate);
        info(f.ceo.name + " が代表就任");
        continue;
      }
    }
    if (link && profit > 0) {
      const sale = b.units
        .flatMap((u) => (u.ids.length ? lines(u.task) : []))
        .find(
          (t) =>
            !t.buy &&
            t.company === parent &&
            t.item === link.item &&
            !t.contractId,
        );
      const buy = p
        .business!.units.flatMap((u) => (u.ids.length ? lines(u.task) : []))
        .find(
          (t) =>
            t.buy && t.item === link.item && t.company === id && !t.contractId,
        );
      const price = Math.round(e.markets[link.item]?.average ?? 0);
      if (
        sale &&
        buy &&
        price > 0 &&
        price <= 99999 &&
        link.qty > 0 &&
        free > price * link.qty &&
        !e.contracts.some(
          (d) =>
            live(d) &&
            d.buyer === parent &&
            d.seller === id &&
            d.item === link.item,
        )
      ) {
        internalDeal(
          g,
          id,
          parent,
          sale,
          link.item,
          price,
          Math.min(sale.count, buy.count, link.qty),
          13,
        );
        info("市場価格で内部契約を提案");
        continue;
      }
    }
    if (!full) continue;
    const debt =
      g.group?.loans.find((l) => l.to === id && l.from === parent)?.amount ?? 0;
    if (debt && cash > debt + 500 && profit > 0) {
      finance(g, parent, id, "repay", debt);
      info("貸付金を返済");
    } else if (
      link &&
      !debt &&
      cash < 250 &&
      free > 1000 &&
      profit > cost * 0.01
    ) {
      const action = cautious ? "loan" : "fund";
      finance(g, parent, id, action, 200);
      info(action === "loan" ? "運転資金を貸付" : "成長投資を追加出資");
    }
  }
}
