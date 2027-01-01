import { PortfolioView } from "./PortfolioView";
import {
  loadWatchlist,
  saveWatchlist,
  watchId,
  watchIdentity,
  watchScope,
  watchLimits,
  type WatchEntry,
} from "../storage/watchlist";
import { GroupManagement } from "./GroupManagement";
import { StockScreener, publicCompanyInfo } from "./StockScreener";
import { StockIndexChart } from "./StockIndex";
import { Capital, Investors } from "./Capital";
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
import { useMemo, useState } from "react";
import { Crest, Gauge } from "../components/Visual";
import { Panel, Table, Chart, useGame, money, Salary } from "../components/ui";
import { listing, staffCount } from "../engine/economy";
import {
  shares,
  cutoff,
  percent,
  ipoReference,
  outstanding,
} from "../engine/stocks";
import { statements } from "../engine/accounting";
import { Financials } from "./Financials";
import { Directory } from "../components/Directory";
import { Details, Order, labels, fmt, weekName, type Action } from "./Stocks";

export function World({ owner = "" }: { owner?: string } = {}) {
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
  const [range, setRange] = useState(104),
    [end, setEnd] = useState<number>();
  const [pane, view] = useView("pane", 0);
  const [part, detail] = useView("part", 0);
  const [peoplePart, showPeople] = useView("companyPeoplePart", 0);
  const [salesPart, showSales] = useView("companySalesPart", 0);
  const [indexOpen, showIndex] = useView("marketIndexOpen", false);
  const scope = watchScope(g);
  const [watchState, setWatchState] = useState(() =>
    loadWatchlist(owner, scope),
  );
  const entries = watchState.entries;
  const watchIds = useMemo(
    () =>
      entries.flatMap((e) => {
        const id = watchId(g, e);
        return id == null ? [] : [id];
      }),
    [entries, g],
  );
  function persistWatch(next: WatchEntry[]) {
    try {
      saveWatchlist(owner, scope, next);
      setWatchState({ entries: next });
    } catch (err) {
      setWatchState({
        entries: next,
        warning: err instanceof Error ? err.message : String(err),
      });
    }
  }
  function watchButton(id: number) {
    const identity = watchIdentity(g, id);
    if (!identity) return null;
    const exists = watchIds.includes(id);
    return (
      <button
        type="button"
        className={"watchStar " + (exists ? "on" : "")}
        title={exists ? "ウォッチ解除" : "ウォッチ登録"}
        aria-label={
          identity.name + " " + (exists ? "ウォッチ解除" : "ウォッチ登録")
        }
        aria-pressed={exists}
        disabled={!exists && entries.length >= watchLimits.entries}
        onClick={() =>
          persistWatch(
            exists
              ? entries.filter((e) => e.key !== identity.key)
              : [...entries.filter((e) => e.key !== identity.key), identity],
          )
        }
      >
        {exists ? "★" : "☆"}
      </button>
    );
  }

  const publicInfo = useMemo(
    () =>
      pane === 0 && tab === 2 && !indexOpen
        ? e.firms.map((_, i) => publicCompanyInfo(g, i))
        : [],
    [g, pane, tab, indexOpen, e.firms],
  );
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
            {["上場銘柄", "保有資産", "企業情報", "投資家", "ウォッチ"].map(
              (t, i) => (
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
              ),
            )}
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
            <StockIndexChart
              expanded={indexOpen}
              onExpand={showIndex}
              choose={choose}
            />
          )}
          <div className="capitalMarketData capitalList" hidden={indexOpen}>
            {pane === 0 && tab === 0 && !indexOpen && (
              <StockScreener g={g} choose={choose} watch={watchButton} />
            )}
            {pane === 0 && tab === 1 && !indexOpen && (
              <PortfolioView g={g} choose={choose} />
            )}
            {pane === 0 && tab === 3 && !indexOpen && <Investors />}
            {pane === 0 && tab === 4 && !indexOpen && (
              <>
                <small className="capitalScreenerNote">
                  ウォッチ銘柄はこのアカウント・世界・自社の端末保存のみ。本編の取引やクラウドセーブには反映しません。
                </small>
                {watchState.warning && (
                  <small className="warn">{watchState.warning}</small>
                )}
                {entries
                  .filter((e) => watchId(g, e) == null)
                  .map((e) => (
                    <div className="directory" key={e.key}>
                      <small>{e.name}（保存した銘柄が見つかりません）</small>
                      <button
                        type="button"
                        onClick={() =>
                          persistWatch(entries.filter((x) => x.key !== e.key))
                        }
                      >
                        登録解除
                      </button>
                    </div>
                  ))}
                <StockScreener
                  g={g}
                  choose={choose}
                  watch={watchButton}
                  watchIds={watchIds}
                />
              </>
            )}
            {pane === 0 && tab === 0 && !indexOpen && watchState.warning && (
              <small className="warn">{watchState.warning}</small>
            )}
            {pane === 0 && tab === 2 && !indexOpen && (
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
                      publicInfo[i].search,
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
                    publicInfo[i].industry,
                    publicInfo[i].business,
                    c.founded,
                    size(i),
                    staffCount(g, i),
                    c.tech,
                    c.book.equipment.length,
                    stocks[i].listed ? stocks[i].report?.sales : undefined,
                    stocks[i].listed ? stocks[i].report?.equity : undefined,
                    stocks[i].listed ? stocks[i].report?.week : undefined,
                  ]}
                  titles="企業 上場区分 経営者 業界 業態 創業年 規模 社員 企業技術指標(点) 設備(台) 公表四半期売上(万円) 公表期末純資産(万円) 決算期末(通算週)"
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
                      <span title={publicInfo[i].source}>
                        {publicInfo[i].industry}
                        {publicInfo[i].source === "暫定" ? "（暫定）" : ""}
                      </span>,
                      <span title={publicInfo[i].source}>
                        {publicInfo[i].business}
                      </span>,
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
        {pane === 2 && watchState.warning && (
          <small className="warn">{watchState.warning}</small>
        )}
        <Details
          key={id}
          id={id}
          order={show}
          watchControl={watchButton(id)}
          capital={pane === 2 ? <Capital key={"capital" + id} id={id} /> : null}
        />
      </div>
      {pane === 3 && f && (
        <div className="capitalCompany">
          <p className="capitalCompanySummary">
            経営者 <Executive id={id} />（{f.ceo.age}歳）　{f.ceo.strategy}　
            {size(id)}　{publicCompanyInfo(g, id).industry} /{" "}
            {publicCompanyInfo(g, id).business}
            　（{publicCompanyInfo(g, id).source}）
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
