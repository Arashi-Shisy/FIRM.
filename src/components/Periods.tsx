import { historyBounds, historyRanges } from "../engine/history";

export function Periods({
  value,
  onChange,
  weeks = historyRanges.filter((n) => n !== 0),
  longLabel = "全期間・四半期",
  first,
  last,
  end,
  onEnd,
  grain,
}: {
  value: number;
  onChange: (n: number) => void;
  weeks?: readonly number[];
  longLabel?: string;
  first?: number;
  last?: number;
  end?: number;
  onEnd?: (n: number | undefined) => void;
  grain?: string;
}) {
  const bounds =
    first != null && last != null && first <= last
      ? historyBounds(value, first, last, end)
      : undefined;
  return (
    <>
      <div className="periods" aria-label="表示期間">
        {[...weeks, 0].map((n) => (
          <button
            type="button"
            key={n}
            aria-pressed={value === n}
            className={value === n ? "on" : ""}
            onClick={() => {
              onChange(n);
              onEnd?.(undefined);
            }}
          >
            {n
              ? n >= 52 && n % 52 === 0
                ? n / 52 + "年"
                : n + "週"
              : longLabel}
          </button>
        ))}
      </div>
      {bounds && (
        <div className="periods" aria-label="履歴の移動">
          {onEnd && value > 0 && (
            <>
              <button
                type="button"
                disabled={bounds.to <= bounds.earliestEnd}
                onClick={() =>
                  onEnd(Math.max(bounds.earliestEnd, bounds.to - value))
                }
              >
                前の期間
              </button>
              <button
                type="button"
                disabled={bounds.to >= last!}
                onClick={() => onEnd(Math.min(last!, bounds.to + value))}
              >
                次の期間
              </button>
              <button
                type="button"
                disabled={bounds.to >= last!}
                onClick={() => onEnd(undefined)}
              >
                最新
              </button>
            </>
          )}
          <small>
            {grain ? grain + "　" : ""}通算{bounds.from}〜{bounds.to}
            週（集計末週の範囲）
          </small>
        </div>
      )}
    </>
  );
}
