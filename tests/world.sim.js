import { yen } from "../src/engine/stocks.ts";
import { cohort } from "./cohort.js";
import { simulationOptions, simulationReport } from "./support/sim-options.js";
import { workforce } from "./workforce.js";
import assert from "node:assert/strict";
import { seedWorld, startWorld, field } from "../src/engine/catalog.ts";
import { advance } from "../src/engine/index.ts";
import { A, carrying, statements } from "../src/engine/accounting.ts";
import { indexFor } from "../src/engine/indexes.ts";
import { encode, decode } from "../src/storage/cloud.ts";

function audit(g, context) {
  const booked = new Set();
  const traded = new Map();
  for (const t of g.economy.trades)
    if (t.week === g.week - 1) {
      assert.ok(
        t.amount > 0 && Number.isInteger(t.qty) && t.qty > 0 && t.from !== t.to,
      );
      if (t.credit) {
        const a = traded.get(t.from) ?? [0, 0];
        a[0] += t.amount;
        traded.set(t.from, a);
        const b = traded.get(t.to) ?? [0, 0];
        b[1] += t.amount;
        traded.set(t.to, b);
      }
    }
  for (const [id, f] of g.economy.firms.entries()) {
    context.company = id;
    context.companyName = g.companies[id]?.name;
    const b = f.book,
      inv = Object.values(f.business.inventory);
    assert.equal(
      b.balance.reduce((n, v) => n + v, 0),
      0,
    );
    assert.equal(
      b.balance[A.Inventory],
      inv.reduce((n, p) => n + carrying(p), 0),
    );
    assert.ok(b.balance[A.Cash] >= 0);
    assert.equal(
      b.balance[A.Plant],
      b.equipment.reduce((n, [v]) => n + v, 0),
    );
    for (const [v, left, s] of b.equipment)
      assert.ok(v >= 0 && left >= 0 && s.used <= s.capacity);
    assert.ok(b.equipment.length <= Math.max(1, f.business.units.length) * 3);
    for (const [item, p] of Object.entries(f.business.inventory)) {
      context.item = item;
      assert.ok(Number.isInteger(p.qty ?? 0) && (p.qty ?? 0) >= 0);
      assert.ok(
        (p.origins ?? []).reduce((s, l) => s + l.qty, 0) <= (p.qty ?? 0),
      );
      if (p.batches) {
        assert.ok(p.own);
        assert.equal(
          p.batches.reduce((s, l) => s + l.qty, 0),
          p.qty ?? 0,
        );
        assert.ok(
          p.batches.every(
            (l) =>
              Number.isSafeInteger(l.qty) &&
              l.qty > 0 &&
              Number.isFinite(l.revision.quality),
          ),
        );
      }
      assert.ok(
        (p.origins ?? []).every(
          (l) =>
            Number.isSafeInteger(l.qty) &&
            l.qty > 0 &&
            (!l.revision || Number.isFinite(l.revision.quality)),
        ),
      );
    }

    delete context.item;
    const [ar, ap] = traded.get(g.companies[id].name) ?? [0, 0];
    assert.equal(b.balance[A.Receivable], ar);
    assert.equal(-b.balance[A.Payable] || 0, ap);
    for (const u of f.business.units) {
      assert.ok(
        !u.task || (u.role === u.task.role && u.ids.length && !u.vacancy),
      );
      for (const person of u.ids) {
        assert.equal(g.economy.profiles[person].employer, id);
        assert.ok(g.economy.profiles[person].executive == null);
        assert.ok(!booked.has(person));
        booked.add(person);
      }
    }
  }
  delete context.company;
  delete context.companyName;
}

function markets(g) {
  const sellers = indexFor(g).sellers;
  const finals = g.items.flatMap((x, id) =>
    x.mat ? [] : [sellers[id].length],
  );
  return {
    empty: finals.filter((n) => n === 0).length,
    sole: finals.filter((n) => n === 1).length,
    max: Math.max(...finals),
    active: g.economy.markets.filter((m) => m.products.some((p) => p.sold))
      .length,
  };
}
// Primary bottleneck on the final week, using actual production and listing evidence.
function bottlenecks(g) {
  const reasons = {};
  for (const [id, m] of g.economy.markets.entries()) {
    if (g.items[id].mat || m.products.some((p) => p.sold > 0)) continue;
    const firms = indexFor(g)
      .sellers[id].map((j) => g.economy.firms[j])
      .filter((f) => f.products.includes(id));
    const rows = firms.map(
      (f) => f.business.management?.observations?.at(-1)?.lines[id],
    );
    const reason = m.supply
      ? "価格・競争"
      : !firms.length
        ? "供給企業不在"
        : !rows.some((r) => r?.capacity)
          ? "生産欠員"
          : rows.some((r) => r?.funds)
            ? "資金不足"
            : rows.some((r) => r?.material) &&
                !rows.some((r) => r?.stock || r?.made)
              ? "素材不足"
              : !rows.some((r) => r?.slots || r?.salesPoints)
                ? "販売担当・商談不足"
                : "小売販路・配分";
    reasons[reason] = (reasons[reason] ?? 0) + 1;
  }
  return reasons;
}
const options = simulationOptions("world");
const report = simulationReport(options);
let context = {};
const thinMarkets = [];
try {
  for (const companies of options.companies) {
    for (const seed of options.seeds) {
      context = { companies, seed, phase: "generation", week: null };
      const start = performance.now();
      const seeded = seedWorld("検証", seed, "test", { companies });
      const layout = markets(seeded);
      const g = startWorld(seeded);
      const initial = markets(g);
      const initialSurviving = g.economy.firms
        .slice(0, companies)
        .filter((f) => f.book.failed == null).length;
      const generated = Math.round(performance.now() - start);
      assert.equal(
        g.items.length,
        companies === 500 ? 150 : companies === 300 ? 100 : 56,
      );
      if (companies >= 300) {
        assert.ok(layout.empty && layout.sole && layout.max >= 4);
        audit(g, context);
        // The pre-simulation is real economic history: natural failures are
        // permitted, but at least 99% of the original firms must survive.
        assert.ok(initialSurviving >= Math.ceil(companies * 0.99),
          "ゲーム開始時の初期企業生存率99%以上");
      }
      const weeks = options.weeks ?? (companies === 500 ? 260 : 104);
      const recent = new Map();
      const network = {
        repeat: 0,
        returning: 0,
        fresh: 0,
        blocked: 0,
        lines: 0,
      };
      const first = new Map();
      let fills = 0;
      let advanceMs = 0, worstMs = 0;
      const started = performance.now();
      for (let i = 0; i < weeks; i++) {
        Object.assign(context, { phase: "weekly audit", week: g.week });
        const tick = performance.now();
        advance(g);
        const elapsed = performance.now() - tick;
        advanceMs += elapsed;
        worstMs = Math.max(worstMs, elapsed);
        fills += g.economy.auction.fills;
        audit(g, context);
        for (const f of g.economy.firms.slice(companies))
          if (!first.has(f) && f.history.at(-1)?.sales > 0)
            first.set(f, g.week - f.foundedWeek);
        const now = new Set();
        for (const t of g.economy.trades)
          if (t.week === g.week - 1 && t.qty && !t.contractId)
            now.add(JSON.stringify([t.from, t.to, t.item]));
        for (const [key, history] of recent) {
          if (history.length >= 3 && history.at(-1) === i - 1) {
            network.repeat++;
            if (now.has(key)) network.returning++;
          }
          if (!now.has(key) && history[0] <= i - 13) history.shift();
          if (!history.length) recent.delete(key);
        }
        for (const key of now) {
          if (!recent.has(key)) {
            recent.set(key, []);
            network.fresh++;
          }
          const history = recent.get(key);
          if (history[0] <= i - 13) history.shift();
          history.push(i);
        }
        for (const f of g.economy.firms) {
          const obs = f.business.management?.observations?.at(-1);
          if (f.book.failed != null || !obs) continue;
          for (const line of Object.values(obs.lines)) {
            network.lines++;
            if (line.salesBlocked || line.buyBlocked) network.blocked++;
          }
        }
      }
      context.phase = "summary";
      const average = Math.round((performance.now() - started) / weeks);
      const firms = g.economy.firms;
      for (const f of firms) statements(f.book, 13);
      const events = firms.flatMap((f) => f.business.management?.events ?? []);
      const count = (text) =>
        events.filter((a) => a.text.includes(text)).length;
      const prices = g.economy.exchange
        .filter((x, i) => x.listed && g.economy.firms[i]?.book.failed == null)
        .map((x) => yen(x))
        .sort((a, b) => a - b);
      const industry = {};
      for (const f of firms) {
        const observations = f.business.management?.observations ?? [];
        for (const row of observations) {
          if (row.week < g.week - 13) continue;
          for (const [id, line] of Object.entries(row.lines)) {
            const item = f.business.inventory[id] ?? g.items[id];
            const key = item ? field(item) : "分類外";
            const totals = (industry[key] ??= {
              revenue: 0,
              gross: 0,
              made: 0,
              sold: 0,
            });
            for (const metric of Object.keys(totals))
              totals[metric] += line[metric];
          }
        }
      }
      const result = {
        industry,
        surviving: firms
          .slice(0, companies)
          .filter((f) => f.book.failed == null).length,
        sold: g.economy.markets.reduce(
          (n, m) => n + m.products.reduce((s, p) => s + p.sold, 0),
          0,
        ),
        materials: g.economy.markets
          .filter((m) => m.material)
          .reduce(
            (a, m) => ({
              demand: a.demand + m.demand,
              supply: a.supply + m.supply,
              unmet: a.unmet + m.material.unmet,
            }),
            { demand: 0, supply: 0, unmet: 0 },
          ),
        stocks: {
          fills,
          listed: prices.length,
          priceYen: [0, 0.1, 0.5, 0.9, 1].map(
            (p) => prices[Math.floor(p * (prices.length - 1))],
          ),
          ipo: g.economy.exchange
            .flatMap((x) => x.capitalHistory ?? [])
            .filter((r) => r.week >= g.week - weeks && r.text.startsWith("IPO"))
            .length,
        },
        companies,
        seed,
        weeks,
        network,
        ...workforce(g),
        bottlenecks: bottlenecks(g),
        sellerDeals: g.economy.contracts.filter(
          (d) => d.status === "active" && d.owner === d.seller,
        ).length,
        volume: g.economy.trades
          .filter((t) => t.week >= g.week - 13)
          .reduce((n, t) => n + t.qty, 0),
        contracted: g.economy.trades
          .filter((t) => t.week >= g.week - 13 && t.contractId)
          .reduce((n, t) => n + t.qty, 0),
        initial,
        initialSurviving,
        final: markets(g),
        generated,
        average,
        advanceAverageMs: Math.round(advanceMs / weeks),
        advanceWorstMs: Math.round(worstMs),
        maxStaff: Math.max(...indexFor(g).staff.map(s => s.count)),
        maxAnnualSales: Math.max(...firms.map(f => f.book.failed == null
          ? f.history.slice(-52).reduce((sum, h) => sum + h.sales, 0) : 0)),
        founded: firms.length - companies,
        cohort: cohort(g, companies, first),
        closed: firms.filter((f) => f.book.closed).length,
        failed: firms.filter(
          (f) =>
            f.book.failed != null && !f.book.closed && !f.business.absorbed,
        ).length,
        entries: count("市場に参入"),
        exits: count("市場から撤退"),
        policy: count("経営方針"),
        investments: count("増設"),
        growth: count("へ成長"),
        demand: g.economy.markets.reduce((n, m) => n + m.demand, 0),
        supply: g.economy.markets.reduce((n, m) => n + m.supply, 0),
        contracts: g.economy.contracts.filter((d) => d.status === "active")
          .length,
        cash: firms.reduce((n, f) => n + f.book.balance[A.Cash], 0),
      };
      report.row(result);
      if (!options.verbose)
        console.log(
          `${companies}社 seed=${seed} ${weeks}週: 販売市場=${result.final.active}, 倒産=${result.failed}, 人員=${result.staff}, 欠員=${result.vacancies}, ${average}ms/週`,
        );
      if (companies === 500 && options.mode === "full") {
        for (const key of [
          "founded",
          "failed",
          "entries",
          "exits",
          "policy",
          "investments",
          "growth",
        ])
          assert.ok(result[key] > 0, key);
        if (result.final.active < 75)
          thinMarkets.push({ seed, active: result.final.active });
      }
      if (companies === 500) {
        context.phase = "save roundtrip";
        const encoding = performance.now();
        const saved = await encode(g);
        result.encodeMs = Math.round(performance.now() - encoding);
        result.gzipBytes = Buffer.from(saved.gzip,"base64").length;
        const decoding = performance.now();
        const loaded = await decode({ state: saved, revision: 1 });
        result.decodeMs = Math.round(performance.now() - decoding);
        advance(g);
        advance(loaded);
        assert.equal(loaded.seed, g.seed);
        assert.deepEqual(loaded.economy.exchange, g.economy.exchange);
        assert.deepEqual(workforce(loaded), workforce(g));
        assert.deepEqual(loaded.economy.markets, g.economy.markets);
        assert.deepEqual(
          loaded.economy.firms.map((f) => f.book.balance),
          g.economy.firms.map((f) => f.book.balance),
        );
        result.saveBytes = saved.gzip.length;
        // The row is persisted again at finish, including the save measurement.
        if (options.verbose)
          console.log("gzip/base64 bytes", saved.gzip.length);
      }
    }
  }
  if (options.mode === "full") {
    context = { phase: "full market gate", companies: 500 };
    assert.deepEqual(thinMarkets, [], "販売実績のある市場が75未満");
  }
  report.finish();
} catch (error) {
  report.fail(error, context);
}
