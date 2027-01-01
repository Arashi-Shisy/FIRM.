import { useState } from "react";
import { Hint } from "./Guide";
import { adviceText } from "./advice";
import { Modal, Panel, Table, money, useGame } from "../components/ui";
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
import { plannedGuidance } from "../engine/forecastDraft";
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
  const fiscal =
    forecast?.fiscal ??
    ledger?.guidance.findLast(
      (r) => r.published <= week && r.last === fiscalPeriod(week).last,
    ) ??
    fiscalPeriod(week);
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
  const surprise = surprises.at(-1);
  const revisions =
    ledger?.guidance.filter(
      (r) => r.published <= week && r.last === fiscal.last,
    ) ?? [];
  const gap =
    guidance && forecast?.fiscal
      ? guidance.result.net - forecast.fiscal.range.median.net
      : undefined;
  return (
    <Panel title="業績予想・市場の期待">
      {stock.releaseAttention &&
        stock.releaseAttention.week <= week &&
        !!stock.releaseAttention.value && (
          <p>
            新製品発表による期待　{stock.releaseAttention.value > 0 ? "+" : ""}
            {Math.round(stock.releaseAttention.value * 100)} /
            100点（株価上昇率ではありません）
          </p>
        )}
      <Hint
        text={adviceText(
          "実績と事前予想の差を確認しましょう。",
          (surprise
            ? "直近決算の純利益は事前予想比" +
              signed(surprise.difference.net) +
              "。"
            : "") +
            (gap != null
              ? "通期の会社予想は市場予想比" + signed(gap) + "。"
              : "") +
            "増益でも期待を下回れば売られ、赤字でも予想より損失が小さければ買われることがあります。",
        )}
      />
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
            {"　"}会社予想{revisions.length > 1 ? "（修正）" : ""}{" "}
            {guidance ? gameDate(guidance.published) : "未公表"}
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
              今後52週の市場予想を使用。会社予想とは別の推計です。未公表の実績を補完しません。予想は投資家の注文に反映され、株価は約定で決まります。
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
          <Table
            titles="会社発表 区分 公表値 前回差"
            rows={revisions
              .map((r, i) => [
                gameDate(r.published),
                i ? "修正" : "初回",
                amount(r.result[metric]),
                i
                  ? signed(r.result[metric] - revisions[i - 1].result[metric])
                  : "—",
              ])
              .reverse()}
          />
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
  const sample = plannedGuidance(g, founded);
  const official = x?.listed
    ? guidanceAt(x.outlook?.guidance ?? [], sample, g.week)
    : undefined;
  return (
    <GuidanceForm
      key={id + ":" + g.week}
      sample={sample}
      market={
        x?.outlook?.consensus.findLast(
          (r) => r.week <= g.week && r.fiscal?.last === sample.last,
        )?.fiscal?.range.median
      }
      official={official?.result}
      listed={!!x?.listed}
    />
  );
}
function GuidanceForm({
  sample,
  market,
  official,
  listed,
}: {
  sample: ReturnType<typeof plannedGuidance>;
  market?: FinancialResult;
  official?: FinancialResult;
  listed: boolean;
}) {
  const [draft, setDraft] = useState<Partial<FinancialResult>>(
    sample.expected ?? {},
  );
  const { g, dispatch } = useGame();
  const [confirm, setConfirm] = useState(false);
  const valid =
    metrics.every(([k]) => Number.isSafeInteger(draft[k])) &&
    (draft.sales ?? -1) >= 0;
  const tip = !valid
    ? "売上高は0以上、利益は赤字も含め、万円単位の整数で入力してください。"
    : adviceText(
        draft.sales! < sample.actual.sales
          ? "売上高を確定累計以上に見直しましょう。"
          : draft.net! > sample.expected.net
            ? "試算を上回る利益には、販売増や原価低減の裏付けが必要です。"
            : "計画が変わった時点で業績予想を見直しましょう。",
        market
          ? "純利益は市場予想比" + signed(draft.net! - market.net) + "。"
          : "市場予想はまだありません。",
        "期末直前の大幅修正は信頼度を下げます。",
      );
  return (
    <Panel title="IR・業績予想（社内試算）">
      <Hint text={tip} />
      <div className="forecastDraftBody">
        <article>
          {fiscalLabel(sample)}　残り{sample.remaining}週　
          {listed ? "上場企業" : "非上場企業"}
          <br />
          <small>
            直近{sample.sampleWeeks}
            週の実績と生産・店舗の販売枠、契約、費用計画から通期を試算します。正式公表までは未公表の社内試算です。
          </small>
        </article>
        <Table
          titles="指標 累計実績 通期試算 任意試算 会社公表予想 市場予想"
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
            amount(market?.[k]),
          ])}
        />
        <article>
          <button type="button" onClick={() => setDraft(sample.expected ?? {})}>
            通期試算値に戻す
          </button>
          {listed && (
            <button
              type="button"
              disabled={!valid}
              onClick={() => setConfirm(true)}
            >
              {official ? "予想修正を確認" : "公表内容を確認"}
            </button>
          )}
          <small>
            {!valid
              ? tip
              : listed
                ? "金額は万円。同じ週の再公表はその週の予想を更新します。"
                : "上場後に正式公表できます。"}
          </small>
          {confirm && (
            <Modal
              size="medium"
              title={g.name + "　通期予想の" + (official ? "修正" : "公表")}
              close={() => setConfirm(false)}
              ok="正式公表する"
              submit={() => {
                dispatch({
                  type: "guidance",
                  result: draft as FinancialResult,
                });
                setConfirm(false);
              }}
            >
              <Hint text={tip} />
              <p>
                {fiscalLabel(sample)}
                　公表後は市場予想と投資家の判断に反映されます。
              </p>
              <Table
                titles="指標 公表済み 今回公表 市場予想"
                rows={metrics.map(([k, name]) => [
                  name,
                  amount(official?.[k]),
                  amount(draft[k]),
                  amount(market?.[k]),
                ])}
              />
            </Modal>
          )}
        </article>
      </div>
    </Panel>
  );
}
