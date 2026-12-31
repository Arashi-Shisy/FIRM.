import { GroupManagement } from "./GroupManagement";
import { StockIndexChart } from "./StockIndex";
import { Capital, Investors } from "./Capital";
import { equityRelationship } from "../engine/ownership";
import { distributionFormat } from "../engine/industries";
import { Periods } from "../components/Periods";
import {
  historyBounds,
  historySpan,
  historyWindow,
  historyGroups,
  spanLabel,
} from "../engine/history";
import { gameDate } from "./display";
import { Assets } from "./Investments";
import { useView } from "../components/navigation";
import { observedSize, sizeLabels } from "../engine/companySize";
import { RelatedNews } from "./News";
import { CompanyPeople, Executive, CompanyHistory } from "./Connections";
import { ProductLinks } from "./ProductDetails";
import { useState } from "react";
import { Crest, Delta, Gauge } from "../components/Visual";
import { Panel, Table, Chart, useGame, money, Salary } from "../components/ui";
import { listing, staffCount } from "../engine/economy";
import {
  shares,
  sharePrice,
  yen,
  cutoff,
  percent,
  valuation,
  ipoReference,
  outstanding,
  type Stock,
} from "../engine/stocks";
import { statements } from "../engine/accounting";
import { Financials } from "./Financials";
import { Directory } from "../components/Directory";
import { Details, Order, labels, fmt, weekName, type Action } from "./Stocks";

function change(x: Stock) {
  const prev = x.bars.at(-2)?.close;
  return prev ? (x.price / prev - 1) * 100 : 0;
}
export function World() {
  const { g } = useGame(),
    e = g.economy,
    stocks = e.exchange!,
    home = g.companies.length,
    own = stocks[home];
  const [id, set] = useView("company", 0),
    [tab, switchTab] = useView("marketTab", 0),
    [action, show] = useState<Action>();
  const conditions = listing(g).map(([k, v, min]): [string, number, number] => [
    k.startsWith("純資金") ? "純資金（現預金−借入金・万円）" : k,
    v,
    min,
  ]);
  const size = (i: number) => {
    const firm = e.firms[i];
    if (firm.book.closed) return "自主廃業";
    if (firm.business?.absorbed || firm.book.failed != null) return "事業停止";
    return sizeLabels[
      observedSize(g.week - 1, staffCount(g, i), firm.business, firm.history)
        .tier
    ];
  };
  const f = e.firms[id],
    name = g.companies[id]?.name ?? g.name;
  const active = stocks.filter(
    (x, i) => x.listed && e.firms[i]?.book.failed == null,
  );
  const completed = active.flatMap((x) => {
    const index = x.bars.at(-1)?.week === g.week ? -2 : -1;
    const current = x.bars.at(index),
      prior = x.bars.at(index - 1);
    return current && prior && current.week === g.week - 1
      ? [
          {
            volume: shares(x, current.volume),
            rate: 100 * (current.close / prior.close - 1),
          },
        ]
      : [];
  });
  const up = completed.filter((r) => r.rate > 0).length,
    down = completed.filter((r) => r.rate < 0).length;
  const positions = stocks.flatMap((x, i) =>
    x.holders[home] ? [{ x, h: x.holders[home], i }] : [],
  );
  const value = positions.reduce(
      (n, { x, h }) => n + (x.listed ? x.price * h.qty : h.cost),
      0,
    ),
    cost = positions.reduce((n, { h }) => n + h.cost, 0);
  const [range, setRange] = useState(104),
    [end, setEnd] = useState<number>();
  const [pane, view] = useView("pane", 0);
  const [part, detail] = useView("part", 0);
  const [peoplePart, showPeople] = useView("companyPeoplePart", 0);
  const [salesPart, showSales] = useView("companySalesPart", 0);
  const [indexOpen, showIndex] = useView("marketIndexOpen", false);
  const quarters =
    f && stocks[id]?.listed && pane === 3 && part === 1
      ? statements(f.book, 13, g.week)
          .filter((r) => r.last <= cutoff(g.week))
          .reverse()
      : [];
  const latest = quarters.at(-1)?.last ?? cutoff(g.week);
  const first = quarters[0]?.last ?? latest;
  const bounds = historyBounds(range, first, latest, end);
  const span = historySpan(range, bounds, Infinity);
  const series = historyWindow(
    span === 52
      ? historyGroups(quarters, (r) => r.last, 52).map((group) => ({
          last: group.at(-1)!.last,
          sales: group.reduce((sum, r) => sum + r.sales, 0),
          net: group.reduce((sum, r) => sum + r.net, 0),
        }))
      : quarters.map((r) => ({ last: r.last, sales: r.sales, net: r.net })),
    (r) => r.last,
    bounds,
  );
  const through = cutoff(g.week);
  const selectCompany = (i: number) => {
    set(i);
    setEnd(undefined);
    view(2);
  };
  const choose = (i: number) => (
    <button className={i === id ? "on" : ""} onClick={() => selectCompany(i)}>
      <Crest name={g.companies[i]?.name ?? g.name} />
      {g.companies[i]?.name ?? g.name}
    </button>
  );
  return (
    <div className="capitalViewport">
      <div className="tabs workspaceTabs">
        {["株式市場", "資本政策", "銘柄分析", "企業実績", "グループ経営"].map(
          (t, i) => (
            <button
              key={i}
              disabled={i === 3 && !f}
              className={pane === i ? "on" : ""}
              onClick={() => view(i)}
            >
              {t}
            </button>
          ),
        )}
      </div>
      {pane === 4 && (
        <div className="capitalGroup">
          <GroupManagement choose={selectCompany} />
        </div>
      )}
      <div className="pane capitalPolicy" hidden={pane !== 1}>
        <Panel
          title={
            g.name + "　｜　資本政策　" + (own.listed ? "上場済" : "未上場")
          }
          action={
            !own.listed ? (
              <button
                className="primary"
                disabled={conditions.some(([, v, min]) => v < min)}
                onClick={() => show("ipo")}
              >
                IPOを実行
              </button>
            ) : (
              <button
                onClick={() => {
                  set(home);
                  view(2);
                }}
              >
                自社株を分析
              </button>
            )
          }
        >
          <div className="identity">
            <Crest name={g.name} />
            <div>
              <strong>{g.name}</strong>
              {own.listed
                ? "上場企業"
                : "上場条件　" +
                  conditions.filter(([, v, min]) => v >= min).length +
                  " / " +
                  conditions.length +
                  " 達成"}
            </div>
            {!own.listed && (
              <div>
                <small>IPO参考企業価値（万円）</small>
                <strong>
                  {money(ipoReference(g, home) * outstanding(own))}
                </strong>
              </div>
            )}
            {!own.listed && (
              <div className="steps">
                {conditions.map(([label, v, min]) => (
                  <span
                    key={label}
                    title={label}
                    className={v >= min ? "met" : ""}
                  >
                    {label}
                  </span>
                ))}
              </div>
            )}
          </div>
          {own.listed ? (
            <article>
              {e.listed == null ? "時期不明" : gameDate(e.listed)}
              上場　IPO調達額 {money(e.proceeds)}　創業者{" "}
              {fmt(percent(own, own.founder))}%　現預金 {money(g.cash)}
              <div className="tabs">
                {(
                  [
                    "issue",
                    "buyback",
                    "cancel",
                    "dividend",
                    "split",
                    "merge",
                  ] as const
                ).map((a) => (
                  <button key={a} onClick={() => show(a)}>
                    {labels[a]}
                  </button>
                ))}
              </div>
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
        </Panel>
      </div>
      <div className="pane capitalMarket" hidden={pane !== 0}>
        <Panel
          title={
            <span>
              株式市場　｜　景気指数 {e.demand}　労働需給基準年俸{" "}
              <Salary weekly={e.wage} />
            </span>
          }
        >
          {(tab === 0 || indexOpen) && (
            <article className="capitalMarketSummary">
              {completed.length ? (
                <>
                  <span className="breadth">
                    <i style={{ flex: up }} />
                    <i style={{ flex: completed.length - up - down }} />
                    <i style={{ flex: down }} />
                  </span>
                  {weekName(g.week - 1)}　<b className="enough">上昇 {up}</b>　
                  <b className="warn">下落 {down}</b>　横ばい{" "}
                  {completed.length - up - down}　平均騰落率{" "}
                  {fmt(
                    completed.reduce((n, r) => n + r.rate, 0) /
                      completed.length,
                  )}
                  %　出来高 {fmt(completed.reduce((n, r) => n + r.volume, 0))}株
                </>
              ) : (
                "比較可能な週足を集計中"
              )}
              　上場 {active.length}社（取引可能）／全{stocks.length}
              社　次回決算 通算{through + 13}週末
            </article>
          )}
          <div className="tabs">
            {["上場銘柄", "保有資産", "企業情報", "投資家"].map((t, i) => (
              <button
                key={t}
                className={tab === i && !indexOpen ? "on" : ""}
                onClick={() => {
                  switchTab(i);
                  showIndex(false);
                }}
              >
                {t}
              </button>
            ))}
            <button
              type="button"
              className={indexOpen ? "on" : ""}
              aria-pressed={indexOpen}
              onClick={() => showIndex(!indexOpen)}
            >
              株価指数
            </button>
          </div>
          {pane === 0 && (tab === 0 || indexOpen) && (
            <StockIndexChart expanded={indexOpen} onExpand={showIndex} />
          )}
          <div className="capitalMarketData capitalList" hidden={indexOpen}>
            {tab === 0 && (
              <Directory
                memoryKey="stocks"
                data={stocks}
                include={(x) => x.listed}
                own={(_, i) => i === home}
                ownLabel="自社株のみ"
                search={(_, i) => g.companies[i]?.name ?? g.name}
                order={{
                  時価総額順: (x) => valuation(x, g.week).cap,
                  騰落率順: change,
                  出来高順: (x) => shares(x, x.bars.at(-1)?.volume ?? 0),
                  配当利回り順: (x) => valuation(x, g.week).yield,
                }}
                values={(x, i) => {
                  const v = valuation(x, g.week);
                  return [
                    g.companies[i]?.name ?? g.name,
                    e.firms[i]?.book.failed != null ? "停止" : yen(x),
                    x.bars.length > 1 ? change(x) : null,
                    shares(x, x.bars.at(-1)?.volume ?? 0),
                    v.cap,
                    v.per,
                    v.pbr,
                    v.yield,
                  ];
                }}
                titles="銘柄 現在株価(円/株) 前週比 出来高(株) 時価総額(万円) PER PBR 実績配当利回り(52週・%)"
                row={(x, i) => {
                  const v = valuation(x, g.week);
                  return [
                    choose(i),
                    e.firms[i]?.book.failed != null ? "停止" : sharePrice(x),
                    <>
                      {x.bars.length > 1 ? fmt(change(x)) + "%" : "—"}{" "}
                      <Delta now={x.price} prev={x.bars.at(-2)?.close} />
                    </>,
                    x.bars.length
                      ? fmt(shares(x, x.bars.at(-1)!.volume)) +
                        (x.bars.at(-1)!.week === g.week
                          ? "（今週途中）"
                          : "（直近確定）")
                      : "未集計",
                    money(v.cap),
                    fmt(v.per),
                    fmt(v.pbr),
                    fmt(v.yield) + "%",
                  ];
                }}
              />
            )}
            {tab === 1 && (
              <>
                <article>
                  保有株式評価額（未上場は原価・万円） <b>{money(value)}</b>
                  　評価損益 {money(value - cost)}
                  　実現損益{" "}
                  {money(positions.reduce((n, p) => n + p.h.realized, 0))}
                  　受取配当{" "}
                  {money(positions.reduce((n, p) => n + p.h.income, 0))}
                </article>
                <Directory
                  memoryKey="positions"
                  data={positions}
                  search={(p) => g.companies[p.i].name}
                  values={({ x, h, i }) => [
                    g.companies[i].name,
                    shares(x, h.qty),
                    percent(x, h.qty),
                    h.qty ? yen(x, h.cost / h.qty) : null,
                    x.listed ? yen(x) : null,
                    x.listed ? x.price * h.qty : null,
                    x.listed ? x.price * h.qty - h.cost : null,
                    h.realized,
                    h.income,
                    equityRelationship(x, home),
                  ]}
                  titles="投資先 株数 持株比率 取得単価(円/株) 株価(円/株) 時価(万円) 評価損益 実現損益 受取配当 関係"
                  row={({ x, h, i }) => [
                    choose(i),
                    shares(x, h.qty),
                    fmt(percent(x, h.qty)) + "%",
                    h.qty ? sharePrice(x, h.cost / h.qty) : "—",
                    x.listed ? sharePrice(x) : "未上場",
                    x.listed ? money(x.price * h.qty) : "—",
                    x.listed ? money(x.price * h.qty - h.cost) : "—",
                    money(h.realized),
                    money(h.income),
                    equityRelationship(x, home),
                  ]}
                />
              </>
            )}
            {tab === 3 && <Investors />}
            {tab === 2 && (
              <>
                <div className="directory">
                  <button type="button" onClick={() => view(1)}>
                    自社の資本政策
                  </button>
                </div>
                <Directory
                  memoryKey="e.firms"
                  data={e.firms}
                  search={(c, i) =>
                    [
                      g.companies[i].name,
                      c.ceo.name,
                      c.ceo.strategy,
                      size(i),
                      e.firms[i]?.business?.absorbed
                        ? "吸収合併済"
                        : stocks[i].listed
                          ? "上場"
                          : "未上場",
                      g.companies[i].channel,
                      c.business?.management?.specialty,
                      ...c.products.map((j) => g.items[j].name),
                    ].join(" ")
                  }
                  order={{
                    公表売上順: (_, i) =>
                      (stocks[i].listed
                        ? stocks[i].report?.sales
                        : undefined) ?? 0,
                  }}
                  values={(c, i) => [
                    g.companies[i].name,
                    e.firms[i]?.business?.absorbed
                      ? "吸収合併済"
                      : stocks[i].listed
                        ? "上場"
                        : "未上場",
                    c.ceo.name,
                    c.founded,
                    size(i),
                    staffCount(g, i),
                    c.tech,
                    c.book.equipment.length,
                    stocks[i].listed ? stocks[i].report?.sales : undefined,
                    stocks[i].listed ? stocks[i].report?.equity : undefined,
                    stocks[i].listed ? stocks[i].report?.week : undefined,
                  ]}
                  titles="企業 上場区分 経営者 創業年 規模 社員 企業技術指標(点) 設備(台) 公表四半期売上(万円) 公表期末純資産(万円) 決算期末(通算週)"
                  row={(c, i) => {
                    const r = stocks[i].listed ? stocks[i].report : undefined;
                    return [
                      choose(i),
                      e.firms[i]?.business?.absorbed
                        ? "吸収合併済"
                        : stocks[i].listed
                          ? "上場"
                          : "未上場",
                      c.ceo.name,
                      c.founded,
                      <span title="直近の四半期末評価（在籍従業員・稼働ユニット・実績売上）。初回評価前は現況。">
                        {size(i)}
                      </span>,
                      staffCount(g, i),
                      <span title="企業固有の指標。実績による技術蓄積は企業名→人材・製品">
                        {c.tech}
                      </span>,
                      c.book.equipment.length,
                      r ? money(r.sales) : "未公表",
                      r ? money(r.equity) : "未公表",
                      r?.week ?? "未公表",
                    ];
                  }}
                />
              </>
            )}
          </div>
        </Panel>
      </div>
      <div id="security" className="capitalSecurity" hidden={pane !== 2}>
        <Details
          key={id}
          id={id}
          order={show}
          capital={pane === 2 ? <Capital key={"capital" + id} id={id} /> : null}
        />
      </div>
      {pane === 3 && f && (
        <div className="capitalCompany">
          <p className="capitalCompanySummary">
            経営者 <Executive id={id} />（{f.ceo.age}歳）　{f.ceo.strategy}　
            {size(id)}　{g.companies[id].channel}{" "}
            {distributionFormat(g.items, g.companies[id])}　
            {f.business?.management?.specialty}
          </p>
          <div className="tabs">
            <b>{name}</b>
            {[
              "公表決算",
              "業績推移",
              "人材・製品",
              "販売・取引",
              "企業沿革",
            ].map((t, i) => (
              <button
                key={i}
                className={part === i ? "on" : ""}
                onClick={() => detail(i)}
              >
                {t}
              </button>
            ))}
            <RelatedNews target={{ company: id }} />
          </div>
          <div className="capitalCompanyBody">
            {part === 4 && (
              <Panel title={name + "　企業沿革"}>
                <CompanyHistory key={id} id={id} />
              </Panel>
            )}
            {part === 1 && (
              <>
                {series.length < 2 && (
                  <p>
                    選択した期間に公表済みの記録が2期揃うと推移を表示します。
                  </p>
                )}
                <Periods
                  value={range}
                  onChange={setRange}
                  first={first}
                  last={latest}
                  end={end}
                  onEnd={setEnd}
                  grain={spanLabel(span)}
                  longLabel={
                    latest - first + 1 > 260 ? "全期間・年度" : "全期間・四半期"
                  }
                />
                {series.length > 1 && (
                  <div className="grid">
                    {(["sales", "net"] as const).map((k, i) => (
                      <Panel
                        key={k}
                        title={
                          "公表済み" +
                          spanLabel(span) +
                          (i ? "純利益" : "売上") +
                          "（万円）"
                        }
                      >
                        <Chart
                          data={series.map((r) => r[k])}
                          labels={[
                            weekName(series[0].last),
                            weekName(series.at(-1)!.last),
                          ]}
                        />
                      </Panel>
                    ))}
                  </div>
                )}
              </>
            )}
            {part === 2 && (
              <div className="capitalList">
                <div className="tabs">
                  {["在籍メンバー", "製品", "技術資産"].map((label, i) => (
                    <button
                      key={label}
                      type="button"
                      className={peoplePart === i ? "on" : ""}
                      onClick={() => showPeople(i)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {peoplePart === 0 && (
                  <CompanyPeople id={id} key={"team" + id} />
                )}
                {peoplePart === 1 && (
                  <ProductLinks company={id} key={"products" + id} />
                )}
                {peoplePart === 2 && f.business && (
                  <div className="capitalBody">
                    <Assets company={f.business} />
                  </div>
                )}
              </div>
            )}
            {part === 0 && <Financials key={id} company={id} />}
            {part === 3 && (
              <div className="capitalList">
                <div className="tabs">
                  {["販売実績", "取引履歴"].map((label, i) => (
                    <button
                      key={label}
                      type="button"
                      className={salesPart === i ? "on" : ""}
                      onClick={() => showSales(i)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {salesPart === 0 && !stocks[id].publicUnits && (
                  <p>公表済みの販売実績はありません。</p>
                )}
                {salesPart === 0 && stocks[id].publicUnits && (
                  <Panel
                    title={
                      name +
                      "　販売実績（公表決算・通算" +
                      (stocks[id].report?.week ?? "不明") +
                      "週）"
                    }
                  >
                    <small>
                      市場価格指数は最新市場単価÷カテゴリ基準価格（基準100）
                    </small>
                    <Directory
                      data={stocks[id].publicUnits!}
                      search={([i]) => g.items[i]?.name ?? ""}
                      titles="品目 決算週販売数(個) 公表時点累計販売数(個) 市場価格指数"
                      row={([i, last, total]) => [
                        g.items[i]?.name,
                        last,
                        total,
                        e.prices[i],
                      ]}
                    />
                  </Panel>
                )}
                {salesPart === 1 && (
                  <Panel
                    title={name + "　取引履歴（直近13週・公表済み・自社関連）"}
                  >
                    <Directory
                      titles="通算週 売手 買手 品目 取引数量(個/取引)"
                      own={(t) => t.from === g.name || t.to === g.name}
                      ownLabel="自社取引のみ"
                      search={(t) =>
                        [t.from, t.to, g.items[t.item].name].join(" ")
                      }
                      data={e.trades
                        .filter(
                          (t) =>
                            (t.from === name || t.to === name) &&
                            ((stocks[id].listed && t.week <= through) ||
                              t.from === g.name ||
                              t.to === g.name),
                        )
                        .reverse()}
                      row={(t) => [
                        weekName(t.week),
                        t.from,
                        t.to,
                        g.items[t.item].name,
                        t.qty,
                      ]}
                    />
                  </Panel>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      {action && (
        <Order action={action} target={id} close={() => show(undefined)} />
      )}
    </div>
  );
}
