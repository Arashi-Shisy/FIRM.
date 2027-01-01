import {
  consumerMarketMetrics,
  marketStage,
} from "../engine/marketDiagnostics";
import { useView } from "../components/navigation";
import { ownMarketIds } from "./marketNavigation";
import { ItemSelect } from "../components/ItemSelect";
import { productTip } from "./advice";
import { Hint } from "./Guide";
import { createPortal } from "react-dom";
import { CompanyLink } from "./Connections";
import { Periods } from "../components/Periods";
import {
  historyBounds,
  historySpan,
  historyWindow,
  spanLabel,
} from "../engine/history";
import { marketHistory } from "../engine/exchange";
import { calendar } from "../engine/economy";
import { byProduct, itemAt } from "../engine/lifecycle";
import { ProductDetails } from "./ProductDetails";
import type { Product } from "../engine/exchange";
import { Delta, Mix, ProductIcon } from "../components/Visual";
import { Directory } from "../components/Directory";
import { useState } from "react";
import {
  Chart,
  Modal,
  Panel,
  Table,
  Rating,
  useGame,
  money,
} from "../components/ui";
import { segments } from "../engine/exchange";
const percent = (n: number) => (n * 100).toFixed(1) + "%";
export function ProductMarkets({
  initial,
  advising,
}: {
  initial?: number;
  advising?: boolean;
}) {
  const { g } = useGame();
  const [selectedPage, view] = useState(0);
  const [demandTab, setDemandTab] = useState(0);
  const [detail, show] = useState<Product>();
  const [selectorVersion, resetSelector] = useState(0);
  const own = ownMarketIds(g);
  const firstMarket = g.items.findIndex((p) => !p.mat && !p.own);
  const firstOwn = own.values().next().value as number | undefined;
  const memory = initial == null && advising !== undefined;
  const [scope, setScope] = useView(
    memory ? "marketScope" : undefined,
    initial == null ? "own" : "all",
  );
  const activeScope = scope === "own" && own.size ? "own" : "all";
  const [chosen, setId] = useView(
    memory ? "marketItem" : undefined,
    initial ?? firstOwn ?? firstMarket,
  );
  const valid = (id: number) =>
    g.items[id] && !g.items[id].own && (activeScope === "all" || own.has(id));
  const id = valid(chosen)
    ? chosen
    : activeScope === "own"
      ? firstOwn!
      : firstMarket;
  const page =
    g.items[id].mat && (selectedPage === 1 || selectedPage === 2)
      ? 0
      : selectedPage;
  const m = g.economy.markets[id];
  const [period, change] = useState(13);
  const [metric, plot] = useState(0);
  const [end, setEnd] = useState<number>();
  const latest = g.week - 1;
  const weekly = marketHistory(m, metric, 1, latest);
  const quarterly = marketHistory(m, metric, 13, latest);
  const first = Math.min(
    weekly[0]?.week ?? latest,
    quarterly[0]?.week ?? latest,
  );
  const bounds = historyBounds(period, first, latest, end);
  const span = historySpan(period, bounds, weekly[0]?.week ?? Infinity);
  const chartRows = historyWindow(
    marketHistory(m, metric, span, latest),
    (r) => r.week,
    bounds,
  );
  const prices = chartRows.map((r) => r.value);
  const sold = m?.products.reduce((sum, p) => sum + p.sold, 0) ?? 0;
  const ranked = byProduct(m?.products ?? []).sort((a, b) => b.sold - a.sold);
  const maker = (p: Product) =>
    p.ref ? (g.companies[p.ref.company]?.name ?? g.name) : p.maker;
  const prior = (p: Product) =>
    p.ref ? itemAt(g, p.ref)?.life?.rows.at(-2) : undefined;
  const ranks = new Map<number, number>();
  ranked.forEach((x, i) => {
    if (!ranks.has(x.sold)) ranks.set(x.sold, i + 1);
  });
  const material = g.items[id].mat;
  const competition = m && !material ? consumerMarketMetrics(m) : undefined;
  const traded = material
    ? g.economy.trades.some(
        (t) => t.week === g.week - 1 && t.item === id && t.amount,
      )
    : sold > 0;
  const volumeUnit =
    span === 1 ? "個/週" : span === 13 ? "個/四半期" : "個/年度";
  const leaders = ranked.slice(0, 4);
  return (
    <Panel title="市場分析　｜　前週の成約実績">
      {advising && <Hint text={productTip(g, id)} />}
      {detail &&
        createPortal(
          <Modal
            title={detail.name + "　製品詳細"}
            close={() => show(undefined)}
          >
            <ProductDetails
              close={() => show(undefined)}
              id={id}
              listing={detail}
            />
          </Modal>,
          document.body,
        )}
      <div className="tabs">
        <button
          type="button"
          className={activeScope === "own" ? "on" : ""}
          disabled={!own.size}
          onClick={() => {
            setScope("own");
            if (!own.has(id)) setId(firstOwn!);
            view(0);
          }}
        >
          自社取扱市場（{own.size}）
        </button>
        <button
          type="button"
          className={activeScope === "all" ? "on" : ""}
          onClick={() => {
            setId(id);
            setScope("all");
          }}
        >
          全市場
        </button>
        <button
          type="button"
          className="filterReset"
          onClick={() => {
            setId(id);
            setScope("all");
            resetSelector((i) => i + 1);
          }}
        >
          市場絞り込みリセット
        </button>
      </div>
      <article className="grid marketFilters">
        <ItemSelect
          key={activeScope + ":" + selectorVersion}
          items={g.items}
          name="market"
          label="製品カテゴリ・素材"
          options={g.items.map((p, i) => (valid(i) ? p.name : null))}
          value={id}
          onChange={(v) => {
            setId(v);
            view(0);
          }}
        />
      </article>
      {!m ? (
        <article>次週の取引後に集計します。</article>
      ) : (
        <>
          <div className="tabs">
            {["需給・価格", "競合・シェア", "購買層", "企業間取引"].map(
              (t, i) =>
                g.items[id].mat && (i === 1 || i === 2) ? null : (
                  <button
                    type="button"
                    key={t}
                    className={page === i ? "on" : ""}
                    onClick={() => view(i)}
                  >
                    {t}
                  </button>
                ),
            )}
          </div>
          {page === 0 && (
            <>
              <div className="tabs marketNarrowTabs">
                {["需給指標", "推移グラフ"].map((name, i) => (
                  <button
                    type="button"
                    key={name}
                    className={demandTab === i ? "on" : ""}
                    onClick={() => setDemandTab(i)}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <div
                className="analysisPair marketDemand"
                data-demand-tab={demandTab}
              >
                <div className="marketDemandInfo">
                  <div className="identity">
                    <ProductIcon p={g.items[id]} />
                    <div>
                      <strong>{g.items[id].name}</strong>平均成約単価（万円/個）
                      {!traded && "・無成約、前回参考値"} {money(m.average)}{" "}
                      <Delta now={m.average} prev={m.history.at(-2)} />
                    </div>
                  </div>
                  <article>
                    {[m.demand, m.supply].map((n, i) => (
                      <div className="balanceBar" key={i}>
                        {i ? "供給" : "需要"}
                        <span>
                          <i
                            style={{
                              width:
                                (n / Math.max(1, m.demand, m.supply)) * 100 +
                                "%",
                            }}
                          />
                        </span>
                        <b>{n} 個/週</b>
                      </div>
                    ))}
                    <b>
                      {m.supply === m.demand
                        ? "需給均衡"
                        : m.supply > m.demand
                          ? "供給超過"
                          : "需要超過"}
                      　{Math.abs(m.supply - m.demand)} 個/週
                    </b>
                    {competition && (
                      <p>
                        店頭需給　{marketStage(competition.supplyRatio)}
                        {"　"}供給メーカー {competition.knownProducers} 社
                        {competition.unknownOrigin && "（出所不明を除く）"}
                        {"　"}実売 {competition.sold} 個/週
                        {"　"}販売率{" "}
                        {competition.sellThrough == null
                          ? "—"
                          : percent(competition.sellThrough)}
                        {"　"}売れ残り {competition.unsold} 個/週
                      </p>
                    )}
                    {m.material && (
                      <div>
                        <Table
                          titles="生産後・取引前の推計 個/週"
                          rows={[
                            ["外部契約需要", m.material.contractDemand],
                            ["契約確保供給", m.material.contractSupply],
                            ["スポット供給余力", m.material.spotSupply],
                          ]}
                        />
                        <Table
                          titles="週内実績 個/週"
                          rows={[
                            ["延べ取引", m.material.traded],
                            ["最終需要への納入", m.material.fulfilled],
                            ["推計未充足", m.material.unmet],
                          ]}
                        />
                        <small>社内使用・転売分の重複を除外。</small>
                      </div>
                    )}
                    {sold > 0 && leaders[0] && !g.items[id].mat && (
                      <p>
                        販売首位　
                        <button
                          className="entity"
                          onClick={() => show(leaders[0])}
                        >
                          {leaders[0].name}
                        </button>
                        　{percent(leaders[0].sold / sold)}
                      </p>
                    )}
                  </article>
                  <div className="marketMetricDetails">
                    {m.driver && (
                      <p>
                        潜在需要の傾向　週{((m.trend ?? 0) * 100).toFixed(2)}
                        %　前週の市場変動要因　{m.driver}
                        。実際の需要には店頭価格・季節
                        {m.demandVariation != null ? "・短期購買変動" : ""}
                        も反映します。
                        {m.deferred
                          ? "需要と供給が重なっても価格等で購入見送り " +
                            m.deferred +
                            "個/週が未購入。"
                          : ""}
                      </p>
                    )}
                    <small>
                      {material
                        ? "前週の企業間調達需要と供給（取引数量＋残存在庫）。潜在需要・季節等は対象外。"
                        : "潜在需要は価格・季節補正前。前週の消費者需要と店頭販売枠の供給を表示。価格弾力性は価格への需要反応、季節・短期購買指数は100%超で需要増。"}{" "}
                      差は＋で供給超過、−で需要超過。無成約時は前回参考値を据え置き。
                    </small>
                    <Table
                      titles="指標 値"
                      rows={[
                        ["潜在需要(個/週)", material ? "対象外" : m.size],
                        ["潜在需要前週比(%)", material ? "—" : m.growth + "%"],
                        ["前週需要(個/週)", m.demand],
                        ["前週供給(個/週)", m.supply],
                        ["供給−需要(個/週)", m.supply - m.demand],
                        ["平均成約単価(万円/個)", money(m.average)],
                        [
                          "価格弾力性(倍)",
                          material ? "—" : m.elasticity.toFixed(2),
                        ],
                        [
                          "市場最高性能(点)",
                          material ? "—" : <Rating value={m.tech} />,
                        ],
                        ["季節需要指数(%)", material ? "—" : percent(m.season)],
                        ...(competition
                          ? [
                              [
                                "短期購買指数(%)",
                                m.demandVariation == null
                                  ? "未記録"
                                  : percent(m.demandVariation),
                              ],
                              [
                                "実売／供給(個/週)",
                                competition.sold + " / " + competition.supply,
                              ],
                              [
                                "販売率(%)",
                                competition.sellThrough == null
                                  ? "—"
                                  : percent(competition.sellThrough),
                              ],
                              ["供給不足(個/週)", competition.unavailable],
                              [
                                "需給重複範囲の未購入(個/週)",
                                competition.overlappingUnpurchased,
                              ],
                              ["売れ残り(個/週)", competition.unsold],
                              ["実供給店舗数", competition.sellers],
                            ]
                          : []),
                      ]}
                    />
                  </div>
                </div>
                <div className="marketGraphInfo">
                  <div className="tabs">
                    {[
                      (span === 1
                        ? "平均成約単価"
                        : spanLabel(span) + "末平均成約単価") + "（万円/個）",
                      "需要（" + volumeUnit + "）",
                      "供給（" + volumeUnit + "）",
                    ].map((label, i) => (
                      <button
                        key={i}
                        onClick={() => plot(i)}
                        className={metric === i ? "on" : ""}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <Periods
                    value={period}
                    onChange={change}
                    first={first}
                    last={latest}
                    end={end}
                    onEnd={setEnd}
                    grain={spanLabel(span)}
                    longLabel={
                      latest - first + 1 > 260
                        ? "全期間・年度"
                        : "全期間・四半期"
                    }
                  />
                  {prices.length > 1 ? (
                    <Chart
                      data={prices}
                      labels={[
                        calendar(chartRows[0].week) +
                          "・通算" +
                          chartRows[0].week +
                          "週",
                        calendar(chartRows.at(-1)!.week) +
                          "・通算" +
                          chartRows.at(-1)!.week +
                          "週",
                      ]}
                    />
                  ) : (
                    <article>
                      記録 {prices.length} 期　
                      {prices.length
                        ? metric
                          ? prices[0] + volumeUnit
                          : money(prices[0])
                        : "—"}
                    </article>
                  )}
                </div>
              </div>
            </>
          )}
          {!g.items[id].mat && (
            <>
              {page === 1 && (
                <div className="marketList">
                  <h3>
                    前週の消費者販売数シェア（全成約個数比）　｜　販売計 {sold}{" "}
                    個
                  </h3>
                  <small>
                    平均成約価格は販路ごとの販売数で加重平均。成約なしは提示価格。版混在時の性能と品質は供給数の加重平均。版不明の場合は品質を代替値にします。
                  </small>
                  <Mix
                    parts={[
                      ...leaders.map((p): [string, number] => [p.name, p.sold]),
                      [
                        "その他",
                        ranked.slice(4).reduce((n, p) => n + p.sold, 0),
                      ],
                    ]}
                  />
                  <Directory
                    data={ranked}
                    own={(p) =>
                      p.ref?.company === (g.controlledId ?? g.companies.length)
                    }
                    search={(p) => p.name + " " + maker(p)}
                    values={(p) => [
                      p.name,
                      p.sold ? ranks.get(p.sold) : null,
                      maker(p),
                      p.price,
                      p.performance,
                      p.reliability,
                      p.brand,
                      p.awareness,
                      p.age,
                      p.supply,
                      p.sold,
                      sold ? (p.sold * 100) / sold : null,
                    ]}
                    titles="製品 順位 開発元 平均成約価格(万円/個) 設計性能(点) 市場評価品質(点) ブランド(点) 認知度(点) 発売後(週) 前週供給(個) 前週販売(個) 数量シェア(%)"
                    row={(p) => [
                      <button className="entity" onClick={() => show(p)}>
                        <ProductIcon p={g.items[id]} />
                        {p.name}
                        {p.versionMixed
                          ? "（複数版）"
                          : p.version != null
                            ? " v" + p.version
                            : ""}
                      </button>,
                      p.sold ? (
                        <>
                          {ranks.get(p.sold)}位
                          <Delta
                            now={
                              p.ref
                                ? (prior(p)?.[7] ?? undefined)
                                : p.previousRank
                            }
                            prev={ranks.get(p.sold)}
                          />
                        </>
                      ) : (
                        "—"
                      ),
                      p.ref ? <CompanyLink id={p.ref.company} /> : maker(p),
                      money(p.price) + (p.sold ? "" : "（提示）"),
                      ...[
                        p.performance,
                        p.reliability,
                        p.brand,
                        p.awareness,
                      ].map((value) => <Rating value={value} />),
                      p.age + "週",
                      p.supply,
                      p.sold,
                      sold ? (
                        <>
                          {percent(p.sold / sold)}
                          <Delta
                            now={(100 * p.sold) / sold}
                            prev={
                              p.ref
                                ? (prior(p)?.[6] ?? undefined)
                                : p.previousShare
                            }
                            unit="pt"
                          />
                        </>
                      ) : (
                        "—"
                      ),
                    ]}
                  />
                </div>
              )}
              {page === 2 && (
                <div className="marketList">
                  <h3>購買層別需要構成（%）</h3>
                  <Mix
                    parts={segments.map((s, i) => [
                      s + " (%)",
                      +(m.preference[i] * 100).toFixed(1),
                    ])}
                  />
                  <h3>購買層別の成約販売数（個/週）</h3>
                  <Directory
                    data={ranked}
                    own={(p) =>
                      p.ref?.company === (g.controlledId ?? g.companies.length)
                    }
                    search={(p) => p.name + " " + maker(p)}
                    values={(p) => [p.name + " " + maker(p), ...p.bySegment]}
                    titles={"製品・開発元 " + segments.join(" ")}
                    row={(p) => [
                      <button className="entity" onClick={() => show(p)}>
                        {p.name + " / " + maker(p)}
                      </button>,
                      ...p.bySegment,
                    ]}
                  />
                </div>
              )}
            </>
          )}
          {page === 3 && (
            <div className="marketList">
              <h3>企業間取引（直近13週）</h3>
              <div className="partner-list">
                <Directory
                  values={(t) => [
                    t.week,
                    t.from,
                    t.to,
                    t.qty,
                    t.amount ? t.amount / t.qty : null,
                  ]}
                  titles="通算週 売手 買手 取引数量(個/件) 成約単価(万円/個)"
                  own={(t) => t.from === g.name || t.to === g.name}
                  ownLabel="自社取引のみ"
                  search={(t) => t.from + " " + t.to}
                  data={g.economy.trades
                    .filter(
                      (t) =>
                        t.item === id ||
                        g.items[t.item]?.category === g.items[id].name,
                    )
                    .reverse()}
                  row={(t) => [
                    t.week <= 0 ? "開始" + (1 - t.week) + "週前" : t.week,
                    t.from,
                    t.to,
                    t.qty,
                    t.amount ? money(t.amount / t.qty) : "—",
                  ]}
                />
              </div>
            </div>
          )}
        </>
      )}
    </Panel>
  );
}
