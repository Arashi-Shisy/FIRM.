// The broad market price index uses actual quoted market capitalization in
// 万円 (the price and outstanding quantity share the same trading-unit scale).
// The divisor changes only for constituent/share-count events, never for prices.
import type { Game } from "./types";
import { requirePlayableMoneyWorld } from "./money";
import {yenIndexPosition,yenIndexCapital,prepareYenStockIndex,reweightYenStockIndex,recordYenStockIndex,type YenIndexMissing} from "./yenIndices";
export function requireLegacyIndexWorld(g:Game) {
  requirePlayableMoneyWorld(g);
  if(g.economy.stockIndex?.moneyUnit==="JPY"||g.economy.sectorIndex?.moneyUnit==="JPY"||g.economy.exchange?.some(x=>x.moneyUnit==="JPY"))throw Error("円株価指数はまだ未接続です");
}

export type StockIndexPoint = {
  week: number;
  value: number;
  listed: number;
  series: number;
};
export interface StockIndex {
  moneyUnit?: "JPY";
  missing?: YenIndexMissing;
  divisor?: number;
  series: number;
  points: StockIndexPoint[];
  lastWeek?: number;
}
export function indexPosition(g: Game, id: number) {
  if(g.moneyUnit==="JPY")return yenIndexPosition(g,id);
  requirePlayableMoneyWorld(g);
  const x = g.economy.exchange?.[id];
  if(x?.moneyUnit==="JPY")throw Error("円株価指数はまだ未接続です");
  const failed =
    id < g.economy.firms.length
      ? g.economy.firms[id]?.book.failed
      : g.book?.failed;
  return {
    listed: !!x?.listed && failed == null,
    qty: x ? x.issued - x.treasury : 0,
    price: x?.price ?? 0,
  };
}
const capitalization = (p: ReturnType<typeof indexPosition>) =>
  p.listed ? p.price * p.qty : 0;
export function indexCapital(g: Game) {
  if(g.moneyUnit==="JPY"){
    const p=yenIndexCapital(g);if(p.cap==null)throw Error(p.missing??"円株価指数が未算出です");
    return {cap:p.cap,listed:p.listed};
  }
  requireLegacyIndexWorld(g);
  let cap = 0,
    listed = 0;
  for (let id = 0; id < (g.economy.exchange?.length ?? 0); id++) {
    const value = capitalization(indexPosition(g, id));
    if (value > 0) {
      cap += value;
      listed++;
    }
  }
  return { cap, listed };
}
export function prepareStockIndex(g: Game) {
  if(g.moneyUnit==="JPY")return prepareYenStockIndex(g);
  requireLegacyIndexWorld(g);
  return (g.economy.stockIndex ??= { series: 0, points: [] });
}
// Reweight at the effective quote after the event. Issues and buybacks
// change the actual quoted price: that price movement is applied using the
// old share count before adjusting the divisor. Splits change both in inverse
// proportion: their quote is a mechanical restatement, not a market move.
export function reweightStockIndex(
  g: Game,
  id: number,
  before: ReturnType<typeof indexPosition>,
  split = false,
) {
  if(g.moneyUnit==="JPY")return reweightYenStockIndex(g,id,before,split);
  requireLegacyIndexWorld(g);
  const index = g.economy.stockIndex;
  if (!index?.divisor) return;
  const after = indexPosition(g, id);
  if (before.listed === after.listed && before.qty === after.qty) return;
  const { cap } = indexCapital(g);
  const prior =
    cap -
    capitalization(after) +
    capitalization({
      ...before,
      price: split ? before.price : after.price,
    });
  if (prior > 0 && cap > 0) index.divisor *= cap / prior;
  else if (prior <= 0 && cap > 0) {
    // An entirely extinguished market has no comparable return to a new one.
    index.series++;
    index.divisor = cap / 100;
  }
}
// Standard worlds record each actual pre-founding close. Old saves start at the first
// subsequent real closing observation. Never reconstruct historical index bars
// from today's constituents. One small row per actual week is retained.
export function recordStockIndex(g: Game, week: number) {
  if(g.moneyUnit==="JPY")return recordYenStockIndex(g,week);
  const index = prepareStockIndex(g);
  if (index.lastWeek != null && week <= index.lastWeek) return;
  index.lastWeek = week;
  const { cap, listed } = indexCapital(g);
  if (!index.divisor && cap <= 0) return;
  index.divisor ??= cap / 100;
  // Action previews share earlier immutable points; appending must not mutate
  // the source state's array when a returned state subsequently advances.
  index.points = [
    ...index.points,
    {
      week,
      value: cap / index.divisor,
      listed,
      series: index.series,
    },
  ];
}
