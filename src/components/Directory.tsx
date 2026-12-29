import { useState, type ReactNode } from "react";
import { Table } from "./ui";

export function Directory<T>({
  data,
  titles,
  search,
  row,
  order = {},
  include,
  limit = 15,
}: {
  data: T[];
  titles: string;
  search: (item: T, i: number) => string;
  row: (item: T, i: number) => ReactNode[];
  order?: Record<string, (item: T, i: number) => number>;
  include?: (item: T, i: number) => boolean;
  limit?: number;
}) {
  const [query, filter] = useState(""),
    [sort, select] = useState(""),
    [offset, move] = useState(0);
  const term = query.trim().toLowerCase();
  const ids = data.flatMap((item, i) =>
    (!include || include(item, i)) &&
    (!term || search(item, i).toLowerCase().includes(term))
      ? [i]
      : [],
  );
  const score = order[sort];
  if (score) ids.sort((a, b) => score(data[b], b) - score(data[a], a));
  const start = Math.min(
    offset,
    Math.max(0, Math.floor((ids.length - 1) / limit) * limit),
  );
  const subject = titles.split(" ")[0];
  return (
    <>
      {(ids.length > limit || query || sort) && (
        <div className="directory">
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
          <small>
            {ids.length ? start + 1 : 0}–{Math.min(ids.length, start + limit)} /{" "}
            {ids.length} 件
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
            disabled={start + limit >= ids.length}
            onClick={() => move(start + limit)}
          >
            次へ
          </button>
        </div>
      )}
      <Table
        titles={titles}
        rows={ids.slice(start, start + limit).map((i) => row(data[i], i))}
      />
    </>
  );
}
