import { createPortal } from "react-dom";
import { CompanyLink } from "./Connections";
import { Periods } from "../components/Periods";
import { calendar } from "../engine/economy";
import { byProduct, itemAt } from "../engine/lifecycle";
import { ProductDetails } from "./ProductDetails";
import type { Product } from "../engine/exchange";
import { Delta, Mix, ProductIcon, Gauge } from "../components/Visual";
import { Directory } from "../components/Directory";
import { useState } from "react";
import {
  Chart,
  Modal,
  Panel,
  Select,
  Table,
  Rating,
  useGame,
  money,
} from "../components/ui";
import { segments } from "../engine/exchange";
const percent = (n: number) => (n * 100).toFixed(1) + "%";
export function ProductMarkets({ initial }: { initial?: number }) {
  const { g } = useGame();
  const [page, view] = useState(0);
  const [detail, show] = useState<Product>();
  const [id, setId] = useState(
    initial ?? g.items.findIndex((p) => !p.mat && !p.own),
  );
  const m = g.economy.markets[id];
  const [period, change] = useState(13);
  const [metric, plot] = useState(0);
  const closes = metric ? (m?.quarterVolumes ?? []) : (m?.closes ?? []);
  const prices = period
    ? metric
      ? (m?.quantities ?? []).slice(-period).map((r) => r[metric])
      : (m?.history.slice(-period) ?? [])
    : closes.map((r) => r[metric || 1]!);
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
  const leaders = ranked.slice(0, 4);
  return (
    <Panel title="市場分析　｜　前週の成約実績">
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
      <article>
        <Select
          name="market"
          label="製品カテゴリ・素材"
          options={g.items.map((p) => (p.own ? null : p.name))}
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
              <div className="analysisPair">
                <div>
                  <div className="identity">
                    <ProductIcon p={g.items[id]} />
                    <div>
                      <strong>{g.items[id].name}</strong>平均単価{" "}
                      {money(m.average)}{" "}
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
                        <b>{n} 個</b>
                      </div>
                    ))}
                    <b>
                      {m.supply === m.demand
                        ? "需給均衡"
                        : m.supply > m.demand
                          ? "供給超過"
                          : "需要超過"}
                      　{Math.abs(m.supply - m.demand)} 個
                    </b>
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
                </div>
                <div>
                  {" "}
                  <div className="tabs">
                    {["成約単価（万円）", "需要（個）", "供給（個）"].map(
                      (label, i) => (
                        <button
                          key={i}
                          onClick={() => plot(i)}
                          className={metric === i ? "on" : ""}
                        >
                          {label}
                        </button>
                      ),
                    )}
                  </div>
                  <Periods
                    value={period}
                    onChange={change}
                    longLabel={metric ? "全期間・四半期計" : "全期間・期末価格"}
                  />
                  {prices.length > 1 ? (
                    <Chart
                      data={prices}
                      labels={
                        period
                          ? [prices.length + "週前", "前週"]
                          : [
                              calendar(closes[0][0]),
                              calendar(closes.at(-1)![0]),
                            ]
                      }
                    />
                  ) : (
                    <article>
                      記録 {prices.length} 期　
                      {prices.length
                        ? metric
                          ? prices[0] + "個"
                          : money(prices[0])
                        : "—"}
                    </article>
                  )}
                </div>
              </div>
              {m.driver && (
                <p>
                  潜在需要の傾向　週{((m.trend ?? 0) * 100).toFixed(2)}
                  %　今週の要因　{m.driver}
                  。実際の需要には店頭価格と季節も反映します。
                  {m.deferred
                    ? "価格が顧客の予算を超え、在庫があっても" +
                      m.deferred +
                      "個分の購入が見送られました。"
                    : ""}
                </p>
              )}
              <Table
                titles="市場規模（個） 週成長率 需要量 供給量 需給差 平均単価 弾力性 技術 季節指数"
                rows={[
                  [
                    m.size,
                    g.items[id].mat ? "—" : m.growth + "%",
                    <>
                      <Gauge
                        value={m.demand}
                        max={Math.max(m.demand, m.supply)}
                      />
                      {m.demand}
                    </>,
                    <>
                      <Gauge
                        value={m.supply}
                        max={Math.max(m.demand, m.supply)}
                      />
                      {m.supply}
                    </>,
                    m.supply - m.demand,
                    money(m.average),
                    g.items[id].mat ? "—" : m.elasticity.toFixed(2),
                    g.items[id].mat ? "—" : <Rating value={m.tech} />,
                    g.items[id].mat ? "—" : percent(m.season),
                  ],
                ]}
              />
            </>
          )}
          {!g.items[id].mat && (
            <>
              {page === 1 && (
                <>
                  <h3>競合製品と販売シェア　｜　販売計 {sold} 個</h3>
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
                    titles="製品 順位 開発元 平均価格 性能 信頼性 ブランド 認知度 経過 供給 販売 シェア"
                    row={(p) => [
                      <button className="entity" onClick={() => show(p)}>
                        <ProductIcon p={g.items[id]} />
                        {p.name}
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
                      money(p.price),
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
                </>
              )}
              {page === 2 && (
                <>
                  <h3>購買層別の販売数（個）</h3>
                  <Mix
                    parts={segments.map((s, i) => [
                      s + " (%)",
                      +(m.preference[i] * 100).toFixed(1),
                    ])}
                  />
                  <Directory
                    data={ranked}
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
                </>
              )}
            </>
          )}
          {page === 3 && (
            <>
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
                  titles="週 売手 買手 数量 成約単価"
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
            </>
          )}
        </>
      )}
    </Panel>
  );
}
