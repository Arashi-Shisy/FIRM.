import { Crest, Delta, Gauge } from "../components/Visual";
import { liabilities } from "../engine/accounting";
import { Financials } from "./Financials";
import { Directory } from "../components/Directory";
import { useState } from "react";
import { listing, staffCount } from "../engine/economy";
import {
  useGame,
  Panel,
  Table,
  Chart,
  money,
  Salary,
  Modal,
} from "../components/ui";
function weekLabel(w: number) {
  return w <= 0 ? "開始" + (1 - w) + "週前" : "第" + w + "週";
}
export function World() {
  const { g, dispatch } = useGame(),
    e = g.economy;
  const [id, set] = useState(0),
    [confirm, show] = useState(false);
  const f = e.firms[id],
    name = g.companies[id].name;
  const conditions = listing(g);
  return (
    <>
      <Panel
        title={
          "自社　｜　" +
          (e.listed ? "上場済み　株価 " + money(g.stock) : "未上場")
        }
        action={
          !e.listed && (
            <button
              disabled={conditions.some(([, a, b]) => a < b)}
              className="primary"
              onClick={() => show(true)}
            >
              IPOを実行
            </button>
          )
        }
      >
        {e.listed ? (
          <article>
            第 {e.listed} 週上場　調達額 {money(e.proceeds)}
          </article>
        ) : (
          <Table
            titles="上場条件 現在 必要 判定"
            rows={conditions.map(([label, v, min]) => [
              label,
              <>
                <Gauge value={v} max={min} />
                {v}
              </>,
              min,
              v >= min ? "達成" : "未達",
            ])}
          />
        )}
        {confirm && (
          <Modal
            title="株式公開"
            close={() => show(false)}
            ok="上場する"
            submit={() => {
              dispatch({ type: "ipo" });
              show(false);
            }}
          >
            公開価格 {money(g.stock)} で投資家1社につき最大3株を発行します。
          </Modal>
        )}
      </Panel>
      <Panel
        title={
          <span>
            株式市場　｜　景気指数 {e.demand}　市場年俸{" "}
            <Salary weekly={e.wage} />
          </span>
        }
      >
        <Directory
          data={e.firms}
          search={(c, i) =>
            [
              g.companies[i].name,
              c.ceo.name,
              ...c.products.map((id) => g.items[id].name),
            ].join(" ")
          }
          order={{
            資産順: (c) => c.assets,
            株価順: (c) => c.price,
            利益順: (c) => c.history.at(-1)!.profit,
          }}
          titles="企業 経営者 創業年 社員 資産 負債 技術 設備 株価 前週利益"
          row={(c, i) => [
            <button className={id === i ? "on" : ""} onClick={() => set(i)}>
              <Crest name={g.companies[i].name} />
              {g.companies[i].name}
            </button>,
            c.ceo.name,
            c.founded,
            staffCount(g, i),
            money(c.assets),
            money(liabilities(c.book.balance)),
            c.tech,
            c.plants,
            <>
              {money(c.price)}
              <Delta now={c.price} prev={c.history.at(-2)?.price} />
            </>,
            money(c.history.at(-1)!.profit),
          ]}
        />
      </Panel>
      <p>
        <Crest name={name} />
        {name}　前週売上順位{" "}
        {1 +
          e.firms.filter(
            (x) => x.history.at(-1)!.sales > f.history.at(-1)!.sales,
          ).length}{" "}
        / {e.firms.length} 社　
        {f.plants === 1
          ? "スタートアップ"
          : f.plants >= 8
            ? "大企業"
            : "中堅企業"}
        　経営者 {f.ceo.name}（{f.ceo.age}歳）　{f.ceo.strategy}
      </p>
      <Financials key={id} company={id} />
      <div className="grid">
        <Panel title={name + "　売上推移（万円）"}>
          <Chart
            data={f.history.map((h) => h.sales)}
            labels={[weekLabel(f.history[0].week), "前週"]}
          />
        </Panel>
        <Panel title="株価推移（万円）">
          <Chart
            data={f.history.map((h) => h.price)}
            labels={[weekLabel(f.history[0].week), "前週"]}
          />
        </Panel>
      </div>
      <div className="grid">
        <Panel title={name + "　累積販売"}>
          <Table
            titles="品目 前週 累計 市場価格指数"
            rows={f.products.map((i) => [
              g.items[i].name,
              f.lastSales[i],
              f.sold[i],
              e.prices[i],
            ])}
          />
        </Panel>
        <Panel title="投資家">
          <Table
            titles="投資家 余力 自社株保有"
            rows={e.investors.map((i) => [i.name, money(i.budget), i.shares])}
          />
        </Panel>
      </div>
      <Panel title={name + "　取引履歴（直近13週）"}>
        <div className="partner-list">
          <Directory
            titles="週 売手 買手 品目 数量"
            search={(t) => [t.from, t.to, g.items[t.item].name].join(" ")}
            data={e.trades
              .filter((t) => t.from === name || t.to === name)
              .reverse()}
            row={(t) => [
              weekLabel(t.week),
              t.from,
              t.to,
              g.items[t.item].name,
              t.qty,
            ]}
          />
        </div>
      </Panel>
    </>
  );
}
