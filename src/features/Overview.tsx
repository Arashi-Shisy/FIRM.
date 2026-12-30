import { finished } from "../engine/publicity";
import { Periods } from "../components/Periods";
import { statements } from "../engine/accounting";
import { longCandles, yen } from "../engine/stocks";
import { useState } from "react";
import { Chart, Panel, useGame, money } from "../components/ui";
import { Delta, Mix, Crest } from "../components/Visual";
import type { Unit } from "../engine";
export const important = (s: string) =>
  /不足|なし|完了|不成立|退職|転職|独立|引退|満了|流出|上場/.test(s);
export function state(u: Unit) {
  return !u.ids.length || /不足|なし|不成立/.test(u.status ?? "")
    ? 2
    : !u.task ||
        u.status === "次週から稼働" ||
        (u.task.role === 0 && u.task.done) ||
        (u.task.role === 5 && finished(u.task))
      ? 1
      : 0;
}
export function Overview() {
  const { g, go, open } = useGame();
  const [series, set] = useState(2);
  const [period, setPeriod] = useState(13);
  const rows =
    period || !g.book
      ? g.history.slice(-period).filter((r) => series !== 1 || r.accrual)
      : statements(g.book, 13, g.week)
          .reverse()
          .map((r) => ({
            week: r.last,
            sales: r.sales,
            net: r.net,
            cash: r.end[0],
          }));
  const stock = g.economy.exchange!.at(-1)!;
  const bars = period ? stock.bars.slice(-period) : longCandles(stock);
  const data =
    series === 3
      ? bars.map((b) => yen(stock, b.close))
      : rows.map((r) => [r.sales, r.net, r.cash][series]);
  const counts = [0, 0, 0];
  for (const u of g.units) counts[state(u)]++;
  const changes = g.history.at(-1)?.log.filter(important) ?? [];
  const free = g.people.filter((p) => p.hired && !p.unit).length;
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
            "売上",
            "純利益",
            "現預金",
            ...(g.economy.listed ? ["株価（円）"] : []),
          ].map((s, i) => (
            <button
              key={i}
              className={series === i ? "on" : ""}
              onClick={() => set(i)}
            >
              {s}
            </button>
          ))}
        </div>
        <Periods
          value={period}
          onChange={setPeriod}
          longLabel={
            series === 3 && (stock.archive?.length ?? 0) > 92
              ? "全期間・年足"
              : "全期間・四半期"
          }
        />
        {data.length > 1 ? (
          <Chart
            data={data}
            labels={[
              "第" +
                (series === 3 ? bars : rows)[0].week +
                "週　" +
                data[0].toLocaleString(),
              "第" +
                (series === 3 ? bars : rows).at(-1)!.week +
                "週　" +
                data.at(-1)!.toLocaleString() +
                " 万円",
            ]}
          />
        ) : (
          <article>
            <h2>
              {data.length
                ? series === 3
                  ? data[0]
                  : money(data[0])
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
          <button onClick={() => go("free")}>ユニット外 {free} 名</button>
          <button onClick={() => go("products")}>
            自社製品 {g.items.filter((x) => x.own).length}
          </button>
        </div>
        <h3>
          前週の重要事項　{changes.length}
          <aside />
          <button onClick={() => go("latest")}>週次報告</button>
        </h3>
        <article>
          {changes.slice(0, 4).map((s, i) => (
            <div key={i} className={s.includes("完了") ? "enough" : "warn"}>
              {s}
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
