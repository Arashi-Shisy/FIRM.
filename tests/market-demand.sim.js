// Read-only diagnostic over real weekly transactions, not a pass/fail target.
// Run the same seed and duration on both sides of a balance change.
import { parseArgs } from "node:util";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { world, advance } from "../src/engine/index.ts";
import {
  consumerMarketMetrics,
  variationCoefficient,
} from "../src/engine/marketDiagnostics.ts";

const { values } = parseArgs({
  options: {
    companies: { type: "string", default: "500" },
    weeks: { type: "string", default: "52" },
    seeds: { type: "string", default: "42,7,2026" },
    output: { type: "string", default: "test-results/market-demand.json" },
  },
});
const companies = Number(values.companies),
  weeks = Number(values.weeks);
const seeds = values.seeds.split(",").map(Number);
if (
  ![20, 300, 500].includes(companies) ||
  !Number.isInteger(weeks) ||
  weeks < 1 ||
  weeks > 1040 ||
  seeds.some((s) => !Number.isInteger(s) || s < 0 || s > 0xffffffff)
)
  throw Error("Specify 20/300/500 companies, 1..1040 weeks, and uint32 seeds.");

function snapshot(g) {
  return g.items.flatMap((item, id) =>
    item.mat || item.own || !g.economy.markets[id]
      ? []
      : [
          {
            id,
            name: item.name,
            ...consumerMarketMetrics(g.economy.markets[id]),
          },
        ],
  );
}
const ratio = (n, d) => (d > 0 ? n / d : null);
function aggregate(rows) {
  const sum = (key) => rows.reduce((n, x) => n + x[key], 0);
  return {
    categories: rows.length,
    shortage: rows.filter((x) => x.demand > x.supply).length,
    surplus: rows.filter((x) => x.demand < x.supply).length,
    equal: rows.filter((x) => x.demand === x.supply).length,
    noSupply: rows.filter((x) => x.supply === 0).length,
    singleStore: rows.filter((x) => x.sellers === 1).length,
    multipleStores: rows.filter((x) => x.sellers > 1).length,
    soldOut: rows.filter((x) => x.supply > 0 && x.sold === x.supply).length,
    deferred: rows.filter((x) => x.overlappingUnpurchased > 0).length,
    supplyRatio: ratio(sum("supply"), sum("demand")),
    sellThrough: ratio(sum("sold"), sum("supply")),
    demand: sum("demand"),
    supply: sum("supply"),
    sold: sum("sold"),
    revenue: sum("revenue"),
    unmetFromShortage: sum("unavailable"),
    overlappingUnpurchased: sum("overlappingUnpurchased"),
    unsold: sum("unsold"),
  };
}
function period(samples) {
  const ids = new Map();
  for (const rows of samples)
    for (const row of rows) {
      const group = ids.get(row.id) ?? [];
      group.push(row);
      ids.set(row.id, group);
    }
  const details = [...ids.values()].map((rows) => {
    const sums = {};
    for (const key of [
      "demand",
      "supply",
      "sold",
      "revenue",
      "unavailable",
      "overlappingUnpurchased",
      "unsold",
    ])
      sums[key] = rows.reduce((n, x) => n + x[key], 0);
    return {
      id: rows[0].id,
      name: rows[0].name,
      ...sums,
      supplyRatio: ratio(sums.supply, sums.demand),
      sellThrough: ratio(sums.sold, sums.supply),
      demandCV: variationCoefficient(rows.map((x) => x.demand)),
      soldCV: variationCoefficient(rows.map((x) => x.sold)),
      revenueCV: variationCoefficient(rows.map((x) => x.revenue)),
      weeksWithSupply: rows.filter((x) => x.supply > 0).length,
      soldOutWeeks: rows.filter((x) => x.supply > 0 && x.sold === x.supply)
        .length,
      weeksWithMultipleStores: rows.filter((x) => x.sellers > 1).length,
      last: rows.at(-1),
    };
  });
  return {
    weeks: samples.length,
    shortage: details.filter((x) => x.demand > x.supply).length,
    surplus: details.filter((x) => x.demand < x.supply).length,
    noSupply: details.filter((x) => !x.supply).length,
    supplyRatio: ratio(
      details.reduce((n, x) => n + x.supply, 0),
      details.reduce((n, x) => n + x.demand, 0),
    ),
    constantPositiveSales: details.filter((x) => x.sold > 0 && x.soldCV === 0)
      .length,
    variablePositiveSales: details.filter((x) => x.sold > 0 && x.soldCV > 0)
      .length,
    details,
  };
}

const report = { companies, weeks, seeds, cases: [] };
for (const seed of seeds) {
  const start = performance.now();
  const g = world("市場診断", seed, "diagnostic", { companies });
  const initial = snapshot(g),
    generationMs = Math.round(performance.now() - start);
  const rows = [],
    annual = [];
  const advanceStart = performance.now();
  for (let i = 0; i < weeks; i++) {
    advance(g);
    rows.push(snapshot(g));
    if ((i + 1) % 52 === 0 || i + 1 === weeks) {
      annual.push({ week: g.week - 1, ...period(rows.splice(0)) });
    }
  }
  const result = {
    seed,
    generationMs,
    weekMs: Math.round((performance.now() - advanceStart) / weeks),
    initial: aggregate(initial),
    initialDetails: initial,
    final: aggregate(snapshot(g)),
    annual,
  };
  report.cases.push(result);
  mkdirSync(dirname(values.output), { recursive: true });
  writeFileSync(values.output, JSON.stringify(report, null, 2) + "\n", "utf8");
  const { details, ...last } = annual.at(-1);
  console.log(
    JSON.stringify({
      seed,
      generationMs,
      weekMs: result.weekMs,
      initial: result.initial,
      final: result.final,
      lastPeriod: last,
    }),
  );
}
