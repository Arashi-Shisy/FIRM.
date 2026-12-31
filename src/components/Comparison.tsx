import { CategoryFilter } from "./ItemSelect";
import { useId, useState, type ReactNode } from "react";

type Value = string | number | null | undefined;
export type Column<T> = {
  label: string;
  value?: (row: T) => Value;
  cell?: (row: T) => ReactNode;
  left?: boolean;
  emphasis?: boolean;
};

// Keep sort keys numeric and missing values distinct from zero.
export function compareValues(a: Value, b: Value, direction: number) {
  if (a == null || b == null) return Number(a == null) - Number(b == null);
  return (
    direction *
    (typeof a === "number" && typeof b === "number"
      ? a - b
      : String(a).localeCompare(String(b), "ja", { numeric: true }))
  );
}

export function Comparison<T>({
  rows,
  groupBy,
  own,
  ownLabel = "自社のみ",
  columns,
  keyOf,
  search,
  label,
  selected = [],
  limit = 12,
}: {
  rows: T[];
  groupBy?: (row: T) => string;
  own?: (row: T) => boolean;
  ownLabel?: string;
  columns: Column<T>[];
  keyOf: (row: T) => string | number;
  search: (row: T) => string;
  label: string;
  selected?: (string | number)[];
  limit?: number;
}) {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const [sort, setSort] = useState<{ index: number; direction: number }>();
  const [offset, setOffset] = useState(0);
  const [ownOnly, setOwn] = useState(false);
  const ownActive = !!own && ownOnly;
  const changed = !!(query || group || sort || offset || ownActive);
  const term = query.trim().toLowerCase();
  const activeGroup =
    groupBy && rows.some((r) => groupBy(r) === group) ? group : "";
  const filtered = rows.filter(
    (r) =>
      (!ownActive || own!(r)) &&
      (!activeGroup || groupBy!(r) === activeGroup) &&
      search(r).toLowerCase().includes(term),
  );
  const field = sort && columns[sort.index]?.value;
  if (field && sort)
    filtered.sort((a, b) => compareValues(field(a), field(b), sort.direction));
  const start = Math.min(
    offset,
    Math.max(0, Math.floor((filtered.length - 1) / limit) * limit),
  );
  const chosen = new Set(selected);
  return (
    <div className="comparison" role="group" aria-label={label}>
      {(groupBy || own || rows.length > limit || changed) && (
        <div className="comparison-tools">
          {groupBy && (
            <CategoryFilter
              data={rows}
              groupBy={groupBy}
              label={label}
              value={activeGroup}
              onChange={(next) => {
                setGroup(next);
                setOffset(0);
              }}
            />
          )}
          <input
            type="search"
            aria-label={label + "を検索"}
            placeholder={label + "を検索"}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOffset(0);
            }}
          />
          {own && (
            <button
              type="button"
              aria-pressed={ownActive}
              className={ownActive ? "on" : ""}
              onClick={() => {
                setOwn(!ownActive);
                setOffset(0);
              }}
            >
              {ownLabel}
            </button>
          )}
          <button
            type="button"
            className="filterReset"
            disabled={!changed}
            onClick={() => {
              setQuery("");
              setGroup("");
              setSort(undefined);
              setOffset(0);
              setOwn(false);
            }}
          >
            絞り込みリセット
          </button>
          <small>
            {filtered.length ? start + 1 : 0}–
            {Math.min(filtered.length, start + limit)} / {filtered.length}件
          </small>
          <button
            type="button"
            disabled={!start}
            onClick={() => setOffset(start - limit)}
          >
            前へ
          </button>
          <button
            type="button"
            disabled={start + limit >= filtered.length}
            onClick={() => setOffset(start + limit)}
          >
            次へ
          </button>
        </div>
      )}
      <div className="scroll comparison-scroll">
        <table aria-label={label}>
          <thead>
            <tr>
              {columns.map((col, i) => (
                <th
                  key={col.label}
                  scope="col"
                  className={[
                    col.left ? "left" : "",
                    col.emphasis ? "emphasis" : "",
                  ].join(" ")}
                  aria-sort={
                    sort?.index === i
                      ? sort.direction === 1
                        ? "ascending"
                        : "descending"
                      : undefined
                  }
                >
                  {col.value ? (
                    <button
                      type="button"
                      className={"colHead " + (sort?.index === i ? "on" : "")}
                      onClick={() => {
                        setSort({
                          index: i,
                          direction:
                            sort?.index === i
                              ? -sort.direction
                              : col.left
                                ? 1
                                : -1,
                        });
                        setOffset(0);
                      }}
                    >
                      {col.label}
                      {sort?.index === i
                        ? sort.direction === 1
                          ? " ↑"
                          : " ↓"
                        : ""}
                    </button>
                  ) : (
                    col.label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.length ? (
              filtered.slice(start, start + limit).map((r) => (
                <tr
                  key={keyOf(r)}
                  data-selected={chosen.has(keyOf(r)) || undefined}
                >
                  {columns.map((col) => (
                    <td
                      key={col.label}
                      className={[
                        col.left ? "left" : "",
                        col.emphasis ? "emphasis" : "",
                      ].join(" ")}
                    >
                      {col.cell ? col.cell(r) : (col.value?.(r) ?? "—")}
                    </td>
                  ))}
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={columns.length}>該当する候補なし</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Selection state is separate from the rendered page. Hidden form fields retain
// every selected ID through sorting, searching and pagination.
export function ChoiceTable<T>({
  rows,
  groupBy,
  own,
  ownLabel,
  columns,
  keyOf,
  search,
  label,
  name,
  initial = [],
  selected,
  onChange,
  multiple = false,
  limit,
}: {
  rows: T[];
  groupBy?: (row: T) => string;
  own?: (row: T) => boolean;
  ownLabel?: string;
  columns: Column<T>[];
  keyOf: (row: T) => string | number;
  search: (row: T) => string;
  label: string;
  name?: string;
  initial?: (string | number)[];
  selected?: (string | number)[];
  onChange?: (ids: (string | number)[]) => void;
  multiple?: boolean;
  limit?: number;
}) {
  const group = useId();
  const [local, setLocal] = useState(initial);
  const chosen = selected ?? local;
  const chosenSet = new Set(chosen);
  const current = rows.map(keyOf).filter((id) => chosenSet.has(id));
  const ids = new Set(current);
  const update = (key: string | number, checked: boolean) => {
    const next = multiple
      ? checked
        ? [...current, key]
        : current.filter((id) => id !== key)
      : [key];
    if (selected == null) setLocal(next);
    onChange?.(next);
  };
  const choices: Column<T>[] = [
    {
      label: "選択",
      left: true,
      cell: (r) => (
        <input
          className="comparison-choice"
          type={multiple ? "checkbox" : "radio"}
          name={multiple ? undefined : group}
          aria-label={search(r) + "を選択"}
          value={keyOf(r)}
          checked={ids.has(keyOf(r))}
          onChange={(e) => update(keyOf(r), e.target.checked)}
        />
      ),
    },
    ...columns,
  ];
  return (
    <>
      {name &&
        (multiple ? current : [current[0] ?? ""]).map((id) => (
          <input key={id} type="hidden" name={name} value={id} />
        ))}
      {multiple && (
        <small className="comparison-count">選択中 {current.length}件</small>
      )}
      <Comparison
        rows={rows}
        groupBy={groupBy}
        own={own}
        ownLabel={ownLabel}
        columns={choices}
        keyOf={keyOf}
        search={search}
        label={label}
        selected={current}
        limit={limit}
      />
    </>
  );
}
