import type { ReactNode } from "react";
import { useMemo } from "react";
import { useGame, Chart, money } from "../components/ui";
import { useView } from "../components/navigation";
import { Periods } from "../components/Periods";
import { Directory } from "../components/Directory";
import { classifySegments, manufacturerOf } from "../engine/companySegments";
import { indexPosition } from "../engine/stockIndex";
import {
  historyBounds,
  historyGroups,
  historySpan,
  historyWindow,
  spanLabel,
} from "../engine/history";
import { sharePrice, yen } from "../engine/stocks";
import { fmt, weekName } from "./Stocks";

type Point = { week: number; value: number; series: number };
export function comparableReturn(
  points: readonly Point[],
  from: number,
  to: number,
) {
  const rows = points.filter((p) => p.week >= from && p.week <= to);
  if (
    to <= from ||
    rows.length !== to - from + 1 ||
    rows[0]?.week !== from ||
    rows.some((r, i) => r.week !== from + i || r.series !== rows[0].series) ||
    rows[0].value <= 0 ||
    !rows.every((r) => Number.isFinite(r.value))
  )
    return null;
  return (rows.at(-1)!.value / rows[0].value - 1) * 100;
}
const pct = (v: number | null) =>
  v == null ? "—" : (v > 0 ? "+" : "") + fmt(v) + "%";

export function SectorIndexView({
  choose,
}: {
  choose?: (id: number) => ReactNode;
}) {
  const { g } = useGame(),
    index = g.economy.sectorIndex;
  const data = useMemo(() => {
    const sectors = new Set(Object.keys(index?.sectors ?? {}));
    const members = (g.economy.exchange ?? []).flatMap((x, id) => {
      const key = manufacturerOf(id, g.companies.length);
      const official = index
        ? index.adopted[key]
        : x.listed
          ? classifySegments(
              x.publicSegments
                ?.filter((p) => p.published <= g.week && p.last <= p.published)
                .at(-1),
            ).industry
          : undefined;
      if (!official || official === "複合" || official === "不明") return [];
      const status = indexPosition(g, id);
      const active = status.listed && status.qty > 0 && status.price > 0;
      sectors.add(official);
      const candles = x.bars.filter((c) => c.week <= g.week - 1);
      const last = candles.at(-1),
        prior = candles.at(-2);
      const change =
        active &&
        last?.week === g.week - 1 &&
        prior?.week === last.week - 1 &&
        prior.close > 0
          ? (last.close / prior.close - 1) * 100
          : null;
      return [
        {
          id,
          x,
          name: g.companies[id]?.name ?? g.name,
          industry: official,
          active,
          change,
          cap: active ? status.qty * status.price : null,
        },
      ];
    });
    return {
      members,
      sectors: [...sectors].sort((a, b) => a.localeCompare(b, "ja")),
    };
  }, [g, index]);
  const [key, select] = useView("sectorIndexSelected", "");
  const [range, setRange] = useView("sectorIndexRange", 13);
  const [end, setEnd] = useView<number | undefined>(
    "sectorIndexEnd",
    undefined,
  );
  const [tab, setTab] = useView("sectorIndexPart", 0);
  const field = data.sectors.includes(key) ? key : data.sectors[0];
  const sector = field ? index?.sectors[field] : undefined;
  const points = sector?.points.filter((p) => p.series === sector.series) ?? [];
  const last = points.at(-1);
  const bounds = points.length
    ? historyBounds(range, points[0].week, last!.week, end)
    : undefined;
  const span = bounds ? historySpan(range, bounds, points[0].week) : 1;
  const visible = bounds ? historyWindow(points, (p) => p.week, bounds) : [];
  const aggregate = bounds
    ? historyGroups(visible, (p) => p.week, span).map((s) => s.at(-1)!)
    : [];
  const members = data.members.filter((m) => m.industry === field);
  const active = members.filter((m) => m.active);
  const calculating =
    !!sector?.divisor && !!index && active.length >= 3 && !last?.terminal;
  // Compare each industry and broad market on the exact selected series dates.
  // No interpolation, no comparisons across a series break.
  const from = visible[0]?.week,
    to = visible.at(-1)?.week;
  const changeFor = (list: readonly Point[]) =>
    from == null || to == null ? null : comparableReturn(list, from, to);
  const comparisons = [
    ["総合", changeFor(g.economy.stockIndex?.points ?? [])] as const,
    ...data.sectors.map(
      (k) => [k, changeFor(index?.sectors[k]?.points ?? [])] as const,
    ),
  ];
  if (!field)
    return (
      <article>
        公表済みの正式業界分類を集計中です。旧セーブの履歴は補いません。
      </article>
    );
  return (
    <div className="sectorIndexView">
      <div className="directory">
        <label>
          業界{" "}
          <select
            aria-label="業界指数の業界"
            value={field}
            onChange={(e) => {
              select(e.target.value);
              setEnd(undefined);
            }}
          >
            {data.sectors.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <strong>
          {calculating && last ? fmt(last.value) : "指数算出停止"}
        </strong>
        <small>
          取引可能 {active.length}社　時価総額{" "}
          {money(active.reduce((sum, m) => sum + (m.cap ?? 0), 0))}
        </small>
      </div>
      {!calculating && (
        <p className="capitalScreenerNote">
          3銘柄未満・観測不足・休止中は指数を算出しません。参考の構成銘柄と時価総額・個別騰落のみ。再開は別系列100です。
        </p>
      )}
      {index && (
        <small>
          構成は{weekName(index.lastWeek)}
          の採用分。時価総額は現在の取引可能銘柄の参考値。
        </small>
      )}
      <div className="tabs" aria-label="業界指数の表示">
        {["指数チャート", "同期間比較", "構成銘柄"].map((t, i) => (
          <button
            type="button"
            key={t}
            aria-pressed={tab === i}
            className={tab === i ? "on" : ""}
            onClick={() => setTab(i)}
          >
            {t}
          </button>
        ))}
      </div>
      {tab !== 2 && (
        <>
          <Periods
            value={range}
            onChange={setRange}
            weeks={[13, 52]}
            first={points[0]?.week}
            last={last?.week}
            end={end}
            onEnd={setEnd}
            grain={spanLabel(span)}
            longLabel="全期間"
          />
          {tab === 0 &&
            (aggregate.length ? (
              <>
                {!calculating && (
                  <small>
                    休止前の最後の系列（参考履歴。現在値ではありません）
                  </small>
                )}
                <Chart
                  data={aggregate.map((p) => p.value)}
                  labels={[
                    weekName(aggregate[0].week),
                    weekName(aggregate.at(-1)!.week),
                  ]}
                />
                <small>
                  時価総額加重・基準100。構成変更中立、配当再投資なし。表示は単一系列、欠測前とつなぎません。
                </small>
              </>
            ) : (
              <article>比較可能な業界指数の実測記録がありません。</article>
            ))}
          {tab === 1 && (
            <>
              <small>
                {from != null && to != null
                  ? `同一期間：第${from}〜${to}週（期間初100）`
                  : "同期間の観測なし"}
                。欠測または異なる系列の比較は—。
              </small>
              <Directory
                data={comparisons}
                search={(r) => r[0]}
                values={(r) => [r[0], r[1], r[1] == null ? null : 100 + r[1]]}
                titles="指数 同期間騰落率(%) 期間初100の末値"
                row={(r) => [
                  r[0],
                  pct(r[1]),
                  r[1] == null ? "—" : fmt(100 + r[1]),
                ]}
              />
            </>
          )}
        </>
      )}
      {tab === 2 && (
        <>
          <small>
            前週末に採用した業界の企業。少数でも参考表示し、指数とは区別します。
          </small>
          <Directory
            data={members}
            search={(m) => m.name}
            values={(m) => [
              m.name,
              m.active ? yen(m.x) : null,
              m.cap,
              m.change,
            ]}
            titles="構成銘柄 現在株価(円/株) 時価総額(万円) 確定前週比(%)"
            row={(m) => [
              choose ? choose(m.id) : m.name,
              m.active ? sharePrice(m.x) : "停止",
              m.cap == null ? "—" : money(m.cap),
              pct(m.change),
            ]}
          />
        </>
      )}
    </div>
  );
}
