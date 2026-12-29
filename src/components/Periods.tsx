export function Periods({
  value,
  onChange,
  weeks = [13, 52],
  longLabel = "全期間・四半期",
}: {
  value: number;
  onChange: (n: number) => void;
  weeks?: number[];
  longLabel?: string;
}) {
  return (
    <div className="periods" aria-label="表示期間">
      {[...weeks, 0].map((n) => (
        <button
          type="button"
          key={n}
          aria-pressed={value === n}
          className={value === n ? "on" : ""}
          onClick={() => onChange(n)}
        >
          {n ? n + "週" : longLabel}
        </button>
      ))}
    </div>
  );
}
