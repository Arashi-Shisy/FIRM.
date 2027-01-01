import { CategoryFilter } from "./ItemSelect";
import { useView } from "./navigation";
import { createPortal } from "react-dom";
import { Modal } from "./ui";
type Value = string | number | null | undefined;
type Rule = { query: string; min: string; max: string; choices?: string[] };
const blank: Rule = { query: "", min: "", max: "" };
const label = (v: Value) => String(v ?? "未評価・未記録");
function match(v: Value, r: Rule) {
  return (
    (!r.choices || r.choices.includes(label(v))) &&
    label(v).toLowerCase().includes(r.query.trim().toLowerCase()) &&
    (!r.min || (typeof v === "number" && v >= Number(r.min))) &&
    (!r.max || (typeof v === "number" && v <= Number(r.max)))
  );
}
import { useState, type ReactNode } from "react";
import { Table } from "./ui";

export function Directory<T>({
  data,
  groupBy,
  groupTitle,
  groupAllLabel,
  values,
  hidden = [],
  titles,
  search,
  row,
  order = {},
  include,
  own,
  ownLabel = "自社のみ",
  memoryKey,
  limit = 15,
}: {
  data: T[];
  groupBy?: (item: T) => string;
  groupTitle?: string;
  groupAllLabel?: string;
  values?: (item: T, i: number) => Value[];
  hidden?: string[];
  titles: string;
  search: (item: T, i: number) => string;
  row: (item: T, i: number) => ReactNode[];
  order?: Record<string, (item: T, i: number) => number>;
  include?: (item: T, i: number) => boolean;
  own?: (item: T, i: number) => boolean;
  ownLabel?: string;
  memoryKey?: string;
  limit?: number;
}) {
  const key = (suffix: string) =>
    memoryKey && "list:" + memoryKey + ":" + suffix;
  const [group, setGroup] = useView(key("group"), ""),
    [query, filter] = useView(key("query"), ""),
    [sort, select] = useView(key("sort"), ""),
    [offset, move] = useView(key("offset"), 0),
    [ownOnly, setOwn] = useView(key("own"), false);
  const names = titles.split(" ");
  const columns = names
    .map((_, i) => i)
    .filter((i) => !hidden.includes(names[i]));
  const [rules, setRules] = useView<Record<string, Rule>>(key("rules"), {});
  const [field, orderBy] = useView<{ col: number; dir: number } | undefined>(
    key("field"),
    undefined,
  );
  const [col, edit] = useState<number>();
  const [draft, update] = useState(blank);
  const [find, seek] = useState("");
  const active = columns.filter((i) => rules[names[i]]);
  const term = query.trim().toLowerCase();
  const eligible = data.filter((item, i) => !include || include(item, i));
  const ownActive = !!own && ownOnly;
  const activeGroup =
    groupBy && eligible.some((item) => groupBy(item) === group) ? group : "";
  const ids = data.flatMap((item, i) =>
    (!include || include(item, i)) &&
    (!ownActive || own!(item, i)) &&
    (!activeGroup || groupBy!(item) === activeGroup) &&
    (!term || search(item, i).toLowerCase().includes(term))
      ? [i]
      : [],
  );
  const cache = new Map<number, Value[]>();
  function read(id: number, i: number) {
    if (!cache.has(id)) cache.set(id, values!(data[id], id));
    return cache.get(id)![i];
  }
  const filtered = ids.filter((id) =>
    active.every((i) => match(read(id, i), rules[names[i]])),
  );
  const options =
    col == null
      ? []
      : [
          ...new Set(
            ids
              .filter((id) =>
                active.every(
                  (i) => i === col || match(read(id, i), rules[names[i]]),
                ),
              )
              .map((id) => label(read(id, col))),
          ),
        ]
          .sort((a, b) => a.localeCompare(b, "ja", { numeric: true }))
          .filter((v) => v.toLowerCase().includes(find.toLowerCase()));
  const numeric =
    col != null && ids.some((i) => typeof read(i, col) === "number");
  if (field && columns.includes(field.col))
    filtered.sort((a, b) => {
      const x = read(a, field.col),
        y = read(b, field.col);
      if (x == null || y == null) return Number(x == null) - Number(y == null);
      return (
        field.dir *
        (typeof x === "number" && typeof y === "number"
          ? x - y
          : String(x).localeCompare(String(y), "ja", { numeric: true }))
      );
    });
  const score = order[sort];
  if (score) filtered.sort((a, b) => score(data[b], b) - score(data[a], a));
  const start = Math.min(
    offset,
    Math.max(0, Math.floor((filtered.length - 1) / limit) * limit),
  );
  const subject = titles.split(" ")[0];
  const changed = !!(
    group ||
    query ||
    sort ||
    ownActive ||
    Object.keys(rules).length ||
    field ||
    offset
  );
  const reset = () => {
    setGroup("");
    filter("");
    select("");
    setRules({});
    orderBy(undefined);
    setOwn(false);
    move(0);
  };
  return (
    <>
      {(groupBy || own || eligible.length > limit || changed) && (
        <div className="directory">
          {groupBy && (
            <CategoryFilter
              data={eligible}
              groupBy={groupBy}
              label={groupTitle ?? subject}
              allLabel={groupAllLabel}
              value={activeGroup}
              onChange={(next) => {
                setGroup(next);
                move(0);
              }}
            />
          )}
          <input
            type="search"
            aria-label={subject + "を検索"}
            placeholder={subject + "を検索"}
            value={query}
            onChange={(e) => {
              filter(e.target.value);
              move(0);
            }}
          />
          {Object.keys(order).length > 0 && (
            <select
              aria-label={subject + "の並び順"}
              value={sort}
              onChange={(e) => {
                orderBy(undefined);
                select(e.target.value);
                move(0);
              }}
            >
              <option value="">標準順</option>
              {Object.keys(order).map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          )}
          {own && (
            <button
              type="button"
              aria-pressed={ownActive}
              className={ownActive ? "on" : ""}
              onClick={() => {
                setOwn(!ownActive);
                move(0);
              }}
            >
              {ownLabel}
            </button>
          )}
          <button
            type="button"
            className="filterReset"
            disabled={!changed}
            onClick={reset}
          >
            絞り込みリセット
          </button>
          <small>
            {filtered.length ? start + 1 : 0}–
            {Math.min(filtered.length, start + limit)} / {filtered.length} 件
          </small>
          <button
            type="button"
            disabled={!start}
            onClick={() => move(start - limit)}
          >
            前へ
          </button>
          <button
            type="button"
            disabled={start + limit >= filtered.length}
            onClick={() => move(start + limit)}
          >
            次へ
          </button>
        </div>
      )}
      {col != null &&
        createPortal(
          <Modal
            title={names[col] + "　並べ替え・絞り込み"}
            size="medium"
            close={() => edit(undefined)}
          >
            <div className="tabs">
              {[1, -1].map((dir) => (
                <button
                  type="button"
                  key={dir}
                  onClick={() => {
                    orderBy({ dir, col });
                    select("");
                    move(0);
                    edit(undefined);
                  }}
                >
                  {dir === 1 ? "昇順" : "降順"}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  const next = { ...rules };
                  delete next[names[col]];
                  setRules(next);
                  if (field?.col === col) orderBy(undefined);
                  move(0);
                  edit(undefined);
                }}
              >
                この列を解除
              </button>
            </div>
            {numeric && (
              <div className="grid">
                {(["min", "max"] as const).map((k) => (
                  <label key={k}>
                    {k === "min" ? "最小値" : "最大値"}
                    <input
                      type="number"
                      step="any"
                      value={draft[k]}
                      onChange={(e) =>
                        update({ ...draft, [k]: e.target.value })
                      }
                    />
                  </label>
                ))}
              </div>
            )}
            <label>
              含む文字
              <input
                value={draft.query}
                onChange={(e) => update({ ...draft, query: e.target.value })}
              />
            </label>
            <input
              type="search"
              placeholder="候補を検索"
              value={find}
              onChange={(e) => seek(e.target.value)}
            />
            <div className="tabs">
              <button
                type="button"
                onClick={() =>
                  update({ ...draft, choices: find ? options : undefined })
                }
              >
                全選択
              </button>
              <button
                type="button"
                onClick={() => update({ ...draft, choices: [] })}
              >
                全解除
              </button>
            </div>
            <div className="filterOptions">
              {options.slice(0, 100).map((v) => (
                <label key={v}>
                  <input
                    type="checkbox"
                    checked={!draft.choices || draft.choices.includes(v)}
                    onChange={(e) =>
                      update({
                        ...draft,
                        choices: e.target.checked
                          ? [...(draft.choices ?? []), v]
                          : (
                              draft.choices ??
                              ids.map((i) => label(read(i, col)))
                            ).filter((x) => x !== v),
                      })
                    }
                  />
                  {v}
                </label>
              ))}
              {options.length > 100 && (
                <small>先頭100件を表示。検索で絞り込めます。</small>
              )}
            </div>
            <button
              type="button"
              className="primary"
              onClick={() => {
                setRules({ ...rules, [names[col]]: draft });
                move(0);
                edit(undefined);
              }}
            >
              適用
            </button>
          </Modal>,
          document.body,
        )}
      <Table
        scrollKey={key("scroll")}
        titles={columns.map((i) => names[i]).join(" ")}
        headers={
          values
            ? columns.map((i) =>
                names[i] === "操作" ? null : (
                  <button
                    type="button"
                    className={
                      "colHead " +
                      (rules[names[i]] || field?.col === i ? "on" : "")
                    }
                    onClick={() => {
                      seek("");
                      update(rules[names[i]] ?? blank);
                      edit(i);
                    }}
                  >
                    {names[i]}
                    {field?.col === i
                      ? field.dir === 1
                        ? "↑"
                        : "↓"
                      : rules[names[i]]
                        ? "◆"
                        : "▾"}
                  </button>
                ),
              )
            : undefined
        }
        rows={filtered.slice(start, start + limit).map((i) => {
          const cells = row(data[i], i);
          return columns.map((j) => cells[j]);
        })}
      />
    </>
  );
}
