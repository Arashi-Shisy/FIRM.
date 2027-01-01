import "../styles/companyValuation.css";
import { useMemo, useState } from "react";
import { Panel, Table, useGame } from "../components/ui";
import { companyFinancialMetrics } from "../engine/companyFinancials";
import {
  compareCompanies,
  comparisonMetrics,
  type ComparisonMetric,
} from "../engine/companyComparables";
import {
  evaluateCompanyScenarios,
  scenarioKinds,
  type ScenarioAssumptions,
  type ScenarioKind,
  type ScenarioMethod,
  type ScenarioOverrides,
} from "../engine/companyScenarios";
import type { Stock } from "../engine/stocks";
import type { FiscalPeriod } from "../engine/stockOutlook";
import { gameDate } from "./display";
import { Hint } from "./Guide";
import { adviceText } from "./advice";
const fmt = (n?: number | null) =>
  n == null || !Number.isFinite(n)
    ? "—"
    : n.toLocaleString("ja-JP", { maximumFractionDigits: 2 });
const amt = (n?: number | null) =>
  n == null || !Number.isFinite(n) ? "—" : fmt(n) + " 万円";
const pct = (n?: number | null) =>
  n == null || !Number.isFinite(n) ? "—" : fmt(n) + "%";
const yen = (n?: number | null) =>
  n == null || !Number.isFinite(n) ? "—" : fmt(n) + " 円";
const multiple = (n?: number | null) =>
  n == null || !Number.isFinite(n) ? "—" : fmt(n) + "倍";
const period = (p?: FiscalPeriod) =>
  p ? `通算${p.first}〜${p.last}週（${p.last - p.first + 1}週）` : "未観測";
const date = (n?: number) => (n == null ? "未公表" : gameDate(n));
const caseNames = { strong: "強気", standard: "標準", weak: "弱気" } as const;
const labels = { profit: "利益倍率出口", fcf: "簡易FCF" } as const;
const groups: Record<string, ComparisonMetric[]> = {
  実績比較: [
    "marketCap",
    "sales",
    "operating",
    "net",
    "margin",
    "salesGrowth",
    "operatingGrowth",
    "netGrowth",
    "roe",
    "roa",
    "equityRatio",
    "dividendPayout",
    "ebitda",
    "cfo",
    "fcf",
  ],
  予想比較: [
    "forecastSales",
    "forecastOperating",
    "forecastNet",
    "forecastMargin",
    "forecastSalesGrowth",
    "forecastNetGrowth",
    "forecastPer",
  ],
  倍率法: ["forecastPer", "actualPer", "pbr", "evEbitda"],
};
const percentMetrics = new Set<ComparisonMetric>([
  "margin",
  "salesGrowth",
  "operatingGrowth",
  "netGrowth",
  "roe",
  "roa",
  "equityRatio",
  "dividendPayout",
  "forecastMargin",
  "forecastSalesGrowth",
  "forecastNetGrowth",
]);
const multipleMetrics = new Set<ComparisonMetric>(groups.倍率法);
const measure = (k: ComparisonMetric, n?: number | null) =>
  percentMetrics.has(k)
    ? pct(n)
    : multipleMetrics.has(k)
      ? multiple(n)
      : amt(n);
const range = (
  fn: (n?: number | null) => string,
  low?: number | null,
  high?: number | null,
) => (low == null && high == null ? "—" : fn(low) + " 〜 " + fn(high));
const stopped = (x: Stock, week: number) =>
  !x.listed ||
  (x.events ?? []).some((e) => e.week <= week && e.text === "倒産・売買停止");
function SubTabs<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="tabs" aria-label={label}>
      {options.map((t) => (
        <button
          type="button"
          key={t}
          aria-pressed={t === value}
          className={t === value ? "on" : ""}
          onClick={() => onChange(t)}
        >
          {t}
        </button>
      ))}
    </div>
  );
}
function PublicFinancials({ stock, week }: { stock: Stock; week: number }) {
  const f = companyFinancialMetrics(stock, week),
    a = f.latestQuarter,
    l = f.latest;
  const q = l && a && l.first === a.first && l.last === a.last ? l : undefined;
  const shut = stopped(stock, week);
  return (
    <>
      <Panel title="公表損益">
        <article>
          <div>
            直近期：{period(a)} ／ 公表 {date(a?.published)}
          </div>
          <div>
            連続52週：{period(f.period)} ／ 前年同期間 {period(f.priorPeriod)}
          </div>
          <small>
            単体法人の公表決算のみ。13週・52週の不足は推定しません。
          </small>
        </article>
        <Table
          titles="指標 直近公表期 連続52週"
          rows={[
            ["売上高", amt(a?.result.sales), amt(f.annual?.sales)],
            ["営業利益", amt(a?.result.operating), amt(f.annual?.operating)],
            ["純利益", amt(a?.result.net), amt(f.annual?.net)],
            ["営業利益率", pct(f.quarterMargin), pct(f.margin)],
            ["減価償却", amt(q?.depreciation), amt(f.depreciation)],
            ["実支払配当", amt(q?.dividend), amt(f.dividend)],
            ["配当性向", "—", pct(f.dividendPayout)],
            ["営業CF", amt(q?.operatingCF), amt(f.cfo)],
            ["現金設備取得", amt(q?.equipmentAcquired), amt(f.capex)],
            ["設備売却現金", amt(q?.equipmentSold), amt(f.equipmentSold)],
            [
              "簡易FCF",
              q?.freeCashFlow == null
                ? `—${q?.cashFlowUnknown ? "（" + q.cashFlowUnknown + "）" : ""}`
                : amt(q.freeCashFlow),
              amt(f.fcf),
            ],
            ["ROE（平均純資産）", "—", pct(f.roe)],
            ["ROA（平均総資産）", "—", pct(f.roa)],
            ["売上前年比", "—", pct(f.salesGrowth)],
            ["営業利益前年比", "—", pct(f.operatingGrowth)],
            ["純利益前年比", "—", pct(f.netGrowth)],
          ]}
        />
        <article>
          <small>
            —：公表実績・補足公表の不足、分母0以下、または期間不一致。前年比は同じ52週の前年のみ。ROE/ROA/配当性向は52週実績で表示。FCFは営業CF−現金設備取得、非現金再編・欠測は未算出です。
          </small>
        </article>
      </Panel>
      <Panel title="公表財政状態・企業価値">
        <article>
          <small>
            期末残高：{period(l)} ／ 公表 {date(l?.published)}
            。公表後の増資等を混ぜません。
          </small>
        </article>
        <Table
          titles="指標 公表値"
          rows={[
            ["総資産", amt(l?.endAssets)],
            ["純資産", amt(l?.endEquity)],
            ["現預金", amt(l?.cash)],
            ["有利子負債", amt(l?.debt)],
            ["自己資本比率", pct(f.equityRatio)],
            ["現在時価総額", shut ? "—（売買停止）" : amt(f.marketCap)],
            ["EV", shut ? "—（売買停止）" : amt(f.ev)],
            ["EBITDA（連続52週）", amt(f.ebitda)],
            ["EV/EBITDA", shut ? "—（売買停止）" : multiple(f.evEbitda)],
          ]}
        />
        <article>
          <small>
            EVは現在時価総額＋最新公表有利子負債−現預金。EV/EBITDAは双方が正のときのみ算出します。旧銘柄概要の年換算PERと本画面の連続52週実績は異なります。
          </small>
        </article>
      </Panel>
    </>
  );
}
type Compared = NonNullable<ReturnType<typeof compareCompanies>>;
function PeerRows({
  data,
  group,
}: {
  data: Compared;
  group: keyof typeof groups;
}) {
  const { g } = useGame(),
    keys = groups[group],
    [metric, setMetric] = useState<ComparisonMetric>(keys[0]);
  const chosen = keys.includes(metric) ? metric : keys[0],
    m = data.metrics[chosen];
  return (
    <>
      <Table
        titles="指標 対象銘柄 中央値 有効範囲 採用群・N"
        rows={keys.map((k) => {
          const v = data.metrics[k];
          return [
            comparisonMetrics[k],
            measure(k, v.target),
            measure(k, v.median),
            range((n) => measure(k, n), v.min, v.max),
            `${v.scope} ${v.count}社${v.reason ? "（" + v.reason + "）" : ""}`,
          ];
        })}
      />
      <article>
        <label>
          比較銘柄の内訳
          <select
            aria-label="比較する指標"
            value={chosen}
            onChange={(e) => setMetric(e.target.value as ComparisonMetric)}
          >
            {keys.map((k) => (
              <option key={k} value={k}>
                {comparisonMetrics[k]}
              </option>
            ))}
          </select>
        </label>
        <small>
          {m.scope} ／ 他社{m.count}社{m.reason ? " ／ " + m.reason : ""}
        </small>
      </article>
      <Table
        titles="企業 値 公表時点"
        rows={m.samples.map((s) => [
          g.companies[s.id]?.name ?? g.homeView?.name ?? g.name,
          measure(chosen, s.value),
          s.forecastPublished != null || s.balancePublished != null
            ? date(s.forecastPublished ?? s.balancePublished)
            : "同期間・公表済み",
        ])}
      />
    </>
  );
}
function RelativeRows({ data }: { data: Compared }) {
  return (
    <>
      <Table
        titles="手法 比較群・N 倍率中央値/範囲 参考株価・範囲 実株価差"
        rows={data.references.map((r) => [
          r.method,
          r.peer.scope + " " + r.peer.count + "社",
          <>
            {multiple(r.peer.median)}
            <br />
            <small>{range(multiple, r.peer.min, r.peer.max)}</small>
          </>,
          <>
            {yen(r.reference)}
            <br />
            <small>
              {range(yen, r.low, r.high)}
              {r.reason ? " ／ " + r.reason : ""}
            </small>
          </>,
          pct(r.difference),
        ])}
      />
      <article>
        <small>
          予想PERは公開された同一の今後52週予想を使用。実績52週PERは別手法・年換算なし。公表PBRとEV/EBITDAも独立。株主価値が非正なら参考株価なし。倍率の中央値・範囲は適格他社3社以上、有効値の実範囲であり、手法を平均しません。
        </small>
      </article>
    </>
  );
}
function PeerPanel({
  data,
  group,
  setGroup,
}: {
  data?: Compared;
  group: keyof typeof groups;
  setGroup: (v: keyof typeof groups) => void;
}) {
  if (!data)
    return (
      <Panel title="同業比較・倍率">
        <article>
          —：売買停止または公表比較に使える銘柄情報がありません。
        </article>
      </Panel>
    );
  const t = data.target;
  return (
    <Panel title="公表同業比較">
      <article>
        <div>
          業界 {t.industry} ／ 業態 {t.business}
        </div>
        <div>
          実績 {period(t.actualPeriod)} ・期末残高 {period(t.balancePeriod)}
        </div>
        <div>
          予想 {period(t.forecastPeriod)} ／ 公表 {date(t.forecastPublished)}
        </div>
        <small>
          対象以外の同期間・同業界を比較。指標ごとに同業態3社以上を優先し、足りなければ同業界3社以上。—は未観測・不適値または比較不足。
        </small>
      </article>
      <SubTabs
        options={["倍率法", "実績比較", "予想比較"] as const}
        value={group as "倍率法" | "実績比較" | "予想比較"}
        onChange={setGroup}
        label="比較指標の切替"
      />
      {group === "倍率法" && <RelativeRows data={data} />}
      <PeerRows key={group} data={data} group={group} />
    </Panel>
  );
}
type Scenarios = NonNullable<ReturnType<typeof evaluateCompanyScenarios>>;
const fieldLabels = {
  initialGrowth: "初期成長率（%）",
  permanentGrowth: "長期・永久成長率（%）",
  discountRate: "割引率（%）",
  exitPer: "出口PER（倍）",
} as const;
function ScenarioPanel({
  data,
  method,
  setMethod,
  change,
  reset,
}: {
  data?: Scenarios;
  method: ScenarioMethod;
  setMethod: (v: ScenarioMethod) => void;
  change: (
    m: ScenarioMethod,
    k: ScenarioKind,
    a: keyof ScenarioAssumptions,
    v: number,
  ) => void;
  reset: () => void;
}) {
  if (!data)
    return (
      <Panel title="5年試算">
        <article>—：売買停止または公開株価が未観測です。</article>
      </Panel>
    );
  const basis = data[method],
    results = data.results[method],
    keys: (keyof ScenarioAssumptions)[] =
      method === "profit"
        ? ["initialGrowth", "permanentGrowth", "discountRate", "exitPer"]
        : ["initialGrowth", "permanentGrowth", "discountRate"];
  const input = (k: ScenarioKind, key: keyof ScenarioAssumptions) => {
    const v = results[k].assumptions[key];
    return (
      <input
        type="number"
        aria-label={`${labels[method]} ${caseNames[k]} ${fieldLabels[key]}`}
        step="0.1"
        value={
          v == null || !Number.isFinite(v)
            ? ""
            : Number((v * (key === "exitPer" ? 1 : 100)).toFixed(4))
        }
        onChange={(e) =>
          change(
            method,
            k,
            key,
            e.target.value === ""
              ? NaN
              : Number(e.target.value) / (key === "exitPer" ? 1 : 100),
          )
        }
      />
    );
  };
  return (
    <Panel
      title="5年試算"
      action={
        <button type="button" onClick={reset}>
          推奨初期値に戻す
        </button>
      }
    >
      <SubTabs
        options={["利益倍率出口", "簡易FCF"] as const}
        value={labels[method]}
        onChange={(m) => setMethod(m === "利益倍率出口" ? "profit" : "fcf")}
        label="評価手法の切替"
      />
      <article>
        <div>
          {basis.label}：{amt(basis.value)} ／ {period(basis.period)} ／ 公表{" "}
          {date(basis.published)}
        </div>
        <small>
          {basis.growthSource}・初期 {pct(basis.initialGrowth * 100)}、年率金利{" "}
          {pct(data.annualRate == null ? null : data.annualRate * 100)}
          。既定割引は金利＋3/5/8pt。
        </small>
        {method === "profit" ? (
          <div>
            出口PER初期値 {multiple(basis.exitPer)}（
            {basis.exitPeerScope ?? "なし"} {basis.exitPeerCount ?? 0}
            社）。予想がなければ実績代替、赤字予想は置換しません。
          </div>
        ) : (
          <div>
            公表営業CF {amt(data.fcfComponents.cfo)} − 現金設備取得{" "}
            {amt(data.fcfComponents.capex)}。設備売却{" "}
            {amt(data.fcfComponents.equipmentSold)} は別掲。
          </div>
        )}
        {basis.reason && <p className="warn">{basis.reason}</p>}
      </article>
      <Table
        titles="前提 強気 標準 弱気"
        rows={keys.map((key) => [
          fieldLabels[key],
          ...scenarioKinds.map((k) => input(k, key)),
        ])}
      />
      <Table
        titles="推計 強気 標準 弱気"
        rows={[
          [
            "5年目の金額",
            ...scenarioKinds.map((k) => amt(results[k].years?.at(-1)?.amount)),
          ],
          ["終価", ...scenarioKinds.map((k) => amt(results[k].terminalValue))],
          [
            "終価現在価値",
            ...scenarioKinds.map((k) => amt(results[k].presentTerminal)),
          ],
          ...(method === "fcf"
            ? [
                [
                  "5年FCF現在価値",
                  ...scenarioKinds.map((k) => amt(results[k].presentFlows)),
                ],
              ]
            : []),
          ["参考株主価値", ...scenarioKinds.map((k) => amt(results[k].equity))],
          [
            "参考株価（円/株）",
            ...scenarioKinds.map((k) => yen(results[k].sharePriceYen)),
          ],
          [
            "実株価との差",
            ...scenarioKinds.map((k) => pct(results[k].difference)),
          ],
          ["未算出理由", ...scenarioKinds.map((k) => results[k].reason ?? "—")],
        ]}
      />
      <details>
        <summary>年次推計と成長率・割引の内訳</summary>
        <Table
          titles="年度 強気 標準 弱気"
          rows={Array.from({ length: 5 }, (_, i) => [
            `${i + 1}年目`,
            ...scenarioKinds.map((k) => {
              const y = results[k].years?.[i];
              return y ? (
                <>
                  {amt(y.amount)}
                  <br />
                  <small>
                    {y.appliedGrowth == null
                      ? "1年目基準"
                      : pct(y.appliedGrowth * 100)}
                    {y.presentValue == null
                      ? ""
                      : " ／ 現在価値 " + amt(y.presentValue)}
                  </small>
                </>
              ) : (
                "—"
              );
            }),
          ])}
        />
      </details>
      <article>
        <small>
          {method === "profit"
            ? "1年目の公表純利益を基準とし、2〜5年目の成長を適用。5年目純利益×出口PERを5年割引。利益法に中間配当やFCFを加算しません。"
            : "利払後の簡易株主向けFCF（借入増減・配当なしと仮定）。5年のFCF現在価値＋終価現在価値。FCFF/WACC/EVではなく、純負債を二重控除しません。"}{" "}
          初期成長±20%、永久成長0〜2%、割引率は永久成長より大きい正値。あくまで仮定による参考試算です。本編・保存・注文・株価は変更しません。
        </small>
      </article>
    </Panel>
  );
}
export function CompanyValuation({ id }: { id: number }) {
  const { g } = useGame(),
    stocks = g.economy.exchange ?? [],
    x = stocks[id];
  const [tab, setTab] = useState<"公表業績" | "同業比較・倍率" | "5年試算">(
      "公表業績",
    ),
    [group, setGroup] = useState<keyof typeof groups>("倍率法"),
    [method, setMethod] = useState<ScenarioMethod>("profit"),
    [overrides, setOverrides] = useState<ScenarioOverrides>({});
  const data = useMemo(
    () =>
      tab === "同業比較・倍率"
        ? compareCompanies(stocks, id, g.week)
        : undefined,
    [stocks, id, g.week, tab],
  );
  const scenario = useMemo(
    () =>
      tab === "5年試算"
        ? evaluateCompanyScenarios(
            stocks,
            id,
            g.week,
            g.economy.rate,
            overrides,
          )
        : undefined,
    [stocks, id, g.week, g.economy.rate, overrides, tab],
  );
  if (!x) return null;
  const financial =
    tab === "公表業績" ? companyFinancialMetrics(x, g.week) : undefined;
  const r = data?.references[0],
    s = scenario?.results[method].standard;
  const advice =
    tab === "公表業績"
      ? adviceText(
          financial?.annual
            ? `公表52週の営業利益率${pct(financial.margin)}を確認しましょう。`
            : "公表実績が揃うまで投資評価を保留しましょう。",
          "直近公表期と実績52週を分け、未観測の財務は推定しません。",
        )
      : tab === "同業比較・倍率"
        ? adviceText(
            r?.reference != null
              ? `予想PER法の参考株価は${yen(r.reference)}、実株価比${pct(r.difference)}です。`
              : "予想PER法は未算出。比較条件を先に確認しましょう。",
            r?.reason ??
              `同期間の${r?.peer.scope ?? "公表比較"} ${r?.peer.count ?? 0}社による参考です。`,
            "各手法の差は不確実性です。買付余力は自社資金計画で別途確認してください。",
          )
        : adviceText(
            s?.sharePriceYen != null
              ? `標準ケースの参考株価は${yen(s.sharePriceYen)}です。`
              : "標準ケースの未算出条件を確認しましょう。",
            s?.reason ??
              "初期成長率・割引率・出口の前提を変更し、強気と弱気の差を確認してください。",
            "試算は価格・注文を変えません。自社資金計画は別途確認してください。",
          );
  return (
    <div className="companyValuation">
      <Hint text={advice} />
      <SubTabs
        options={["公表業績", "同業比較・倍率", "5年試算"] as const}
        value={tab}
        onChange={setTab}
        label="企業価値の表示切替"
      />
      {tab === "公表業績" ? (
        <PublicFinancials stock={x} week={g.week} />
      ) : tab === "同業比較・倍率" ? (
        <PeerPanel data={data} group={group} setGroup={setGroup} />
      ) : (
        <ScenarioPanel
          data={scenario}
          method={method}
          setMethod={setMethod}
          reset={() => setOverrides({})}
          change={(m, k, key, value) =>
            setOverrides((old) => ({
              ...old,
              [m]: { ...old[m], [k]: { ...old[m]?.[k], [key]: value } },
            }))
          }
        />
      )}
    </div>
  );
}
