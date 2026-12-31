// Display history operates only on observed dates. Never create missing rows,
// and keep the decision-making rolling windows separate.
export type HistorySpan = 1 | 13 | 52;
export const PLAYER_BOOK_WEEKS = 260;
export const MARKET_WEEKS = 104;
export const PUBLICITY_WEEKS = 104;
export const historyRanges = [13, 52, 104, 260, 520, 0] as const;

export function periodStart(week: number, span: HistorySpan) {
  return Math.floor((week - 1) / span) * span + 1;
}

export function historyBounds(
  range: number,
  first: number,
  last: number,
  end?: number,
) {
  const earliestEnd = range ? Math.min(last, first + range - 1) : last;
  const to = Math.max(first, Math.min(last, end ?? last));
  return {
    from: range ? Math.max(first, to - range + 1) : first,
    to,
    earliestEnd,
  };
}
export type HistoryBounds = ReturnType<typeof historyBounds>;

export function historySpan(
  range: number,
  bounds: HistoryBounds,
  weeklyFirst: number,
): HistorySpan {
  if (range > 0 && range <= 52 && bounds.from >= weeklyFirst) return 1;
  return bounds.to - bounds.from + 1 > 260 ? 52 : 13;
}

export function historyWindow<T>(
  rows: T[],
  week: (row: T) => number,
  bounds: HistoryBounds,
) {
  return rows.filter((r) => week(r) >= bounds.from && week(r) <= bounds.to);
}

// Rows are chronological. Missing periods remain missing; no synthetic zeros.
export function historyGroups<T>(
  rows: T[],
  week: (row: T) => number,
  span: HistorySpan,
) {
  const groups: T[][] = [];
  for (const row of rows) {
    const last = groups.at(-1);
    if (
      last &&
      periodStart(week(last[0]), span) === periodStart(week(row), span)
    )
      last.push(row);
    else groups.push([row]);
  }
  return groups;
}
export const spanLabel = (span: HistorySpan) =>
  span === 1 ? "週次" : span === 13 ? "四半期" : "年度";
