import {
  applicantProductFit,
  viewerCompany,
  recruiterAbility,
} from "../src/engine/personnelKnowledge.ts";
import { productCategory } from "../src/engine/productAffinity.ts";
import { minimum } from "../src/engine/careers.ts";
import { simulationOptions, simulationReport } from "./support/sim-options.js";
import assert from "node:assert/strict";
import { world, advance, apply, restore } from "../src/engine/index.ts";
import { offers } from "../src/engine/partners.ts";
import { A } from "../src/engine/accounting.ts";
import { holdings } from "../src/engine/facilities.ts";

import { tradeViews } from "../src/engine/portfolio.ts";
import { seeking } from "../src/engine/recruitment.ts";
import { materials } from "../src/engine/catalog.ts";
function simulate(
  initial,
  mode,
  volume,
  market,
  mixed = false,
  weeks = 52,
  context = {},
) {
  let g = restore(initial);
  const bulk = g.worldSize === 500;
  const start = g.cash,
    lines = Math.ceil(volume / 8);
  let inventorySum = 0,
    weeksRun = 0,
    costOfSales = 0;
  let quantity = 0,
    peak = 0;
  let fixedTargetCandidates = null;
  let replacements = 0;
  const lostWork = new Map();
  function stores(item) {
    for (let i = 0; i < lines; i++)
      team(3, { name: "店舗" + i, list: [item], rate: 125 });
  }
  function team(role, task, terms) {
    // The now observable career history is part of a realistic manufacturing
    // strategy. Use the same fixed salary ceiling and headcount as before.
    // Small-world controls keep their original base-skill shortlist.
    const category = bulk
      ? productCategory(g.items[task.item ?? task.list?.[0]])
      : undefined;
    const company = viewerCompany(g),
      hr = recruiterAbility(g, company);
    const id = g.people
      .slice(0, bulk ? g.people.length : 48)
      .map((p, i) => [i, p.skills[role]])
      .filter(([i]) =>
        bulk
          ? seeking(g, i) &&
            g.people[i].salary <= 14 &&
            minimum(g, i, role) <= 14
          : !g.people[i].hired && g.economy.profiles[i].employer == null,
      )
      .slice(0, bulk ? g.people.length : 48)
      .map(([i, base]) => [
        i,
        bulk ? applicantProductFit(g, company, i, role, [category], hr) : base,
      ])
      .sort((a, b) => b[1] - a[1])[0][0];
    g = apply(g, { type: "hire", id, job: role, salary: bulk ? 14 : 8 });
    const index = g.units.length;
    g = apply(g, { type: "team", role, name: "担当" + index, ids: [id] });
    g = apply(g, {
      type: "assign",
      index,
      terms,
      task: { role, label: "担当" + index, ...task },
      ...([1, 3].includes(role) ? { install: "small" } : {}),
    });
  }
  function sales(item, buy, limit = volume) {
    const quotes = offers(g, item, buy, 90, limit);
    // Observe the previous fixed-target criterion separately: it assumes
    // that a ready buyer already has an uncommitted desk targeting 16.
    if (bulk && !buy)
      fixedTargetCandidates = quotes.filter(
        (q) =>
          q.accepted &&
          tradeViews(g.economy.firms[q.company].business.units).some(
            (u) =>
              u.ids.length &&
              u.task?.role === 6 &&
              u.task.item === market &&
              !u.task.contractId &&
              u.task.count >= limit,
          ),
      ).length;
    const options = quotes
      .filter((q) => {
        if (!q.accepted || !bulk) return q.accepted;
        if (buy) return q.staffing.candidates > 0;
        return (
          q.staffing.contractCandidates > 0 && q.staffing.maxContractTarget > 0
        );
      })
      .sort((a, b) =>
        !buy && bulk
          ? Math.min(limit, b.staffing.maxContractTarget) -
              Math.min(limit, a.staffing.maxContractTarget) ||
            b.capacity - a.capacity
          : b.capacity - a.capacity,
      );
    const q =
      !buy && bulk
        ? options[0]
        : (options.find((o) => o.capacity >= limit) ?? options[0]);
    if (!q) throw Error("取引候補なし");
    const backups = options
      .filter((o) => o.company !== q.company)
      .slice(0, 2)
      .map((o) => o.company);
    const committed = Math.max(1, Math.floor(limit * 0.6));
    team(
      buy ? 6 : 2,
      {
        item,
        buy,
        company: q.company,
        backups,
        count: buy && !mixed ? committed : limit,
        credit: true,
      },
      buy
        ? { price: q.price + 1, count: committed, term: 52 }
        : bulk
          ? { price: q.price - 1, term: 52 }
          : mixed && q.capacity
            ? {
                price: Math.max(1, q.price - 1),
                count: Math.min(q.capacity, committed),
                term: 52,
              }
            : undefined,
    );
    if (!mixed && buy && limit > committed)
      team(6, {
        item,
        buy,
        company: backups[0] ?? q.company,
        backups: [...backups.slice(1), q.company].filter(
          (id) => id !== (backups[0] ?? q.company),
        ),
        count: limit - committed,
        credit: true,
      });
  }
  const integrated = mode === "垂直統合",
    factory = mode === "専業メーカー";
  if (factory || integrated)
    team(0, { item: market, name: "試作機", effort: 1, focus: 1 });
  else {
    sales(market, true);
    if (mode === "商社・卸売") sales(market, false);
    else stores(market);
  }
  let shortage = 0,
    requested = 0;
  let capital = 0,
    low = g.cash,
    invested = 0,
    used = 0,
    capacity = 0,
    payback = null;
  for (let week = 1; week <= weeks && !g.book?.failed; week++) {
    context.week = week;
    // Standard-world viability permits responding to actual attrition only.
    // The original team count, wage ceiling, facilities, contracts and
    // trading plan stay fixed. Small-world fixed control cases are unchanged.
    if (bulk) for (const [index, u] of g.units.entries()) {
      const task = u.vacancy ?? lostWork.get(index);
      if (u.ids.length || !task) continue;
      const role = u.role;
      const category = productCategory(g.items[task.item ?? task.list?.[0]]);
      const company = viewerCompany(g), hr = recruiterAbility(g, company);
      const candidates = g.people.flatMap((person, id) =>
        seeking(g, id) && person.salary <= 14 && minimum(g, id, role) <= 14 ? [id] : []);
      candidates.sort((a, b) =>
        applicantProductFit(g, company, b, role, [category], hr) -
        applicantProductFit(g, company, a, role, [category], hr));
      const id = candidates[0];
      if (id == null) continue;
      const count = g.people.filter(p => p.hired).length;
      const plants = g.book.balance[A.Plant];
      g = apply(g, { type: "hire", id, job: role, salary: 14 });
      g = apply(g, { type: "person", id, action: "異動", value: index });
      if (!g.units[index].task && lostWork.has(index))
        g = apply(g, { type: "assign", index, task });
      assert.equal(g.people.filter(p => p.hired).length, count + 1);
      assert.equal(g.units[index].ids.length, 1);
      assert.equal(g.book.balance[A.Plant], plants);
      lostWork.delete(index);
      replacements++;
    }
    if (g.units[0].task?.done) {
      const item = g.items.length - 1;
      g = apply(g, { type: "release", index: 0 });
      for (const { id, count } of materials(g.items[item]))
        if (integrated) {
          for (let i = 0; i < Math.ceil((count * volume) / 8); i++)
            team(1, { item: id, target: 8, stock: volume * count });
        } else sales(id, true, count * volume);
      for (let i = 0; i < lines; i++)
        team(1, { item, target: volume, stock: volume + 1 });
      if (factory) sales(item, false);
      else stores(item);
    }
    // Keep the original partners. Respond once to a counter or a rejected bid.
    for (const [index, u] of g.units.entries()) {
      const t = u.task;
      if (!t?.contractId) continue;
      const d = g.economy.contracts.find((x) => x.id === t.contractId);
      if (d.status === "counter")
        g = apply(g, { type: "respond", id: d.id, action: "accept" });
      if (d.status === "rejected") {
        g = apply(g, { type: "respond", id: d.id, action: "close" });
        const { contractId, ...task } = t;
        g = apply(g, { type: "assign", index, task });
      }
    }
    invested += g.book?.delta[A.Plant] ?? 0;
    low = Math.min(low, g.cash);
    const operating = bulk
      ? g.units.flatMap((u, index) =>
          u.ids.length && u.task && (u.role === 1 || u.role === 3)
            ? [[index, structuredClone(u.task)]]
            : [])
      : [];
    advance(g);
    // Production/retail tasks reset on their last employee's departure.
    // Save only the prior real assignment, never create new capacity.
    for (const [index, task] of operating)
      if (!g.units[index].ids.length) lostWork.set(index, task);
    const b = g.book.balance;
    inventorySum += b[A.Inventory];
    weeksRun++;
    costOfSales += g.book.weeks.at(-1)[A.Cost];
    capital = Math.max(
      capital,
      -b[A.Capital] - b[A.Retained] - b[A.Loan] - b[A.Cash],
    );
    assert.equal(
      b.reduce((n, v) => n + v, 0),
      0,
    );
    if (
      g.units.some(
        (u) => u.task?.role === 3 || (u.task?.role === 2 && !u.task.buy),
      )
    ) {
      requested += volume;
      const sold = g.items.reduce(
        (n, x) => n + (!x.mat ? (x.weekly?.sold ?? 0) : 0),
        0,
      );
      const end = g.items.reduce((n, x) => n + (!x.mat ? (x.qty ?? 0) : 0), 0);
      quantity += sold;
      peak = Math.max(peak, sold);
      shortage += Math.max(0, volume - sold - end);
    }
    low = Math.min(low, g.cash);
    for (const a of holdings(g.book).values()) {
      capacity += a.capacity;
      used += a.used;
    }
    if (invested && g.cash >= start && payback == null) payback = week;
  }
  const net = g.history.reduce((n, x) => n + x.net, 0),
    salesTotal = g.history.reduce((n, x) => n + x.sales, 0);
  const deals = g.economy.contracts.filter((d) => d.owner === g.controlledId);
  const due = deals.reduce((n, d) => n + d.due, 0),
    done = deals.reduce((n, d) => n + d.delivered, 0);
  return {
    ...(bulk ? { fixedTargetCandidates, replacements } : {}),
    contracts: deals
      .filter((d) => d.seller === g.controlledId)
      .map((d) => ({ count: d.count, delivered: d.delivered, due: d.due })),
    capital,
    mode,
    market,
    quantity,
    peak,
    inventory: g.book.balance[A.Inventory],
    turnover: inventorySum ? (costOfSales * weeksRun) / inventorySum : null,
    salesTotal,
    wages: g.history.reduce((n, r) => n + r.wages, 0),
    shortage,
    requested,
    shortageRate: requested ? shortage / requested : null,
    fulfillment: due ? done / due : null,
    due,
    done,
    net,
    margin: salesTotal ? +((net / salesTotal) * 100).toFixed(1) : null,
    low,
    cash: g.cash,
    utilization: capacity ? +((used / capacity) * 100).toFixed(1) : null,
    invested,
    payback,
    survived: !g.book.failed,
  };
}
const options = simulationOptions("strategies");
const report = simulationReport(options);
let context = {};
const results = [];
const weeks = options.weeks ?? 52;
try {
  if (options.companies.includes(20))
    for (const seed of options.seeds) {
      context = { seed, companies: 20, phase: "generation" };
      const initial = world("戦略比較", seed, "fixed", { companies: 20 });
      assert.equal(initial.cash, 1000);
      for (const market of options.markets)
        for (const scale of [false, true])
          for (const mode of [
            "専業メーカー",
            "商社・卸売",
            "小売専業",
            "垂直統合",
          ]) {
            Object.assign(context, {
              market,
              mode,
              scale,
              week: null,
              phase: "strategy",
            });
            const outlet = offers(initial, market, false, 90, 20)
              .filter((q) => q.accepted)
              .sort((a, b) => b.capacity - a.capacity)
              .slice(0, 3)
              .reduce((n, q) => n + q.capacity, 0);
            const volume = scale
              ? mode === "垂直統合"
                ? 10
                : mode === "小売専業"
                  ? 16
                  : Math.max(7, Math.min(16, outlet))
              : 7;
            // Keep the original split-desk expansion as a control for the same seed and volume.
            if (scale) {
              context.control = true;
              const control = simulate(
                initial,
                mode,
                volume,
                market,
                false,
                weeks,
                context,
              );
              report.row({
                seed,
                companies: 20,
                scale,
                volume,
                control: true,
                ...control,
              });
            }
            context.control = false;
            const row = {
              seed,
              companies: 20,
              scale,
              volume,
              ...simulate(initial, mode, volume, market, scale, weeks, context),
            };
            results.push(row);
            report.row(row);
          }
    }
  if (options.mode === "full")
    for (const mode of new Set(results.map((r) => r.mode))) {
      context = { phase: "full strategy gate", companies: 20, mode };
      assert.ok(
        results.some((r) => r.mode === mode && r.survived && r.net > 0),
        mode,
      );
    }

  // Natural-market viability: keep 16 as the production/sales goal, accept
  // the buyer's genuine counteroffer and preserve the original desk criterion
  // in the log. Exact 16-unit contract fulfilment is tested independently
  // by large-contract.test.js, where real demand is known in advance.
  if (options.companies.includes(500)) {
    const seed = options.mode === "full" ? 42 : options.seeds[0];
    context = { seed, companies: 500, phase: "large generation" };
    const large = world("実需", seed, "fixed", { companies: 500 });
    for (const market of options.largeMarkets) {
      Object.assign(context, {
        phase: "large strategy",
        market,
        mode: "専業メーカー",
        week: null,
      });
      const row = simulate(
        large,
        "専業メーカー",
        16,
        market,
        false,
        weeks,
        context,
      );
      report.row({
        seed,
        companies: 500,
        volume: 16,
        ...row,
        fixed16ContractMet: row.contracts.some(
          (d) => d.count === 16 && d.delivered > 0,
        ),
      });
      if (options.mode === "full") {
        assert.ok(row.contracts.some((d) => d.count > 0 && d.delivered > 0));
        assert.ok(row.survived && row.net > 0);
        assert.ok(row.peak >= 16, "実市場の週販16個到達");
        assert.ok(row.quantity > 0);
      }
    }
  }
  if (!options.verbose) {
    for (const companies of options.companies) {
      const group = report.results.filter(
        (r) => r.companies === companies && !r.control,
      );
      for (const mode of new Set(group.map((r) => r.mode))) {
        const rows = group.filter((r) => r.mode === mode);
        console.log(
          `${companies}社 ${mode}: 黒字・存続 ${rows.filter((r) => r.survived && r.net > 0).length}/${rows.length}`,
        );
      }
    }
  }
  report.finish();
} catch (error) {
  report.fail(error, context);
}
