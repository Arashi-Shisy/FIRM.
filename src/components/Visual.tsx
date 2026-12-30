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
  const Icon = [
    FlaskConical,
    Factory,
    Handshake,
    Store,
    Users,
    Megaphone,
    Package,
  ][role];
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
export function Portrait({ person, id }: { person?: Person; id: number }) {
  const seed = Math.imul(id + 19, 2654435761) >>> 0;
  const skin = ["#e0a87f", "#f3c59d", "#b97858", "#cc9068"][seed % 4];
  const hair = ["#202839", "#593732", "#353043", "#714b38", "#364657"][
    seed % 5
  ];
  const eyes = 3 + (seed % 3) * 0.35;
  const fringe = [
    "M6 12Q4 2 12 3Q20 2 18 12L15 7L9 10L10 8Z",
    "M5 12Q4 3 11 3Q19 2 19 11L16 10L12 6L10 9L9 7Z",
    "M5 12Q4 3 12 3T19 12L16 8L7 9Z",
  ][seed % 3];
  return (
    <svg
      className="portrait"
      viewBox="0 0 24 24"
      role="img"
      aria-label={
        !person ? "経営者" : person.gender === "female" ? "女性" : "男性"
      }
    >
      <circle cx="12" cy="12" r="12" fill={`hsl(${seed % 360} 32% 35%)`} />
      {person?.gender === "female" && (
        <rect x="5" y="4" width="14" height="16" rx="6" fill={hair} />
      )}
      <path d="M3 21Q12 12 21 21Q12 27 3 21" fill="var(--link)" />
      <path d="M9 17L12 22L15 17" fill="white" />
      <rect
        x="6"
        y="5"
        width="12"
        height="13"
        rx={5 + (seed % 2)}
        fill={skin}
      />
      <path fill={hair} d={fringe} />
      {[12 - eyes + 1, 12 + eyes - 1].map((x) => (
        <circle key={x} cx={x} cy="12" r=".85" fill="#172332" />
      ))}
      {seed % 4 === 1 && (
        <path
          d="M7 11h4v3H7zM13 11h4v3h-4zM11 12h2"
          stroke={hair}
          strokeWidth=".65"
          fill="none"
        />
      )}
      <path
        stroke="#89483d"
        strokeWidth=".7"
        fill="none"
        d="M10.5 15Q12 16 13.5 15"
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
