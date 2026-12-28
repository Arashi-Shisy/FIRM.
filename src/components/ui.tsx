import {
  useRef,
  useEffect,
  useState,
  createContext,
  useContext,
  type ReactNode,
} from "react";
import { type Game, type Command, type Role, type Task } from "../engine";
export type Step = {
  label: string;
  role: Role;
  target: number;
  category: number;
  specific: boolean;
  test: (t: Task) => boolean;
  buy?: boolean;
  shared?: boolean;
};
export type Popup = {
  kind:
    | "team"
    | "task"
    | "pick"
    | "release"
    | "loan"
    | "repay"
    | "new"
    | "load"
    | "cloud";
  index?: number;
  step?: Step;
};
type Session = {
  g: Game;
  go: (n: number) => void;
  open: (p: Popup | null) => void;
  dispatch: (c: Command) => void;
};
export const SessionContext = createContext<Session | null>(null);
export const useGame = () => useContext(SessionContext)!;
export const money = (n: number) => n.toLocaleString() + " 万円";
export function Table({
  titles,
  rows,
}: {
  titles: string;
  rows: ReactNode[][];
}) {
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {titles.split(" ").map((t) => (
              <th key={t}>{t}</th>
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
  labels = ["過去13週以内", "現在"],
}: {
  data: number[];
  labels?: string[];
}) {
  const min = Math.min(...data),
    range = Math.max(...data) - min || 1;
  const pts = data
    .map((n, i) =>
      [(i * 560) / (data.length - 1), 158 - ((n - min) / range) * 140].join(
        ",",
      ),
    )
    .join(" ");
  return (
    <div className="graph">
      <svg viewBox="0 0 560 180" preserveAspectRatio="none">
        <polygon points={"0,180 " + pts + " 560,180"} fill="#5186ed18" />
        <polyline
          points={pts}
          fill="none"
          stroke="#5186ed"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div>
        {labels.map((x) => (
          <small key={x}>{x}</small>
        ))}
      </div>
    </div>
  );
}
export function Modal({
  title,
  children,
  ok,
  submit,
  close,
}: {
  title: string;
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
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form
        onSubmit={async (e) => {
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
        {options.map(
          (x, i) =>
            x != null && (
              <option value={i} key={i}>
                {x}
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
  options: (string | null)[];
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
  initial?: number;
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
