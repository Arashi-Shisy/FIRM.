import { tradeLineReport } from "./tradeReport";
import { lines } from "../engine/portfolio";
import { completedNotice, activityText } from "./display";
import { managerOf } from "../engine/economy";
import { fame } from "../engine/publicity";
import { finished } from "../engine/publicity";
import { Periods } from "../components/Periods";
import {
  historyBounds,
  historySpan,
  historyWindow,
  spanLabel,
} from "../engine/history";
import { A } from "../engine/accounting";
import { closedStatements } from "../engine/accounting";
import { longCandles, yen } from "../engine/stocks";
import { useState } from "react";
import { Chart, Panel, useGame, money } from "../components/ui";
import { Delta, Mix, Crest } from "../components/Visual";
import type { Unit } from "../engine";
export const important = (s: string) =>
  /入社|辞退|交渉終了|不足|なし|完了|不成立|退職|転職|独立|引退|満了|対案|契約成立|流出|上場/.test(
    s,
  );
export function state(u: Unit) {
  const tasks = lines(u.task);
  if (tasks.length > 1 && u.ids.length) {
    const rows = tasks.map((t) => tradeLineReport(u, t));
    if (rows.some((r) => r.issue)) return 2;
    if (rows.some((r) => r.qty > 0)) return 0;
  }
  return !u.ids.length ||
    /不足|なし|不成立/.test(u.status ?? "") ||
    lines(u.task).some((t) => tradeLineReport(u, t).issue)
    ? 2
    : !u.task ||
        /次週から|休止|対案|満了|不一致|在庫充足|待機|終了済み/.test(
          u.status ?? "",
        ) ||
        (u.task.role === 4 && !!u.task.campaign?.result) ||
        (u.task.role === 1 && (u.task.target === 0 || u.task.stock === 0)) ||
        (u.task.role === 0 && u.task.done) ||
        (u.task.role === 5 && finished(u.task))
      ? 1
      : 0;
}
export function Overview() {
  const { g, go, open } = useGame();
  const [series, set] = useState(2);
  const [period, setPeriod] = useState(13);
  const [end, setEnd] = useState<number>();
  const stock = g.economy.exchange!.at(-1)!;
  const isStock = series === 3;
  const first = isStock
    ? (stock.archive?.[0]?.week ?? stock.bars[0]?.week ?? g.week)
    : (g.book?.quarters[0]?.[A.Count] ?? g.history[0]?.week ?? g.week);
  const last = isStock
    ? (stock.bars.at(-1)?.week ?? g.week)
    : (g.book?.weeks.at(-1)?.[A.Count + 1] ?? g.history.at(-1)?.week ?? g.week);
  const bounds = historyBounds(period, first, last, end);
  const weeklyFirst = isStock
    ? (stock.bars[0]?.week ?? Infinity)
    : (g.book?.weeks[0]?.[A.Count] ?? g.history[0]?.week ?? Infinity);
  const span =
    !g.book && !isStock ? 1 : historySpan(period, bounds, weeklyFirst);
  const rows = isStock
    ? []
    : g.book
      ? historyWindow(
          closedStatements(g.book, span)
            .reverse()
            .map((r) => ({
              week: r.last,
              sales: r.sales,
              net: r.net,
              cash: r.end[A.Cash],
            })),
          (r) => r.week,
          bounds,
        )
      : historyWindow(
          g.history.filter((r) => series !== 1 || r.accrual),
          (r) => r.week,
          bounds,
        );
  const bars = isStock
    ? historyWindow(
        span === 1 ? stock.bars : longCandles(stock, span),
        (b) => b.week,
        bounds,
      )
    : [];
  const data = isStock
    ? bars.map((b) => yen(stock, b.close))
    : rows.map((r) => [r.sales, r.net, r.cash][series]);
  const counts = [0, 0, 0];
  for (const u of g.units) counts[state(u)]++;
  const changes = g.history.at(-1)?.log.filter(important) ?? [];
  const free = g.people.filter(
    (p, i) => p.hired && !p.unit && !managerOf(g, i),
  ).length;
  return (
    <div className="grid">
      <Panel
        title={
          <>
            <Crest name={g.name} />
            {g.name}　業績推移
          </>
        }
        action={<button onClick={() => go("finance")}>財務諸表</button>}
      >
        <div className="tabs">
          {[
            spanLabel(span) + "売上高(万円)",
            spanLabel(span) + "純利益(万円)",
            "期末現預金(万円)",
            ...(g.economy.listed ? ["株価（円/株）"] : []),
          ].map((s, i) => (
            <button
              key={i}
              className={series === i ? "on" : ""}
              onClick={() => {
                set(i);
                setEnd(undefined);
              }}
            >
              {s}
            </button>
          ))}
        </div>
        <Periods
          value={period}
          onChange={setPeriod}
          first={first}
          last={last}
          end={end}
          onEnd={setEnd}
          grain={spanLabel(span)}
          longLabel={last - first + 1 > 260 ? "全期間・年度" : "全期間・四半期"}
        />
        {data.length > 1 ? (
          <Chart
            data={data}
            labels={[
              "通算" +
                (series === 3 ? bars : rows)[0].week +
                "週　" +
                data[0].toLocaleString(),
              "通算" +
                (series === 3 ? bars : rows).at(-1)!.week +
                "週　" +
                data.at(-1)!.toLocaleString() +
                (series === 3 ? " 円/株" : " 万円"),
            ]}
          />
        ) : (
          <article>
            <h2>
              {data.length
                ? series === 3
                  ? data[0] + " 円/株"
                  : money(data[0])
                : series === 3
                  ? "株価未集計"
                  : "初回決算前"}
            </h2>
            第2週の決算後から推移を表示
          </article>
        )}
      </Panel>
      <Panel
        title="稼働状況"
        action={<button onClick={() => go(7)}>サプライチェーン</button>}
      >
        <Mix
          parts={[
            ["稼働", counts[0]],
            ["待機・完了", counts[1]],
            ["要確認", counts[2]],
          ]}
        />
        <div className="directory">
          <button onClick={() => go("units")}>
            ユニット {g.units.length}
            <Delta now={g.units.length} prev={g.history.at(-2)?.units} />
          </button>
          <button onClick={() => go("free")}>未配属 {free} 名</button>
          <button onClick={() => go("products")}>
            自社製品 {g.items.filter((x) => x.own).length}
          </button>
        </div>
        <small>
          未配属は管理職を除く。信頼度（ブランド）{g.brand} ・
          企業認知度（知名度）{Math.round(fame(g))}（各0〜100点）
        </small>
        <h3>
          前週の重要事項（警告・完了・人事等の抜粋）　{changes.length}
          <aside />
          <button onClick={() => go("latest")}>週次報告</button>
        </h3>
        <article>
          {changes.slice(0, 4).map((s, i) => (
            <div key={i} className={completedNotice(s) ? "enough" : "warn"}>
              {activityText(s)}
            </div>
          ))}
          {!g.units.length ? (
            <button onClick={() => open({ kind: "team" })}>
              最初のユニットを編成
            </button>
          ) : !changes.length ? (
            "特記事項なし"
          ) : null}
        </article>
      </Panel>
    </div>
  );
}
