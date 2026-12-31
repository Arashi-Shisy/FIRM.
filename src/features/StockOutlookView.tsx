import { useState } from "react";
import { Panel, Table, money, useGame } from "../components/ui";
import {
  actualPeriod,
  fiscalPeriod,
  guidanceAt,
  predictedValuation,
  publishedActuals,
  type FinancialResult,
  type FiscalPeriod,
  type StockOutlook,
} from "../engine/stockOutlook";
import { privateGuidanceDraft } from "../engine/forecastDraft";
import { owner, outstanding, sharePrice, type Stock } from "../engine/stocks";
import { gameDate } from "./display";

const metrics = [
  ["sales", "売上高"],
  ["operating", "営業利益"],
  ["net", "純利益"],
] as const;
type Metric = (typeof metrics)[number][0];
const amount = (n?: number | null) => (n == null ? "—" : money(n));
const fmt = (n?: number | null) =>
  n == null ? "—" : n.toLocaleString("ja-JP", { maximumFractionDigits: 2 });
const fiscalLabel = (period: FiscalPeriod) =>
  gameDate(period.first) + "〜" + gameDate(period.last);
const signed = (n: number) => (n > 0 ? "+" : "") + money(n);

function ForecastTrend({
  state,
  period,
  week,
  metric,
}: {
  state: StockOutlook;
  period: FiscalPeriod;
  week: number;
  metric: Metric;
}) {
  const consensus = state.consensus.flatMap((r) =>
    r.week <= week &&
    r.fiscal?.last === period.last &&
    r.fiscal.first === period.first
      ? [{ week: r.week, value: r.fiscal.range.median[metric] }]
      : [],
  );
  const guidance = state.guidance
    .filter(
      (r) =>
        r.first === period.first &&
        r.last === period.last &&
        r.published <= week,
    )
    .map((r) => ({ week: r.published, value: r.result[metric] }));
  const series = [
    { label: "市場予想", color: "var(--chart)", points: consensus },
    { label: "会社予想", color: "var(--production)", points: guidance },
  ];
  const points = series.flatMap((s) => s.points);
  if (!points.length)
    return <article>対象年度の予想推移はまだ記録されていません。</article>;
  const first = Math.min(...points.map((p) => p.week)),
    last = Math.max(...points.map((p) => p.week));
  const min = Math.min(...points.map((p) => p.value), 0),
    max = Math.max(...points.map((p) => p.value), 0);
  const x = (w: number) =>
    first === last ? 280 : 18 + ((w - first) / (last - first)) * 505;
  const y = (v: number) =>
    max === min ? 84 : 12 + ((max - v) / (max - min)) * 128;
  return (
    <article className="forecastChart">
      <p>
        <span style={{ color: "var(--chart)" }}>● 市場予想</span>
        {"　"}
        <span style={{ color: "var(--production)" }}>● 会社予想</span>
        {"　"}万円
      </p>
      <svg viewBox="0 0 600 176" role="img" aria-label="同一年度の業績予想推移">
        {[max, (min + max) / 2, min].map((v, i) => (
          <g key={i}>
            <path d={`M18 ${12 + i * 64}H523`} stroke="var(--line)" />
            <text x="528" y={16 + i * 64}>
              {fmt(Math.round(v))}
            </text>
          </g>
        ))}
        {series.map((s) => (
          <g key={s.label} fill={s.color} stroke={s.color}>
            {s.points.length > 1 && (
              <polyline
                fill="none"
                strokeWidth={2}
                points={s.points
                  .map((p) => `${x(p.week)},${y(p.value)}`)
                  .join(" ")}
              />
            )}
            {s.points.map((p, i) => (
              <circle key={i} cx={x(p.week)} cy={y(p.value)} r={3}>
                <title>
                  {s.label} {gameDate(p.week)} {money(p.value)}
                </title>
              </circle>
            ))}
          </g>
        ))}
        <text x="18" y="166">
          {gameDate(first)}
        </text>
        <text x="523" y="166" textAnchor="end">
          {gameDate(last)}
        </text>
      </svg>
    </article>
  );
}

export function StockOutlookView({
  stock,
  week,
}: {
  stock: Stock;
  week: number;
}) {
  const [tab, setTab] = useState(0),
    [metric, setMetric] = useState<Metric>("net");
  // Only saved public releases; do not read an NPC's operating book here.
  const ledger = stock.outlook;
  const publicRows = publishedActuals(ledger?.actuals ?? [], week);
  const snapshots = (ledger?.consensus ?? []).filter((r) => r.week <= week);
  const forecast = snapshots.at(-1);
  const fiscal = forecast?.fiscal ?? fiscalPeriod(week);
  const guidance = guidanceAt(ledger?.guidance ?? [], fiscal, week);
  const last = publicRows.at(-1);
  const prior = actualPeriod(
    publicRows,
    { first: fiscal.last - 103, last: fiscal.last - 52 },
    week,
  );
  const ytdLast = Math.min(fiscal.last, last?.last ?? fiscal.first - 1);
  const ytd =
    ytdLast >= fiscal.first
      ? actualPeriod(publicRows, { first: fiscal.first, last: ytdLast }, week)
      : undefined;
  const v = predictedValuation(stock.price, outstanding(stock), forecast);
  const reviews = (ledger?.reviews ?? []).filter((r) => r.week <= week);
  const surprises = (ledger?.surprises ?? []).filter((r) => r.week <= week);
  const confidence = reviews.at(-1);
  return (
    <Panel title="業績予想・市場の期待">
      <div className="tabs" aria-label="業績予想の表示切替">
        {["予想比較", "予想推移", "決算サプライズ・信頼度"].map((name, i) => (
          <button
            type="button"
            key={name}
            aria-pressed={tab === i}
            className={tab === i ? "on" : ""}
            onClick={() => setTab(i)}
          >
            {name}
          </button>
        ))}
      </div>
      {tab === 0 && (
        <>
          <article>
            対象年度 {fiscalLabel(fiscal)}
            <br />
            {forecast ? (
              <>
                市場予想更新 {gameDate(forecast.week)}・分析 {forecast.analysts}
                名
              </>
            ) : (
              "新規の四半期決算公表後に市場予想を形成します。"
            )}
            {"　"}会社予想 {guidance ? gameDate(guidance.published) : "未公表"}
          </article>
          <Table
            titles="指標 前年実績 当年度累計実績 会社予想 市場予想 市場予想下限〜上限"
            rows={metrics.map(([k, name]) => [
              name,
              amount(prior?.[k]),
              amount(ytd?.[k]),
              amount(guidance?.result[k]),
              amount(forecast?.fiscal?.range.median[k]),
              forecast?.fiscal
                ? amount(forecast.fiscal.range.low[k]) +
                  "〜" +
                  amount(forecast.fiscal.range.high[k])
                : "—",
            ])}
          />
          <Table
            titles="指標 次四半期 今後52週"
            rows={metrics.map(([k, name]) => [
              name,
              amount(forecast?.quarter.range.median[k]),
              amount(forecast?.forward.range.median[k]),
            ])}
          />
          <article>
            予想EPS {v.eps == null ? "—" : sharePrice(stock, v.eps)}
            {"　"}予想PER {v.per == null ? "—" : fmt(v.per) + "倍"}
            <br />
            <small>
              今後52週の市場予想を使用。会社予想とは別の推計です。未公表の実績を補完しません。株価への予想の反映は未接続です。
            </small>
          </article>
        </>
      )}
      {tab === 1 && (
        <>
          <div className="tabs">
            {metrics.map(([key, name]) => (
              <button
                type="button"
                key={key}
                aria-pressed={metric === key}
                className={metric === key ? "on" : ""}
                onClick={() => setMetric(key)}
              >
                {name}
              </button>
            ))}
          </div>
          {ledger && (
            <ForecastTrend
              state={ledger}
              period={fiscal}
              week={week}
              metric={metric}
            />
          )}
          <Table
            titles="公表週 対象年度 市場予想 会社予想"
            rows={snapshots
              .slice()
              .reverse()
              .map((r) => [
                gameDate(r.week),
                r.fiscal ? fiscalLabel(r.fiscal) : "未形成",
                amount(r.fiscal?.range.median[metric]),
                amount(
                  r.fiscal
                    ? guidanceAt(ledger?.guidance ?? [], r.fiscal, r.week)
                        ?.result[metric]
                    : undefined,
                ),
              ])}
          />
        </>
      )}
      {tab === 2 && (
        <>
          <article>
            IR信頼度：{confidence ? confidence.score + " / 100" : "未評価"}
            {"　"}
            {confidence
              ? "直近評価 " + gameDate(confidence.week)
              : "会社予想と実績を比較できた時点から記録します。"}
          </article>
          <Table
            titles="決算期 事前純利益予想 実績 差額 反応シグナル"
            rows={surprises
              .slice()
              .reverse()
              .map((r) => [
                gameDate(r.last),
                amount(r.expected.net),
                amount(r.actual.net),
                signed(r.difference.net),
                (r.signal > 0 ? "+" : "") + fmt(r.signal * 100),
              ])}
          />
          <Table
            titles="決算公表 売上高 営業利益 純利益"
            rows={publicRows
              .slice()
              .reverse()
              .map((r) => [
                gameDate(r.published),
                amount(r.result.sales),
                amount(r.result.operating),
                amount(r.result.net),
              ])}
          />
          {!publicRows.length && stock.report && (
            <small>
              既存の直近公表売上 {money(stock.report.sales)}（
              {gameDate(stock.report.week)}）。未記録の内訳は補完しません。
            </small>
          )}
          <small>
            反応シグナルは−100〜100の比較値であり、株価の騰落率ではありません。
          </small>
        </>
      )}
    </Panel>
  );
}

export function IRGuidanceDraft() {
  const { g } = useGame(),
    id = owner(g),
    x = g.economy.exchange?.[id];
  const founded =
    id === g.companies.length
      ? (g.playerFoundedWeek ?? 1)
      : (g.economy.firms[id]?.foundedWeek ?? 1);
  const sample = privateGuidanceDraft(g.book, g.week, founded);
  const official = x?.listed
    ? guidanceAt(x.outlook?.guidance ?? [], sample, g.week)
    : undefined;
  return (
    <GuidanceForm
      key={id + ":" + g.week}
      sample={sample}
      official={official?.result}
      listed={!!x?.listed}
    />
  );
}
function GuidanceForm({
  sample,
  official,
  listed,
}: {
  sample: ReturnType<typeof privateGuidanceDraft>;
  official?: FinancialResult;
  listed: boolean;
}) {
  const [draft, setDraft] = useState<Partial<FinancialResult>>(
    sample.expected ?? {},
  );
  return (
    <Panel title="IR・業績予想（社内試算）">
      <div className="forecastDraftBody">
        <article>
          {fiscalLabel(sample)}　残り{sample.remaining}週　
          {listed ? "上場企業" : "非上場企業"}
          <br />
          <small>
            直近{sample.sampleWeeks}
            週の確定実績から通期を試算します。将来の生産・採用・営業計画による変化は任意で織り込んでください。未公表の社内試算であり、市場に送信されません。
          </small>
        </article>
        <Table
          titles="指標 累計実績 通期試算 任意試算 会社公表予想"
          rows={metrics.map(([k, name]) => [
            name,
            amount(sample.actual[k]),
            amount(sample.expected?.[k]),
            <input
              aria-label={name + " 任意試算（万円）"}
              type="number"
              step={1}
              min={k === "sales" ? 0 : undefined}
              value={draft[k] ?? ""}
              onChange={(e) =>
                setDraft((old) => ({
                  ...old,
                  [k]:
                    e.target.value === "" ? undefined : Number(e.target.value),
                }))
              }
            />,
            amount(official?.[k]),
          ])}
        />
        <article>
          <button type="button" onClick={() => setDraft(sample.expected ?? {})}>
            通期試算値に戻す
          </button>
          <small>
            金額は万円。公表操作・市場への反映は次の実装で接続します。
          </small>
        </article>
      </div>
    </Panel>
  );
}
