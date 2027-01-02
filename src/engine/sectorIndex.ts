import type { Game } from "./types";
import {
  classifySegments,
  manufacturerOf,
  type Manufacturer,
} from "./companySegments";
import { indexPosition, requireLegacyIndexWorld } from "./stockIndex";
import {reweightYenSectorIndex,recordYenSectorIndex,type YenIndexMissing} from "./yenIndices";

export interface SectorIndexPoint {
  week: number;
  value: number;
  /** Previous-close constituents contributing this return; natural failures count as zero. */
  listed: number;
  series: number;
  terminal?: true;
}
export interface SectorSeries {
  missing?: YenIndexMissing;
  series: number;
  divisor?: number;
  points: SectorIndexPoint[];
}
export interface SectorIndex {
  moneyUnit?: "JPY";
  lastWeek: number;
  adopted: Partial<Record<Manufacturer, string>>;
  sectors: Record<string, SectorSeries>;
}
const idFor = (g: Game, key: Manufacturer) =>
  key === "home" ? g.companies.length : Number(key.slice(5));
function status(g: Game, key: Manufacturer) {
  const id = idFor(g, key),
    f = g.economy.firms[id],
    book = f?.book ?? (id === g.companies.length ? g.book : undefined);
  const p = indexPosition(g, id);
  const retired = !!book?.closed || !!f?.business?.absorbed;
  const failed = book?.failed != null && !retired;
  const cap = p.listed && p.qty > 0 && p.price > 0 ? p.price * p.qty : 0;
  return { cap, failed, retired, active: cap > 0 && !retired && !failed };
}
function capital(g: Game, members: SectorIndex["adopted"], field: string) {
  let cap = 0,
    listed = 0,
    failed = 0,
    total = 0;
  for (const [key, sector] of Object.entries(members)) {
    if (sector !== field) continue;
    total++;
    const p = status(g, key as Manufacturer);
    if (p.active) {
      cap += p.cap;
      listed++;
    } else if (p.failed) {
      failed++;
      listed++;
    }
  }
  return { cap, listed, failed, total };
}
function adoption(g: Game, week: number): SectorIndex["adopted"] {
  const adopted: SectorIndex["adopted"] = {};
  for (let i = 0; i < (g.economy.exchange?.length ?? 0); i++) {
    const key = manufacturerOf(i, g.companies.length),
      s = status(g, key);
    if (!s.active) continue;
    const stock = g.economy.exchange![i];
    const row = stock.publicSegments
      ?.filter((r) => r.published <= week && r.last <= r.published)
      .at(-1);
    const field = classifySegments(row).industry;
    if (field !== "複合" && field !== "不明") adopted[key] = field;
  }
  return adopted;
}
const value = (p: ReturnType<typeof indexPosition>) =>
  p.listed ? p.qty * p.price : 0;
/** Apply the broad index's mechanical corporate-action divisor formula only to adopted constituents. */
export function reweightSectorIndex(
  g: Game,
  id: number,
  before: ReturnType<typeof indexPosition>,
  split = false,
) {
  if(g.moneyUnit==="JPY")return reweightYenSectorIndex(g,id,before,split);
  requireLegacyIndexWorld(g);
  const old = g.economy.sectorIndex;
  if (!old || old.lastWeek !== g.week - 1) return;
  const field = old.adopted[manufacturerOf(id, g.companies.length)];
  const series = field ? old.sectors[field] : undefined;
  if (!field || !series?.divisor) return;
  const after = indexPosition(g, id);
  if (before.listed === after.listed && before.qty === after.qty) return;
  const cap = capital(g, old.adopted, field).cap;
  const prior =
    cap -
    value(after) +
    value({
      ...before,
      price: split || !after.listed ? before.price : after.price,
    });
  if (prior > 0 && cap > 0) {
    // A stock command works on a shallow copy. Never mutate its source index.
    g.economy.sectorIndex = {
      ...old,
      sectors: {
        ...old.sectors,
        [field]: { ...series, divisor: (series.divisor * cap) / prior },
      },
    };
  }
}
/** End-of-week only; actual old-constituent price move, then neutral new adoption. */
export function recordSectorIndex(g: Game, week: number) {
  if(g.moneyUnit==="JPY")return recordYenSectorIndex(g,week);
  requireLegacyIndexWorld(g);
  const previous = g.economy.sectorIndex;
  if (week < 1 || (previous && week <= previous.lastWeek)) return;
  const contiguous = previous?.lastWeek === week - 1;
  const old = (contiguous ? previous?.adopted : undefined) ?? {},
    next = adoption(g, week);
  const fields = new Set([
    ...Object.keys(previous?.sectors ?? {}),
    ...Object.values(next),
  ]);
  const sectors: Record<string, SectorSeries> = {};
  for (const field of fields) {
    if (!field) continue;
    const prior = previous?.sectors[field] ?? { series: 0, points: [] };
    const before = capital(g, old, field),
      after = capital(g, next, field);
    const series: SectorSeries = { series: prior.series, points: prior.points };
    if (
      contiguous &&
      prior.divisor &&
      (before.listed >= 3 || (before.total >= 3 && before.failed > 0))
    ) {
      const index = before.cap / prior.divisor;
      const continuing = index > 0 && after.listed >= 3;
      series.points = [
        ...prior.points,
        {
          week,
          value: index,
          listed: before.listed,
          series: prior.series,
          ...(!continuing ? { terminal: true as const } : {}),
        },
      ];
      if (continuing) series.divisor = after.cap / index;
    } else if (after.listed >= 3 && after.cap > 0) {
      // Gaps are not backfilled, and a revived sector has a new base/series.
      series.series = prior.series + 1;
      series.divisor = after.cap / 100;
      series.points = [
        ...prior.points,
        { week, value: 100, listed: after.listed, series: series.series },
      ];
    }
    // No historical/zero-length sectors need to be kept at all.
    if (series.points.length || after.listed >= 3 || before.total >= 3)
      sectors[field] = series;
  }
  g.economy.sectorIndex = { lastWeek: week, adopted: next, sectors };
}
