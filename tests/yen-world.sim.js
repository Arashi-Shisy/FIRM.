import assert from "node:assert/strict";
import { seedYenScenario } from "../src/engine/yenSeed.ts";
import { advanceYenSettlementWeek } from "../src/engine/yenSettlementWeek.ts";
import { auditYenCheckpoint } from "../src/engine/yenCheckpoint.ts";
import {
  encodeYenCheckpoint,
  decodeYenCheckpoint,
} from "../src/storage/yenCheckpoint.ts";
import { sumMoney } from "../src/engine/money.ts";
const mature=process.argv.includes("--mature");
const mass=mature||process.argv.includes("--mass");
const seed = Number(process.argv[2] ?? 42),
  weeks = Number(process.argv[3] ?? 260);
assert.ok(Number.isSafeInteger(weeks) && weeks > 0);
let g = seedYenScenario(seed,mass?{population:100_000_000,...(mature?{mature:true}:{})}:undefined),
  total = 0,
  worst = 0;
const strategies = g.economy.firms.map((f) => {
  const units = f.business.units;
  const makes = units.some((u) => u.role === 1);
  if (units.some((u) => u.role === 3)) return makes ? "integrated" : "retail";
  if (!makes)
    return units.some((u) => u.role === 2) ? "wholesale" : "unassigned";
  return units.some((u) => u.role === 1 && !g.items[u.task.item].mat)
    ? "maker"
    : "input";
});
let activeMarkets = 0;
function sample() {
  const firms = g.economy.firms,
    live = firms.filter((f) => f.book.failed == null);
  const sales = live.map((f) =>
    sumMoney(f.history.slice(-52).map((h) => h.sales)),
  );
  const headcount = live.map((f) =>
    f.business.units.reduce(
      (n, u) => n + u.ids.length + (u.fieldStaff?.count ?? 0),
      0,
    ),
  );
  const markets = g.economy.markets.filter((m) => !m.material);
  const sellers = markets.map(
    (m) =>
      new Set(
        m.products.filter((p) => p.sold).map((p) => p.maker.split(" / ")[0]),
      ).size,
  );
  const trades = g.economy.trades.filter(
    (t) => t.week === g.week - 1 && t.contractId,
  );
  activeMarkets = sellers.filter((n) => n > 0).length;
  const byStrategy = {};
  for (const [i, f] of firms.entries()) {
    const key = strategies[i] ?? "entrant";
    const row = (byStrategy[key] ??= {
      total: 0,
      live: 0,
      profitable: 0,
      sales: 0,
    });
    row.total++;
    if (f.book.failed != null) continue;
    row.live++;
    if (sumMoney(f.history.map((h) => h.profit)) > 0) row.profitable++;
    row.sales = sumMoney([row.sales, ...f.history.map((h) => h.sales)]);
  }
  console.log(
    JSON.stringify({
      seed,
      byStrategy,
      week: g.week - 1,
      live: live.length,
      failed: firms.length - live.length,
      entries: firms.length - 500,
      maxStaff: Math.max(...headcount),
      maxSales: Math.max(...sales),
      maxAssets: Math.max(...live.map((f) => f.assets)),
      positive: live.filter((f) => sumMoney(f.history.map((h) => h.profit)) > 0)
        .length,
      markets: activeMarkets,
      sole: sellers.filter((n) => n === 1).length,
      shortage: markets.filter((m) => m.demand > m.supply).length,
      excess: markets.filter((m) => m.demand < m.supply).length,
      ...(mature?{absoluteDemand:markets.reduce((n,m)=>n+m.demand,0),absoluteSupply:markets.reduce((n,m)=>n+m.supply,0),maxUnits:Math.max(...live.map(f=>f.business.units.length)),namedPersonnel:g.people.length,fieldPersonnel:live.reduce((n,f)=>n+f.business.units.reduce((m,u)=>m+(u.fieldStaff?.count??0),0),0)}:{}),
      deliveries: trades.length,
      contractAmount: sumMoney(trades.map((t) => t.amount)),
    }),
  );
}
sample();
for (let i = 1; i <= weeks; i++) {
  const t = performance.now();
  g = advanceYenSettlementWeek(g);
  const dt = performance.now() - t;
  total += dt;
  worst = Math.max(worst, dt);
  auditYenCheckpoint(g);
  if (i === 1 || i % 52 === 0 || i === weeks) sample();
}
const t = performance.now(),
  save = await encodeYenCheckpoint(g),
  s = performance.now();
const loaded = await decodeYenCheckpoint(save),
  end = performance.now();
const next = JSON.stringify(advanceYenSettlementWeek(g));
assert.ok(
  next === JSON.stringify(advanceYenSettlementWeek(loaded)),
  "円保存復元後の翌週が不一致",
);
console.log(
  JSON.stringify({
    seed,
    weeks,
    average: total / weeks,
    worst,
    gzip: Buffer.from(save.gzip, "base64").length,
    encode: s - t,
    decode: end - s,
    next: true,
    marketGate: activeMarkets >= 75,
  }),
);

// Short diagnostics also report the market count. A full run cannot pass
// on save parity alone when trade has stopped.
if (weeks >= 260) assert.ok(activeMarkets >= 75, "円世界の販売市場が75未満");
