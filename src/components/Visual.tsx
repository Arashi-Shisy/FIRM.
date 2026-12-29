import {
  FlaskConical,
  Factory,
  Handshake,
  Store,
  Users,
  Megaphone,
  Cpu,
  Shirt,
  Car,
  Monitor,
  Package,
  Refrigerator,
  Boxes,
} from "lucide-react";
import { groups, type Item, type Person } from "../engine";
export function RoleIcon({ role }: { role: number }) {
  const Icon = [FlaskConical, Factory, Handshake, Store, Users, Megaphone][
    role
  ];
  return <Icon className="glyph" aria-hidden />;
}
export function ProductIcon({ p }: { p: Item }) {
  const group =
    p.group ??
    Object.entries(groups).find(([, names]) =>
      names.split(" ").includes(p.category ?? p.name),
    )?.[0];
  const Icon = p.component
    ? Cpu
    : p.mat
      ? Boxes
      : ((
          {
            情報機器: Monitor,
            家電: Refrigerator,
            自動車: Car,
            アパレル: Shirt,
            化学: FlaskConical,
          } as Record<string, typeof Cpu>
        )[group ?? ""] ?? Package);
  return <Icon className="glyph" aria-hidden />;
}
export function Portrait({ person }: { person: Person }) {
  const female = person.gender === "female";
  return (
    <svg
      className="portrait"
      viewBox="0 0 24 24"
      role="img"
      aria-label={female ? "女性" : "男性"}
    >
      <circle cx="12" cy="12" r="12" fill="currentColor" opacity=".14" />
      <path
        fill="currentColor"
        d={
          female
            ? "M12 3C6 3 7 10 5 14L10 15Q2 17 5 20H19Q22 17 14 15L19 14C17 10 18 3 12 3"
            : "M7 8Q7 3 12 3T17 8Q17 14 12 14T7 8M4 20Q4 15 10 15L12 18L14 15Q20 15 20 20Z"
        }
      />
    </svg>
  );
}
export function Crest({ name }: { name: string }) {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <span
      className="crest"
      aria-hidden
      style={{ color: "hsl(" + (hash % 360) + " 72% 74%)" }}
      data-letter={Array.from(name)[0]}
    />
  );
}
export function Delta({
  now,
  prev,
  unit = "",
}: {
  now?: number;
  prev?: number;
  unit?: string;
}) {
  if (now == null || prev == null) return null;
  const d = +(now - prev).toFixed(1);
  if (!d && !unit) return null;
  return (
    <small className={"delta " + (d > 0 ? "enough" : d < 0 ? "warn" : "")}>
      {d > 0 ? "+" : ""}
      {d.toLocaleString()}
      {unit}
    </small>
  );
}
export function Gauge({ value, max = 100 }: { value: number; max?: number }) {
  return (
    <span className="gauge" aria-hidden>
      <i
        style={{
          width:
            Math.max(0, Math.min(100, (100 * value) / Math.max(1, max))) + "%",
        }}
      />
    </span>
  );
}
export function Mix({ parts }: { parts: [string, number][] }) {
  const total = parts.reduce((s, p) => s + p[1], 0);
  if (!total) return null;
  return (
    <div className="mix">
      <div>
        {parts.map(([name, n], i) => (
          <i
            key={i}
            data-role={i % 6}
            style={{ flex: n }}
            title={name + " " + n}
          />
        ))}
      </div>
      {parts.map(([name, n], i) =>
        n > 0 ? (
          <small key={i} data-role={i % 6}>
            {name} <b>{n.toLocaleString()}</b>
          </small>
        ) : null,
      )}
    </div>
  );
}
