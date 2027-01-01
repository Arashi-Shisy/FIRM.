import type { ReactNode } from "react";
import { SectorIndexView } from "./SectorIndexView";
import { Chart, useGame } from "../components/ui";
import { useView } from "../components/navigation";
import { Periods } from "../components/Periods";
import {
  historyBounds,
  historyWindow,
  historyGroups,
  historySpan,
  spanLabel,
} from "../engine/history";

export function StockIndexChart({
  expanded,
  onExpand,
  choose,
}: {
  expanded?: boolean;
  onExpand?: (value: boolean) => void;
  choose?: (id: number) => ReactNode;
}) {
  const { g } = useGame();
  const [range, set] = useView("stockIndexRange", 13),
    [end, setEnd] = useView<number | undefined>("stockIndexEnd", undefined);
  const [mode, setMode] = useView("stockIndexMode", 0);
  const index = g.economy.stockIndex;
  const points = index?.points.filter((p) => p.series === index.series) ?? [];
  const last = points.at(-1),
    prior = points.at(-2);
  const rate =
    last && prior?.value && last.week === prior.week + 1
      ? (last.value / prior.value - 1) * 100
      : undefined;
  const number = (n: number) =>
    n.toLocaleString("ja-JP", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  const first = points[0]?.week,
    latest = last?.week;
  const bounds =
    first != null && latest != null
      ? historyBounds(range, first, latest, end)
      : undefined;
  const span = bounds ? historySpan(range, bounds, first!) : 1;
  const data = bounds
    ? historyGroups(
        historyWindow(points, (p) => p.week, bounds),
        (p) => p.week,
        span,
      ).map((a) => a.at(-1)!)
    : [];
  const label = (w: number) => (w === 0 ? "創業時" : `第${w}週末`);
  return (
    <div className="stockIndexChart">
      <div className="directory">
        <b>株価指数（時価総額加重）</b>
        {last ? (
          <>
            <strong>{number(last.value)}</strong>　前週比{" "}
            <b className={rate == null ? "" : rate >= 0 ? "enough" : "warn"}>
              {rate == null ? "—" : `${rate > 0 ? "+" : ""}${number(rate)}%`}
            </b>
            　
            <small>
              {label(last.week)}・上場 {last.listed}社
            </small>
          </>
        ) : (
          <small>指数は次回の実測週末から記録します。</small>
        )}
      </div>
      <details
        open={expanded}
        onToggle={(e) => onExpand?.(e.currentTarget.open)}
      >
        <summary>指数チャート・期間選択</summary>
        <div className="tabs" aria-label="株価指数の種類">
          {["総合指数", "業界指数"].map((t, i) => (
            <button
              type="button"
              key={t}
              aria-pressed={mode === i}
              className={mode === i ? "on" : ""}
              onClick={() => setMode(i)}
            >
              {t}
            </button>
          ))}
        </div>
        {mode === 1 && <SectorIndexView choose={choose} />}
        {mode === 0 && (
          <article>
            <small>
              基準100・株価指数（配当再投資なし）。株数と構成の変更だけでは指数は変動しません。
            </small>
            {!!index?.series && (
              <small>
                市場再成立後の基準100から表示。休止前の系列とは比較できません。
              </small>
            )}
            {!last?.listed && last && <small>取引可能な上場企業なし。</small>}
            <Periods
              value={range}
              onChange={set}
              weeks={[13, 52]}
              first={first}
              last={latest}
              end={end}
              onEnd={setEnd}
              grain={spanLabel(span)}
              longLabel="全期間"
            />
            {data.length ? (
              <Chart
                data={data.map((p) => p.value)}
                labels={[label(data[0].week), label(data.at(-1)!.week)]}
              />
            ) : null}
          </article>
        )}
      </details>
    </div>
  );
}
