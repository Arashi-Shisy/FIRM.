import { Periods } from "../components/Periods";
import { historyBounds, historyWindow, spanLabel } from "../engine/history";
import { AssetLedger } from "./TradeAssets";
import { gameDate } from "./display";
import { useView } from "../components/navigation";
import { cutoff } from "../engine/stocks";
import { Delta } from "../components/Visual";
import { useState } from "react";
import {
  A,
  assets,
  cashPlan,
  liabilities,
  equity,
  metrics,
  playerBook,
  statements,
  type Period,
  type Statement,
} from "../engine/accounting";
import { Chart, Panel, Table, useGame, money } from "../components/ui";
import { banks, calendar } from "../engine/economy";

function lines(
  r: Statement,
  tab: number,
  prior?: Statement,
): Record<string, number | null> {
  const { start, end, d } = r;
  switch (tab) {
    case 0:
      return {
        売上高: r.sales,
        売上原価: d[A.Cost],
        売上総利益: r.gross,
        人件費: d[A.Wages],
        研究開発費: d[A.Research],
        広告宣伝費: d[A.Ads],
        減価償却費: d[A.Depreciation],
        棚卸評価損: d[A.Loss],
        その他販管費: d[A.Admin],
        営業利益: r.operating,
        支払利息: d[A.Interest],
        設備売却損: d[A.Disposal],
        有価証券売却損益: -d[A.Gain],
        受取配当金: -d[A.Income],
        "経常利益・税引前利益": r.ordinary,
        法人税: d[A.Tax],
        当期純利益: r.net,
      };
    case 1:
      return {
        現金及び預金: end[A.Cash],
        売掛金: end[A.Receivable],
        棚卸資産: end[A.Inventory],
        有価証券: end[A.Securities],
        固定資産: end[A.Plant],
        資産合計: assets(end),
        買掛金: -end[A.Payable],
        未払金: -end[A.Unpaid],
        借入金: -end[A.Loan],
        負債合計: liabilities(end),
        資本金: -end[A.Capital],
        利益剰余金: -end[A.Retained],
        自己株式: -end[A.Treasury],
        純資産合計: equity(end),
        "負債・純資産合計": equity(end) + liabilities(end),
      };
    case 2:
      return {
        期首現金残高: start[A.Cash],
        当期純利益: r.net,
        減価償却費: d[A.Depreciation],
        "売掛金の増減（増加は−）": -d[A.Receivable],
        "棚卸資産の増減（増加は−）": -d[A.Inventory],
        買掛金等の増減: -d[A.Payable] - d[A.Unpaid],
        投資損益の振替: d[A.Gain] + d[A.Income] + d[A.Disposal],
        営業活動によるCF: r.operatingCF,
        "設備投資・売却": -d[A.Plant] - d[A.Depreciation] - d[A.Disposal],
        株式売買: -d[A.Securities] - d[A.Gain],
        受取配当金: -d[A.Income],
        投資活動によるCF: r.investingCF,
        自己株式取得: -d[A.Treasury] - d[A.Retained],
        "借入・元本返済": -d[A.Loan],
        増資: -d[A.Capital],
        配当金: -d[A.Dividend],
        財務活動によるCF: r.financingCF,
        現金増減額: d[A.Cash],
        期末現金残高: end[A.Cash],
      };
    default:
      return metrics(r, prior);
  }
}
function periodName(r: Statement, span: Period) {
  const year = 2026 + Math.floor((r.first - 1) / 52);
  const weeks = r.last - r.first + 1;
  return span === 1
    ? r.first <= 0
      ? "開始" + (1 - r.first) + "週前"
      : gameDate(r.first)
    : (span === 13 ? calendar(r.first) : year + "年度") + "（" + weeks + "週）";
}
const format = (n?: number | null) =>
  n == null
    ? "—"
    : (n || 0).toLocaleString("ja-JP", { maximumFractionDigits: 2 });
export function Financials({ company = -1 }: { company?: number }) {
  const { g } = useGame();
  const [range, setRange] = useState(company < 0 ? 13 : 104);
  const [span, setSpan] = useView<Period>(
      company < 0 ? "span" : undefined,
      company < 0 ? 1 : 13,
    ),
    [tab, select] = useView(company < 0 ? "statement" : undefined, 0),
    [week, pick] = useState<number>(),
    [peer, compare] = useState(company < 0 ? 0 : -1),
    [query, search] = useState(""),
    [trend, plot] = useState("");
  const [ledgerView, setLedgerView] = useState(0);
  const book = g.book ?? playerBook(g);
  const reports = (i: number) =>
    i < 0
      ? statements(book, span, g.week)
      : g.economy.exchange?.[i]?.listed
        ? statements(g.economy.firms[i].book, span, g.week).filter(
            (r) => r.last <= cutoff(g.week),
          )
        : [];
  const series = reports(company),
    others = reports(peer);
  const index = Math.max(
    0,
    series.findIndex((r) => r.first === week),
  );
  const r = series[index];
  if (!r)
    return (
      <Panel title="財務諸表">
        <article>
          {company < 0
            ? "最初の週次決算後に表示します。"
            : "公表済みの決算がありません。"}
        </article>
      </Panel>
    );
  const name = (i: number) => (i < 0 ? g.name : g.companies[i].name);
  const other = others.findIndex(
    (x) => x.first === r.first && x.last === r.last,
  );
  const values = (data: Statement[], i: number) =>
    i >= 0 && data[i] ? lines(data[i], tab, data[i + 1]) : undefined;
  const current = lines(r, tab, series[index + 1]),
    previous = values(series, index + 1),
    comparison = values(others, other);
  const field = trend in current ? trend : Object.keys(current)[0];
  const candidates = [-1, ...g.companies.map((_, i) => i)].filter(
    (i) =>
      i !== company &&
      (i < 0 || g.economy.exchange?.[i]?.listed) &&
      name(i).includes(query.trim()),
  );
  const first = series.at(-1)!.last,
    latest = series[0].last;
  const bounds = historyBounds(range, first, r.last, r.last);
  const trendData = historyWindow(
    series.slice(index),
    (x) => x.last,
    bounds,
  ).map((x, i) => ({ r: x, v: lines(x, tab, series[index + i + 1])[field] }));
  const missing = trendData.findIndex((p) => p.v == null);
  const points = trendData
    .slice(0, missing < 0 ? trendData.length : missing)
    .reverse();
  return (
    <section className="financialSheet" data-ledger-view={ledgerView}>
      <h3>{name(company)}　｜　財務諸表（万円）・経営指標は項目別単位</h3>
      <div className="tabs">
        {["損益計算書", "貸借対照表", "キャッシュフロー", "経営指標"].map(
          (n, i) => (
            <button
              key={n}
              className={tab === i ? "on" : ""}
              onClick={() => select(i)}
            >
              {n}
            </button>
          ),
        )}
      </div>
      <div className="directory financePeriodControls">
        <select
          aria-label="集計単位"
          value={span}
          onChange={(e) => {
            setSpan(+e.target.value as Period);
            setRange(
              +e.target.value === 1 ? 13 : +e.target.value === 13 ? 104 : 520,
            );
            pick(undefined);
          }}
        >
          <option value="1">週次</option>
          <option value="13">四半期</option>
          <option value="52">年度</option>
        </select>
        <select
          aria-label="対象期間"
          value={r.first}
          onChange={(e) => pick(+e.target.value)}
        >
          {series.map((x) => (
            <option key={x.first} value={x.first}>
              {periodName(x, span)}
              {x.last === g.week ? "・未決算" : ""}
            </option>
          ))}
        </select>
      </div>
      <div className="tabs financeNarrowTabs" aria-label="財務諸表の表示切替">
        {["明細", "推移", "比較設定"].map((label, i) => (
          <button
            key={label}
            type="button"
            className={ledgerView === i ? "on" : ""}
            aria-pressed={ledgerView === i}
            onClick={() => setLedgerView(i)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="directory financeComparisonControls">
        <input
          type="search"
          aria-label="比較企業を検索"
          placeholder="比較企業を検索"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label="比較企業"
          value={peer}
          onChange={(e) => compare(+e.target.value)}
        >
          {[...new Set([peer, ...candidates.slice(0, 15)])].map((i) => (
            <option value={i} key={i}>
              {name(i)}
            </option>
          ))}
        </select>
        {company >= 0 && (
          <button
            type="button"
            onClick={() => {
              search("");
              compare(-1);
            }}
          >
            自社と比較
          </button>
        )}
        <button
          type="button"
          className="filterReset"
          disabled={!query && peer === (company < 0 ? 0 : -1)}
          onClick={() => {
            search("");
            compare(company < 0 ? 0 : -1);
          }}
        >
          比較条件リセット
        </button>
        <small>候補 {candidates.length} 社（先頭15社）</small>
      </div>
      <div className="analysisPair ledger financeLedger" data-view={ledgerView}>
        <div className="financeRows">
          <Table
            titles={[
              "項目",
              "対象期",
              "前期",
              name(peer).replace(/\s/g, "　") + "（同期間）",
            ].join(" ")}
            rows={Object.entries(current).map(([label, value]) => [
              <button
                type="button"
                className={
                  "statement " +
                  (/合計|総利益|営業利益|当期純利益|活動によるCF|期末現金/.test(
                    label,
                  )
                    ? "subtotal "
                    : tab === 3
                      ? ""
                      : "indent ") +
                  (field === label ? "on" : "")
                }
                onClick={() => plot(label)}
              >
                {label}
              </button>,
              <b>
                {format(value)}
                {tab === 3 && (
                  <Delta
                    now={value ?? undefined}
                    prev={previous?.[label] ?? undefined}
                  />
                )}
              </b>,
              format(previous?.[label]),
              format(comparison?.[label]),
            ])}
          />
          <details className="financeFoot">
            <summary>表示の前提（項目を選択すると推移を表示）</summary>
            <small>
              期間が異なる比較先や算出できない値は「—」で表示します。
              {tab === 3 && (
                <span title="ROIC＝営業利益×（1−仮定税率20%）÷平均投下資本">
                  ROE・ROA・ROIC・回転率は選択期間の実績（年換算なし）
                </span>
              )}
            </small>
          </details>
        </div>
        <div className="financeTrend">
          <h3>
            {field}　{format(current[field])}
          </h3>
          <Periods
            value={range}
            onChange={setRange}
            first={first}
            last={latest}
            end={r.last}
            onEnd={(end) =>
              pick(
                end == null
                  ? undefined
                  : (series.find((x) => x.last <= end)?.first ??
                      series.at(-1)!.first),
              )
            }
            grain={spanLabel(span)}
            longLabel={"全期間・" + spanLabel(span)}
          />
          <small>
            週次の保存範囲より前は、四半期・年度を選択してください。
          </small>
          {points.length > 1 && points.every((p) => p.v != null) ? (
            <Chart
              data={points.map((p) => p.v!)}
              labels={[
                periodName(points[0].r, span) + "　" + format(points[0].v),
                periodName(points.at(-1)!.r, span) +
                  "　" +
                  format(points.at(-1)!.v),
              ]}
            />
          ) : (
            <article>連続した実績が2期以上あるとグラフを表示します。</article>
          )}
        </div>
      </div>
    </section>
  );
}
export function Capital() {
  const { g } = useGame();
  const [cashView, setCashView] = useState(0);
  const {
    payable,
    receivable,
    wages,
    interest,
    maintenance,
    research,
    advertising,
    recruiting,
    activities,
    contractIn,
    contractOut,
    creditIn,
    creditOut,
    fixedForecast,
    contractForecast,
    operating,
    spotOut,
    spotCreditOut,
    unquotedItems,
    forecast,
  } = cashPlan(g);
  return (
    <section className="financeCashPlan">
      <h3>
        資金計画　見込残高{" "}
        <b className={forecast < 0 ? "warn" : ""}>{money(forecast)}</b>
      </h3>
      <div className="tabs financeNarrowTabs" aria-label="資金計画の表示切替">
        {["内訳", "試算の前提"].map((label, i) => (
          <button
            key={label}
            type="button"
            className={cashView === i ? "on" : ""}
            aria-pressed={cashView === i}
            onClick={() => setCashView(i)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="analysisPair financeCashBody" data-view={cashView}>
        <div className="financeRows">
          <Table
            titles="項目 金額(万円)"
            rows={[
              ["現在の現預金", money(g.cash)],
              ["売掛金回収予定", money(receivable)],
              ["買掛金支払予定", money(-payable)],
              ["給与", money(-wages)],
              ["利息・設備維持費", money(-interest - maintenance)],
              ["確定支払い後の残高", money(fixedForecast)],
              ["開発費", money(-research)],
              ["広報費・IR", money(-advertising)],
              ["採用活動費", money(-recruiting)],
              ["計画支出合計", money(-activities)],
              ["契約の即時決済見込（差引）", money(contractIn - contractOut)],
              ["活動・契約反映後の残高", money(contractForecast)],
              ["計画操業費（上限目安）", money(-operating)],
              ["スポット即時仕入見込", money(-spotOut)],
              [
                "変動費反映後の見込残高",
                <b className={forecast < 0 ? "warn" : ""}>{money(forecast)}</b>,
              ],
            ]}
          />
        </div>
        <article className="financeTrend">
          <h4>試算の前提</h4>
          <p className={forecast < 0 ? "warn" : ""}>
            {fixedForecast < 0
              ? "確定支払いに不足する見込みです。週末に現金が不足すると黒字でも倒産します。"
              : forecast < 0
                ? "計画支出の全額を賄えない見込みです。生産・仕入・活動の一部が休止する可能性があります。"
                : "確定支払い、活動、契約と変動費の見込みを反映しています。"}
            契約の即時決済は入金{money(contractIn)}・出金{money(contractOut)}
            を全量履行と仮定します。操業費は計画数量を全量生産した場合の上限目安、スポットは担当・需要・在庫・契約と取引先条件から推計した即時仕入のみ。
            新たな掛取引は翌週回収{money(creditIn)}・支払
            {money(creditOut + spotCreditOut)}（うちスポット
            {money(spotCreditOut)}
            ）。 スポット販売・店頭売上・税金等は含みません。
            {unquotedItems > 0 &&
              ` ${unquotedItems}品目で必要量の一部または全量の見積が未確認です。`}
          </p>
        </article>
      </div>
    </section>
  );
}

// Independent subpanes keep bank controls and facility actions near the top.
export function BankEquipment({
  tab,
  select,
}: {
  tab: number;
  select: (id: number) => void;
}) {
  const { g, dispatch, open, go } = useGame();
  const names = ["銀行", "資金計画", "設備・店舗"];
  return (
    <div className="bankWorkspace">
      <div className="tabs bankTabs" aria-label="銀行・設備の表示切替">
        {names.map((name, i) => (
          <button
            key={name}
            className={tab === i ? "on" : ""}
            aria-pressed={tab === i}
            onClick={() => select(i)}
          >
            {name}
          </button>
        ))}
        <aside />
        <button onClick={() => go("market")}>株式投資へ</button>
        <button onClick={() => go("capital")}>資本政策へ</button>
      </div>
      {tab === 0 ? (
        <Panel title="銀行">
          <div className="waterfall">
            <div>
              <small>現預金</small>
              <strong>{money(g.cash)}</strong>
            </div>
            <div>
              <small>借入残高</small>
              <strong>{money(g.debt)}</strong>
            </div>
            <div>
              <small>借入限度額</small>
              <strong>{money(5000)}</strong>
            </div>
            <div>
              <small>週利（万円単位で切り上げ）</small>
              <strong>
                {((g.economy.rate - 3 * g.economy.bank) / 100).toFixed(2)}%
              </strong>
            </div>
          </div>
          <article className="bankControls">
            <label>
              借入先（完済後に変更可）
              <select
                disabled={g.debt > 0 || !!g.book?.failed}
                value={g.economy.bank}
                onChange={(e) =>
                  dispatch({ type: "lender", id: +e.target.value })
                }
              >
                {banks.map((b, i) => (
                  <option key={b} value={i}>
                    {b}　週利 {((g.economy.rate - 3 * i) / 100).toFixed(2)}%
                  </option>
                ))}
              </select>
            </label>
            <div className="tabs">
              <button
                className="primary"
                disabled={!!g.book?.failed}
                onClick={() => open({ kind: "loan" })}
              >
                借り入れる
              </button>
              <button
                disabled={!!g.book?.failed}
                onClick={() => open({ kind: "repay" })}
              >
                返済する
              </button>
            </div>
          </article>
        </Panel>
      ) : tab === 1 ? (
        <Capital />
      ) : (
        <section className="assetWorkspace">
          <AssetLedger />
        </section>
      )}
    </div>
  );
}
