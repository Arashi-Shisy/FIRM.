import { CompanyValuation } from "./CompanyValuation";
import { companySegmentLabel } from "../engine/companySegments";
import { plannedGuidance } from "../engine/forecastDraft";
import { StockOutlookView } from "./StockOutlookView";
import { Hint } from "./Guide";
import { adviceText } from "./advice";
import { cashPlan } from "../engine/accounting";
import { gameDate } from "./display";
import { Crest, Delta } from "../components/Visual";
import { longCandles, shares, sharePrice, yen } from "../engine/stocks";
import { useState, type ReactNode } from "react";
import { Periods } from "../components/Periods";
import {
  historyBounds,
  historySpan,
  historyWindow,
  spanLabel,
} from "../engine/history";
import { Panel, Table, Modal, useGame, money } from "../components/ui";
import { Directory } from "../components/Directory";
import { equity, assets, playerBook } from "../engine/accounting";
import {
  outstanding,
  percent,
  valuation,
  quoteStock,
  tradeRoom,
  ipoReference,
  stockOrder,
  type StockCommand,
  type Stock,
} from "../engine/stocks";
import type { Game } from "../engine";

export const fmt = (n?: number | null) =>
  n == null ? "—" : n.toLocaleString("ja-JP", { maximumFractionDigits: 2 });
export const weekName = gameDate;
export const labels = {
  ipo: "IPOを実行",
  issue: "新株発行",
  buyback: "自社株買い",
  cancel: "自己株式の消却",
  dividend: "配当",
  split: "株式分割",
  merge: "株式併合",
  buy: "買付",
  sell: "売却",
};
export type Action = keyof typeof labels;
export function Order({
  action,
  target,
  close,
}: {
  action: Action;
  target: number;
  close: () => void;
}) {
  const { g, dispatch } = useGame();
  const home = g.companies.length,
    trade = action === "buy" || action === "sell",
    id = trade ? target : home;
  const x = g.economy.exchange![id],
    issue = action === "ipo" || action === "issue",
    ratio = action === "merge" || action === "split";
  const reference =
    action === "ipo" ? ipoReference(g, id) : Math.round(x.price);
  const [qty, set] = useState(ratio ? 2 : action === "ipo" ? 5 : 1),
    [price, bid] = useState(reference);
  const [include, setInclude] = useState(false);
  const projection =
    action === "ipo"
      ? plannedGuidance(g, g.playerFoundedWeek ?? 1).expected
      : undefined;
  const cmd: StockCommand = trade
    ? { type: action, target, qty }
    : {
        type: action,
        qty,
        ...(issue ? { price } : {}),
        ...(include && projection ? { guidance: projection } : {}),
      };
  function preview(state: Game) {
    const y = state.economy.exchange![id],
      n = outstanding(y),
      h = y.holders[home],
      b = state.book ?? playerBook(state);

    const value = equity(b.balance),
      total = assets(b.balance);
    return {
      現預金: money(state.cash),
      発行済株式数: fmt(shares(y, y.issued)),
      自己株式: fmt(shares(y, y.treasury)),
      [trade ? "保有株数" : "創業者持株数"]: fmt(
        shares(y, trade ? (h?.qty ?? 0) : y.founder),
      ),
      [trade ? "自社持株比率" : "創業者持株比率"]:
        fmt(percent(y, trade ? (h?.qty ?? 0) : y.founder)) + "%",
      純資産: money(value),
      自己資本比率: total ? fmt((value / total) * 100) + "%" : "—",
      ...(trade
        ? { 実現損益: money(h?.realized ?? 0), 取得原価: money(h?.cost ?? 0) }
        : {
            EPS: g.history.length
              ? sharePrice(
                  y,
                  (g.history.slice(-52).reduce((v, r) => v + r.net, 0) * 52) /
                    Math.min(52, g.history.length) /
                    n,
                )
              : "—",
            BPS: sharePrice(y, value / n),
            株価: y.listed ? sharePrice(y) : "未上場",
          }),
    };
  }
  const before = preview(g);
  let after: Record<string, string> | undefined,
    error = "",
    delta = 0;
  try {
    const next = stockOrder(g, cmd);
    delta = next.cash - g.cash;
    after = preview(next);
  } catch (err) {
    error = (err as Error).message;
  }
  const buying = action === "buy" || action === "buyback";
  return (
    <Modal
      title={
        (trade ? g.companies[target].name : g.name) + "　" + labels[action]
      }
      close={close}
      ok={after ? "確定する" : undefined}
      submit={
        after
          ? () => {
              dispatch(cmd);
              close();
            }
          : undefined
      }
    >
      <Hint
        text={
          after
            ? adviceText(
                issue
                  ? "調達額と創業者の持株比率を見比べましょう。"
                  : "給与と事業資金を確保してから投資しましょう。",
                "実行後の現預金は" +
                  after.現預金 +
                  "、今週の確定支払い・計画支出反映後は約" +
                  money(cashPlan(g).forecast + delta) +
                  "の見込みです。",
              )
            : error
        }
      />
      <label>
        {ratio
          ? "倍率（2〜10）"
          : action === "dividend"
            ? x.lot
              ? "1株あたり配当（円）"
              : "1株あたり配当（万円）"
            : x.lot
              ? "取引単位数（1単位＝" + fmt(shares(x, 1)) + "株）"
              : "株数（旧世界・1単位＝1株）"}
        <input
          name="quantity"
          type="number"
          min={1}
          value={qty || ""}
          onChange={(e) => set(+e.target.value)}
        />
      </label>
      {!ratio && action !== "dividend" && (
        <small>換算 {fmt(shares(x, qty))}株</small>
      )}
      {issue && (
        <label>
          発行価格（万円/取引単位）　基準 {fmt(reference)}万円/単位
          <input
            name="issuePrice"
            type="number"
            min={1}
            value={price || ""}
            onChange={(e) => bid(+e.target.value)}
          />
          <small>
            1株換算 {sharePrice(x, price)}　基準 {sharePrice(x, reference)}
          </small>
        </label>
      )}
      {projection && (
        <label>
          <input
            type="checkbox"
            checked={include}
            onChange={(e) => setInclude(e.target.checked)}
          />
          上場と同時に通期試算を公表（売上高 {money(projection.sales)}、営業利益{" "}
          {money(projection.operating)}、純利益 {money(projection.net)}
          ）。編集する場合は上場後に開発・広報から公表できます。
        </label>
      )}
      {ratio && (
        <p>
          {action === "split" ? "1株 → " + qty + "株" : qty + "株 → 1株"}
          　端株が発生する併合は不可
        </p>
      )}
      {(trade || buying) && (
        <p>
          1株 {sharePrice(x, quoteStock(x, buying, g.week, qty))}　
          入力単価での取引余力 {fmt(tradeRoom(g, x, buying, qty))}単位　
          {buying
            ? "売出可能 " +
              fmt(
                shares(
                  x,
                  x.funds.reduce((a, b) => a + b, 0),
                ),
              ) +
              " 株"
            : "保有 " + fmt(shares(x, x.holders[home]?.qty ?? 0)) + " 株"}
        </p>
      )}
      {after && (
        <p>
          <b>資金増減　{money(delta)}</b>
        </p>
      )}
      {error && <p className="warn">{error}</p>}
      <Table
        titles="指標 実行前 実行後"
        rows={Object.entries(before).map(([k, v]) => [
          k,
          v,
          <b className={after && after[k] !== v ? "on" : ""}>
            {after?.[k] ?? "—"}
          </b>,
        ])}
      />
      {!trade && (
        <small>
          EPSは直近最大52週の純利益を年換算した試算。EPSとBPSは1株あたりの円表示。
        </small>
      )}
    </Modal>
  );
}

export function Candles({ x }: { x: Stock }) {
  const { g } = useGame();
  const [range, set] = useState(13),
    [end, setEnd] = useState<number>(),
    [selected, pick] = useState<number>();
  const latest = x.bars.at(-1)?.week ?? g.week;
  const first = x.archive?.[0]?.week ?? x.bars[0]?.week ?? latest;
  const bounds = historyBounds(range, first, latest, end);
  const span = historySpan(range, bounds, x.bars[0]?.week ?? Infinity);
  const bars = historyWindow(
      span === 1 ? x.bars : longCandles(x, span),
      (r) => r.week,
      bounds,
    ),
    last = bars.find((r) => r.week === selected) ?? bars.at(-1);
  const controls = (
    <Periods
      value={range}
      onChange={(n) => {
        set(n);
        pick(undefined);
      }}
      first={first}
      last={latest}
      end={end}
      onEnd={(n) => {
        setEnd(n);
        pick(undefined);
      }}
      grain={spanLabel(span)}
      longLabel={latest - first + 1 > 260 ? "全期間・年足" : "全期間・四半期足"}
    />
  );
  if (!last)
    return (
      <>
        {controls}
        <article>選択した期間に記録がありません。</article>
      </>
    );
  const events = [
    ...(x.outlook?.actuals ?? []).map((r) => ({
      week: r.published,
      text: "四半期決算",
    })),
    ...(x.outlook?.guidance ?? []).map((r, i, rows) => ({
      week: r.published,
      text: i && rows[i - 1].last === r.last ? "業績予想修正" : "業績予想公表",
    })),
    ...(x.irWeeks ?? (x.ir ? [x.ir.week] : [])).map((week) => ({
      week,
      text: "IR発信",
    })),
  ].filter((r) => r.week <= g.week);
  const marker = (end: number) =>
    events.filter((r) => r.week <= end && r.week > end - span);
  const max = Math.max(...bars.map((r) => r.high)),
    min = Math.min(...bars.map((r) => r.low)),
    volume = Math.max(1, ...bars.map((r) => r.volume));
  const y = (p: number) =>
      max === min ? 84 : 12 + ((max - p) * 134) / (max - min),
    w = 534 / bars.length;
  return (
    <>
      {controls}
      <article className="candles">
        <div>
          {weekName(last.week)}
          {span === 1
            ? last.week === g.week
              ? "・今週途中"
              : "・確定"
            : "・集計末週"}
          　
          {last.volume
            ? "始 " +
              sharePrice(x, last.open) +
              "　高 " +
              sharePrice(x, last.high) +
              "　安 " +
              sharePrice(x, last.low) +
              "　終 " +
              sharePrice(x, last.close)
            : "約定なし"}
          　出来高 {fmt(shares(x, last.volume))}株
          {marker(last.week).length > 0 && (
            <small>
              {"　"}●{" "}
              {Array.from(new Set(marker(last.week).map((r) => r.text))).join(
                "・",
              )}
            </small>
          )}
        </div>
        <svg viewBox="0 0 600 218" role="img" aria-label="ローソク足と出来高">
          {[max, (max + min) / 2, min].map((v, i) => (
            <g key={i}>
              <path d={`M0 ${12 + i * 67}H534`} stroke="var(--line)" />
              <text x="540" y={16 + i * 67}>
                {fmt(yen(x, v))}
              </text>
            </g>
          ))}
          {bars.map((r, i) => {
            const prev = bars[i - 1]?.close ?? r.open;
            const direction = r.close - r.open || r.close - prev;
            const color = !direction
              ? "var(--sub)"
              : direction > 0
                ? "var(--production)"
                : "var(--publicity)";
            const width = Math.min(20, w * 0.67),
              h = (36 * r.volume) / volume;
            return (
              <g
                key={r.week}
                transform={`translate(${(i + 0.5) * w} 0)`}
                fill={color}
              >
                {marker(r.week).length > 0 && (
                  <circle cy={5} r={3} fill="var(--link)">
                    <title>
                      {marker(r.week)
                        .map((e) => weekName(e.week) + " " + e.text)
                        .join(" / ")}
                    </title>
                  </circle>
                )}
                <line y1={y(r.high)} y2={y(r.low)} stroke={color} />
                <rect
                  x={-width / 2}
                  width={width}
                  y={y(Math.max(r.open, r.close))}
                  height={Math.max(2, Math.abs(y(r.open) - y(r.close)))}
                />
                <rect
                  x={-width / 2}
                  width={width}
                  y={196 - h}
                  height={h}
                  opacity=".65"
                />
                <rect
                  x={-w / 2}
                  width={w}
                  height="198"
                  fill="var(--link)"
                  opacity={r === last ? 0.13 : 0}
                  onPointerEnter={() => pick(r.week)}
                  onClick={() => pick(r.week)}
                />
              </g>
            );
          })}
          <text y="214">{weekName(bars[0].week)}</text>
          <text x="534" y="214" textAnchor="end">
            {weekName(bars.at(-1)!.week)}
          </text>
        </svg>
      </article>
    </>
  );
}
export function Details({
  id,
  order,
  capital,
  watchControl,
}: {
  id: number;
  order: (a: Action) => void;
  capital: ReactNode;
  watchControl?: ReactNode;
}) {
  const { g } = useGame(),
    e = g.economy,
    x = e.exchange![id],
    home = g.companies.length,
    v = valuation(x, g.week),
    h = x.holders[home],
    name = g.companies[id]?.name ?? g.name;
  const classification = companySegmentLabel(g, id);
  const owners = [
    { name: "創業者", qty: x.founder },
    ...x.funds.map((qty, i) => ({ name: e.investors[i].name, qty })),
    ...Object.entries(x.holders).map(([key, h]) => ({
      name: g.companies[+key]?.name ?? g.name,
      qty: h.qty,
    })),
  ]
    .filter((o) => o.qty)
    .sort((a, b) => b.qty - a.qty);
  const failed = e.firms[id]?.book.failed != null;
  const [part, setPart] = useState(x.listed ? 0 : 2);
  if (!x.listed)
    return (
      <>
        <div className="capitalSecuritySummary">
          <Panel title={name + "　｜　未上場企業"}>
            <div className="identity">
              <Crest name={name} />
              <div className="securityIdentityName">
                <strong>{name}</strong>未上場 ／ {classification.industry}・
                {classification.business}（暫定）
              </div>
              <aside />
              {watchControl}
              {id === home && (
                <div>
                  <small>IPO参考企業価値（万円）</small>
                  <strong>{money(ipoReference(g, id) * outstanding(x))}</strong>
                </div>
              )}
            </div>
            <article>
              公開市場の株価・出来高・売買はありません。
              {id === home
                ? "公開価格は資本政策で試算できます。"
                : "他社の非公開決算は表示しません。"}
            </article>
          </Panel>
        </div>
        <div className="capitalSecurityBody capitalBody">{capital}</div>
      </>
    );
  return (
    <>
      <div className="capitalSecuritySummary">
        <Panel
          title={failed ? "売買停止" : "銘柄分析"}
          action={
            id !== home &&
            !failed && (
              <span>
                <button className="primary" onClick={() => order("buy")}>
                  買付
                </button>{" "}
                <button disabled={!h?.qty} onClick={() => order("sell")}>
                  売却
                </button>
              </span>
            )
          }
        >
          <div className="identity">
            <Crest name={name} />
            <div className="securityIdentityName">
              <strong>{name}</strong>
              {id === home ? "自社" : e.firms[id].ceo.strategy}
              <br />
              <small>
                {classification.industry}・{classification.business}（
                {classification.source}）
              </small>
            </div>
            <aside />
            {watchControl}
            <div>
              <small>現在株価（円/株）</small>
              <strong>
                {sharePrice(x)}{" "}
                <Delta now={x.price} prev={x.bars.at(-2)?.close} />
              </strong>
            </div>
          </div>
          <article className="capitalQuoteNote">
            {x.report ? "決算公表 " + weekName(x.report.week) : "初回決算待ち"}
            {h && (
              <span>
                　 保有 {fmt(shares(x, h.qty))}株　評価損益{" "}
                {money(x.price * h.qty - h.cost)}
                　実現損益 {money(h.realized)}
              </span>
            )}
          </article>
          <Table
            titles="発行済株式 自己株式 時価総額(万円) PER(倍) PBR(倍) EPS BPS 実績配当利回り(%)"
            rows={[
              [
                fmt(shares(x, x.issued)),
                fmt(shares(x, x.treasury)),
                money(v.cap),
                fmt(v.per),
                fmt(v.pbr),
                v.eps == null ? "—" : sharePrice(x, v.eps),
                v.bps == null ? "—" : sharePrice(x, v.bps),
                fmt(v.yield) + "%",
              ],
            ]}
          />
        </Panel>
      </div>
      <div className="tabs capitalSecurityTabs">
        {[
          "株価推移",
          "株主構成",
          "資本関係・買収",
          "適時開示",
          "業績予想",
          "企業価値",
        ].map((label, i) => (
          <button
            type="button"
            key={label}
            className={part === i ? "on" : ""}
            aria-pressed={part === i}
            onClick={() => setPart(i)}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        className={
          "capitalSecurityBody " + (part === 1 ? "capitalList" : "capitalBody")
        }
      >
        {part === 0 && (
          <Panel title="株価（円/株）・出来高（株）　｜　分割調整済">
            <Candles x={x} />
          </Panel>
        )}
        {part === 1 && (
          <Panel title="株主構成　｜　自己株式を除く">
            <Directory
              data={owners}
              search={(o) => o.name}
              titles="株主 株数 持株比率"
              row={(o) => [
                o.name,
                fmt(shares(x, o.qty)),
                fmt(percent(x, o.qty)) + "%",
              ]}
            />
          </Panel>
        )}
        {part === 2 && capital}
        {part === 4 && <StockOutlookView stock={x} week={g.week} />}
        {part === 5 && <CompanyValuation key={id} id={id} />}
        {part === 3 && (
          <Panel title="適時開示">
            <article>
              <small>
                EPSは公表済み最大4四半期の年換算。BPSは開示後の資本政策を反映。利回りは直近52週実績。PERは年換算公表利益、PBR・BPSは公表純資産基準。—は未公表・算出不能。
              </small>
              {x.ir && (
                <p>
                  {weekName(x.ir.week)}　IR　{x.ir.message}
                </p>
              )}
              {x.events.slice(0, 4).map((a, i) => (
                <div key={i}>
                  {weekName(a.week)}　{a.text}
                </div>
              ))}
            </article>
          </Panel>
        )}
      </div>
    </>
  );
}
