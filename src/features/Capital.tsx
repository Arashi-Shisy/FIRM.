import { useState } from "react";
import { useView } from "../components/navigation";
import { Panel, money, useGame } from "../components/ui";
import { Directory } from "../components/Directory";
import {
  offerQuote,
  ipoReference,
  percent,
  outstanding,
  owner,
  shares,
  type Offer,
} from "../engine/stocks";
import { equityRelationship, ownershipGraph } from "../engine/ownership";
import { cashPlan } from "../engine/accounting";
import { Hint } from "./Guide";
import { adviceText } from "./advice";
import { fmt, weekName } from "./Stocks";

export function Investors() {
  const { g } = useGame(),
    e = g.economy;
  const [id, set] = useView("investorId", 0),
    [part, setPart] = useView("investorPart", 0),
    v = e.investors[id];
  const holdings = e.exchange!.flatMap((x, i) =>
    x.funds[id]
      ? [{ id: i, name: g.companies[i]?.name ?? g.name, x, q: x.funds[id] }]
      : [],
  );
  return (
    <div className="capitalList">
      <div className="tabs">
        {["投資家一覧", "保有銘柄"].map((label, i) => (
          <button
            key={label}
            type="button"
            className={part === i ? "on" : ""}
            onClick={() => setPart(i)}
          >
            {label}
          </button>
        ))}
      </div>
      {part === 0 && (
        <Directory
          memoryKey="investorList"
          data={e.investors}
          own={(_, i) => (e.exchange?.[owner(g)]?.funds[i] ?? 0) > 0}
          ownLabel="自社株の保有者のみ"
          search={(v) => [v.name, v.profile?.style, v.profile?.kind].join(" ")}
          titles="投資家 区分 方針 現預金(万円)"
          row={(v, i) => [
            <button
              onClick={() => {
                set(i);
                setPart(1);
              }}
            >
              {v.name}
            </button>,
            v.profile?.kind,
            v.profile?.style,
            money(v.budget),
          ]}
        />
      )}
      {part === 1 && (
        <>
          <h3>
            {v.name}　現預金 {money(v.budget)}　上場株式{" "}
            {money(
              holdings.reduce(
                (sum, { x, q }) => sum + (x.listed ? q * x.price : 0),
                0,
              ),
            )}
          </h3>
          <Directory
            key={id}
            memoryKey={"investorHoldings:" + id}
            data={holdings}
            own={(a) => a.id === owner(g)}
            ownLabel="自社株のみ"
            search={(a) => a.name}
            titles="保有銘柄 株数 持株比率 評価額(万円)"
            row={({ name, x, q }) => [
              name,
              fmt(shares(x, q)),
              fmt(percent(x, q)) + "%",
              x.listed ? money(x.price * q) : "—",
            ]}
          />
        </>
      )}
    </div>
  );
}

export function Capital({ id }: { id: number }) {
  const { g } = useGame(),
    e = g.economy,
    stocks = e.exchange!,
    x = stocks[id];
  const graph = ownershipGraph(stocks),
    parent = graph.parent.get(id);
  const name = (i: number) => g.companies[i]?.name ?? g.name;
  const [open, set] = useState(false);
  const history = x.capitalHistory ?? [];
  return (
    <Panel title={name(id) + "　資本関係"}>
      <p>
        親会社　{parent == null ? "なし" : name(parent)}　自社から見た区分　
        {equityRelationship(x, owner(g))}
      </p>
      {!x.listed && (
        <p>
          株主構成　創業者 {fmt(percent(x, x.founder))}%　投資家合計{" "}
          {fmt(
            percent(
              x,
              x.funds.reduce((a, b) => a + b, 0),
            ),
          )}
          %　
          {Object.entries(x.holders)
            .filter(([, h]) => h.qty)
            .map(([i, h]) => name(+i) + " " + fmt(percent(x, h.qty)) + "%")
            .join("・")}
        </p>
      )}
      <Directory
        data={graph.investments.get(id) ?? []}
        titles="出資先 直接持株比率 区分"
        search={name}
        row={(i) => [
          name(i),
          fmt(percent(stocks[i], stocks[i].holders[id].qty)) + "%",
          equityRelationship(stocks[i], id),
        ]}
      />
      {id !== owner(g) && e.firms[id]?.book.failed == null && (
        <>
          <button onClick={() => set(!open)}>
            {open
              ? "試算を閉じる"
              : x.listed
                ? "条件付き公開買付"
                : "相対交渉を開始"}
          </button>
          {open && <Proposal id={id} />}
        </>
      )}
      {history.length > 0 && (
        <Directory
          titles="時期 資本政策・交渉結果"
          data={history.slice().reverse()}
          search={(v) => v.text}
          row={(v) => [weekName(v.week), v.text]}
        />
      )}
    </Panel>
  );
}

function Proposal({ id }: { id: number }) {
  const { g, dispatch } = useGame(),
    x = g.economy.exchange![id],
    n = outstanding(x);
  const ref = x.listed ? x.price : ipoReference(g, id);
  const [price, bid] = useState(Math.ceil(ref * 1.3)),
    [qty, set] = useState(Math.floor(n / 2) + 1),
    [minimum, min] = useState(Math.ceil(n * 0.2));
  const cmd: Offer = { type: "acquire", target: id, price, qty, minimum };
  let result,
    reason = "";
  try {
    result = offerQuote(g, cmd);
    reason = result.reason;
  } catch (err) {
    reason = (err as Error).message;
  }
  const spare = cashPlan(g).forecast - (result?.amount ?? 0);
  return (
    <article>
      <p>
        {x.listed
          ? "市場時価総額"
          : "交渉用参考企業価値（非公開決算の開示なし）"}{" "}
        {money(ref * n)}　基準 {fmt(ref)}万円／単位　1単位 {fmt(shares(x, 1))}
        株　流通 {fmt(n)}単位
      </p>
      <label>
        買付価格（万円／単位）
        <input
          type="number"
          min={Math.ceil(ref)}
          value={price || ""}
          onChange={(e) => bid(+e.target.value)}
        />
      </label>
      <label>
        希望取得数（単位）
        <input
          type="number"
          min={1}
          value={qty || ""}
          onChange={(e) => set(+e.target.value)}
        />
      </label>
      <label>
        最低取得数（単位）
        <input
          type="number"
          min={1}
          value={minimum || ""}
          onChange={(e) => min(+e.target.value)}
        />
      </label>
      {result && (
        <p>
          プレミアム {fmt(result.premium * 100)}%　応募見込{" "}
          {result.sellers.length}者・{result.qty}単位　売主への支払{" "}
          {money(result.amount)}　取得後 {fmt(result.ratio)}%
        </p>
      )}
      <Hint
        text={
          reason ||
          adviceText(
            spare < 0
              ? "運転資金を確保できるまで取得は見送りましょう。"
              : result!.ratio > 50
                ? "過半数を確保できます。対象企業は独立して営業を続けます。"
                : "子会社化には50%超が必要です。",
            "取得後の計画支出反映後は約" + money(spare) + "。",
          )
        }
      />
      <button disabled={!!reason} onClick={() => dispatch(cmd)}>
        提示条件で取得
      </button>
    </article>
  );
}
