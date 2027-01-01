import { useState } from "react";
import { field, groups } from "../engine/catalog";
import type { Item } from "../engine/types";

// Use the catalogue's existing classification, including inherited fields for
// own products. Keep item IDs: sorting/grouping must never renumber a choice.
const order = [...Object.keys(groups), "部品", "素材"];
export function categoryGroups<T>(rows: T[], groupBy: (r: T) => string) {
  const buckets = new Map<string, T[]>();
  for (const row of rows) {
    const group = groupBy(row);
    const bucket = buckets.get(group) ?? [];
    bucket.push(row);
    buckets.set(group, bucket);
  }
  return [...buckets].sort(([a], [b]) => {
    const rank = (key: string) => {
      const i = order.indexOf(key);
      return i < 0 ? order.length : i;
    };
    return rank(a) - rank(b) || a.localeCompare(b, "ja");
  });
}
export function itemGroups(items: Item[], options: (string | null)[]) {
  return categoryGroups(
    items.flatMap((p, id) =>
      options[id] == null ? [] : [{ id, label: options[id]!, group: field(p) }],
    ),
    (p) => p.group,
  );
}
export function ItemOptions({
  items,
  options,
}: {
  items: Item[];
  options: (string | null)[];
}) {
  return itemGroups(items, options).map(([group, rows]) => (
    <optgroup key={group} label={group}>
      {rows.map(({ id, label }) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
    </optgroup>
  ));
}

// A native select for each level keeps keyboard and mobile behavior intact.
// "All" remains available for cross-category browsing and direct navigation.
export function ItemSelect({
  name,
  label,
  items,
  options,
  value,
  onChange,
}: {
  name: string;
  label: string;
  items: Item[];
  options: (string | null)[];
  value: number;
  onChange: (id: number) => void;
}) {
  const buckets = itemGroups(items, options);
  const [group, setGroup] = useState("");
  // A linked view may update the selected item externally. Always keep the
  // incoming selection visible rather than silently selecting another item.
  const active = buckets.some(
    ([key, rows]) => key === group && rows.some((r) => r.id === value),
  )
    ? group
    : "";
  return (
    <>
      {buckets.length > 1 && (
        <label>
          大カテゴリ
          <select
            name={name + "Field"}
            aria-label={label + "の大カテゴリ"}
            value={active}
            onChange={(e) => {
              const next = e.target.value;
              setGroup(next);
              const rows = buckets.find(([key]) => key === next)?.[1];
              if (rows?.length && !rows.some((r) => r.id === value))
                onChange(rows[0].id);
            }}
          >
            <option value="">すべての大カテゴリ</option>
            {buckets.map(([key, rows]) => (
              <option key={key} value={key}>
                {key}（{rows.length}）
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        {label}
        <select
          required
          name={name}
          value={value}
          onChange={(e) => onChange(+e.target.value)}
        >
          {!buckets.length && <option value={-1}>対象品目なし</option>}
          {buckets
            .filter(([key]) => !active || key === active)
            .map(([key, rows]) => (
              <optgroup key={key} label={key}>
                {rows.map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </optgroup>
            ))}
        </select>
      </label>
    </>
  );
}

export function CategoryFilter<T>({
  data,
  groupBy,
  label,
  allLabel = "すべての大カテゴリ",
  value,
  onChange,
}: {
  data: T[];
  groupBy: (r: T) => string;
  label: string;
  allLabel?: string;
  value: string;
  onChange: (group: string) => void;
}) {
  const categories = categoryGroups(data, groupBy);
  return (
    <select
      aria-label={label + "の大カテゴリ"}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">{allLabel}</option>
      {categories.map(([key, rows]) => (
        <option key={key} value={key}>
          {key}（{rows.length}）
        </option>
      ))}
    </select>
  );
}
