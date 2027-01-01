import { DialogGuide } from "../features/Guide";
import { useListScroll, type Destination } from "./navigation";
import { RoleIcon } from "./Visual";
import {
  useRef,
  useId,
  useEffect,
  useState,
  createContext,
  useContext,
  type ReactNode,
} from "react";
import {
  roles,
  roleOrder,
  type Game,
  type Command,
  type Role,
  type Task,
} from "../engine";
const grades = [
  { min: 90, label: "非常に高い", tone: "excellent" },
  { min: 75, label: "高い", tone: "high" },
  { min: 60, label: "標準", tone: "normal" },
  { min: 45, label: "やや低い", tone: "fair" },
  { min: 0, label: "低い", tone: "low" },
];
export function Salary({ weekly }: { weekly: number }) {
  return (
    <span className="salary">
      <b>{money(weekly * 52)}/年</b>
      <small>（週給 {money(weekly)}/週）</small>
    </span>
  );
}
export function Rating({ value }: { value?: number }) {
  if (value == null) return <>—</>;
  const grade = grades.find((g) => value >= g.min) ?? grades[grades.length - 1];
  return (
    <span
      className="rating"
      data-grade={grade.tone}
      title={grade.label + "（" + grade.min + "以上）"}
    >
      {value}
    </span>
  );
}
export function RoleBadge({ role }: { role: number }) {
  return (
    <span className="role-badge" data-role={role}>
      <RoleIcon role={role} />
      {roles[role]}
    </span>
  );
}
export type Step = {
  label: string;
  role: Role;
  target: number;
  category: number;
  specific: boolean;
  predecessor?: number;
  test: (t: Task) => boolean;
  buy?: boolean;
  shared?: boolean;
};
export type Popup = {
  kind:
    | "team"
    | "task"
    | "pick"
    | "deleteTeam"
    | "release"
    | "loan"
    | "repay"
    | "new"
    | "load"
    | "cloud";
  index?: number;
  line?: number;
  parent?: number;
  copyLine?: number;
  step?: Step;
  recruitTarget?: number;
};
type Session = {
  g: Game;
  go: (n: number | Destination, contract?: number) => void;
  open: (p: Popup | null) => void;
  dispatch: (c: Command) => void;
};
export const SessionContext = createContext<Session | null>(null);
export const useGame = () => useContext(SessionContext)!;
export const money = (n: number) => n.toLocaleString() + " 万円";
export function Table({
  scrollKey,
  headers,
  titles,
  rows,
}: {
  titles: string;
  scrollKey?: string;
  headers?: ReactNode[];
  rows: ReactNode[][];
}) {
  return (
    <div className="scroll" ref={useListScroll(scrollKey)}>
      <table>
        <thead>
          <tr>
            {titles.split(" ").map((t, i) => (
              <th key={t}>{headers?.[i] ?? t}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length ? (
            rows.map((r, i) => (
              <tr key={i}>
                {r.map((v, j) => (
                  <td key={j}>{v}</td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={20}>まだデータがありません</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
export function Panel({
  title,
  action,
  children,
}: {
  title: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section>
      <h3>
        {title}
        {action}
      </h3>
      {children}
    </section>
  );
}
export function Chart({
  data,
  compact = false,
  labels = ["過去13週以内", "現在"],
}: {
  data: number[];
  compact?: boolean;
  labels?: string[];
}) {
  const min = Math.min(...data),
    range = Math.max(...data) - min || 1;
  const id = useId();
  if (compact && data.length < 2) return null;
  const dx = 560 / Math.max(1, data.length - 1);
  const flat = data.every((x) => x === min);
  const y = data.map((n) => (flat ? 90 : 158 - ((n - min) / range) * 140));
  // Horizontal tangents keep each segment within its two observed values.
  const line = y
    .map((v, i) =>
      i === 0
        ? `M0 ${v}`
        : `C${(i - 0.6) * dx} ${y[i - 1]} ${(i - 0.4) * dx} ${v} ${i * dx} ${v}`,
    )
    .join(" ");
  return (
    <div className={compact ? "spark" : "graph"}>
      <svg viewBox="0 0 560 180" preserveAspectRatio="none">
        <defs>
          <linearGradient
            id={id + "-area"}
            gradientUnits="userSpaceOnUse"
            x1="0"
            x2="0"
            y1="0"
            y2="180"
          >
            <stop stopColor="var(--chart)" stopOpacity=".44" />
            <stop offset="1" stopColor="var(--chart)" stopOpacity=".015" />
          </linearGradient>
          <linearGradient
            id={id + "-line"}
            gradientUnits="userSpaceOnUse"
            x2="560"
          >
            <stop stopColor="var(--chart)" />
            <stop offset="1" stopColor="var(--chart-tip)" />
          </linearGradient>
        </defs>
        <path d={line + " L560 180 H0 Z"} fill={`url(#${id}-area)`} />
        <path
          d={line}
          fill="none"
          stroke={`url(#${id}-line)`}
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
        {!compact &&
          data.length <= 52 &&
          data.map((v, i) => (
            <circle
              key={i}
              cx={i * dx}
              cy={y[i]}
              r={i === data.length - 1 ? 4 : 2.5}
              fill="var(--chart-tip)"
            >
              <title>{v.toLocaleString()}</title>
            </circle>
          ))}
      </svg>
      {!compact && (
        <div>
          {labels.map((x) => (
            <small key={x}>{x}</small>
          ))}
        </div>
      )}
    </div>
  );
}
export function Modal({
  title,
  children,
  ok,
  submit,
  close,
  size = "wide",
}: {
  title: string;
  size?: "compact" | "medium" | "wide";
  children: ReactNode;
  ok?: string;
  submit?: (f: FormData) => void | Promise<void>;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      data-modal-size={size}
      ref={ref}
      onCancel={(e) => {
        e.stopPropagation();
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <DialogGuide title={title}>
        <form
          onSubmit={async (e) => {
            e.stopPropagation();
            e.preventDefault();
            if (!submit || busy) return;
            setBusy(true);
            try {
              await submit(new FormData(e.currentTarget));
            } catch (err) {
              setError(String(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <h3>
            {title}
            <button type="button" disabled={busy} onClick={close}>
              ×
            </button>
          </h3>
          <article>
            {children}
            <div role="alert" id="error">
              {error}
            </div>
          </article>
          {ok && (
            <footer>
              <button className="primary" disabled={busy}>
                {ok}
              </button>
            </footer>
          )}
        </form>
      </DialogGuide>
    </dialog>
  );
}
export function Select({
  name,
  label,
  options,
  value,
  onChange,
}: {
  name: string;
  label: string;
  options: (string | null)[];
  value?: number;
  onChange?: (v: number) => void;
}) {
  return (
    <label>
      {label}
      <select
        required
        name={name}
        value={value}
        onChange={(e) => onChange?.(+e.target.value)}
      >
        {(options === roles ? roleOrder : options.map((_, i) => i)).map(
          (i) =>
            options[i] != null && (
              <option value={i} key={i}>
                {options[i]}
              </option>
            ),
        )}
      </select>
    </label>
  );
}
export function Checks({
  options,
  chosen = [],
}: {
  options: ReactNode[];
  chosen?: number[];
}) {
  return (
    <div className="checks">
      {options.map(
        (x, i) =>
          x != null && (
            <label key={i}>
              <input
                type="checkbox"
                name="ids"
                defaultChecked={chosen.includes(i)}
                value={i}
              />{" "}
              {x}
            </label>
          ),
      )}
    </div>
  );
}
export function Field({
  label,
  name = "name",
  max,
  initial,
}: {
  label: string;
  name?: string;
  max?: number;
  initial?: number | string;
}) {
  return (
    <label>
      {label}
      <input
        required
        name={name}
        type={max ? "number" : "text"}
        min={max ? 1 : undefined}
        max={max}
        defaultValue={initial}
        maxLength={254}
        pattern=".*\S.*"
      />
    </label>
  );
}
