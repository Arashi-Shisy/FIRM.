import { useMemo, type ReactNode } from "react";
import { Directory } from "../components/Directory";
import { useView } from "../components/navigation";
import { money } from "../components/ui";
import { Delta } from "../components/Visual";
import {
  companySegmentLabel,
  classifySegments,
} from "../engine/companySegments";
import { companyFinancialMetrics } from "../engine/companyFinancials";
import { catalogueOf, itemAt, publicProduct } from "../engine/lifecycle";
import { indexPosition } from "../engine/stockIndex";
import {
  outstanding,
  shares,
  sharePrice,
  valuation,
  yen,
} from "../engine/stocks";
import type { Game } from "../engine/types";
import { fmt, weekName } from "./Stocks";

export function publicCompanyInfo(g: Game, id: number) {
  const x = g.economy.exchange?.[id];
  const segment = x?.listed
    ? x.publicSegments
        ?.filter((p) => p.published <= g.week && p.last <= p.published)
        .at(-1)
    : undefined;
  const label = x?.listed
    ? { ...classifySegments(segment), source: segment ? "公表決算" : "未公表" }
    : companySegmentLabel(g, id);
  // catalogueOf includes private preparation items; only the public subset is searchable.
  const products =
    id === g.companies.length || g.economy.firms[id]?.business
      ? catalogueOf(g, id).flatMap((r) => {
          const p = itemAt(g, r);
          return p && publicProduct(p) ? [p.name, p.category ?? ""] : [];
        })
      : [];
  return {
    ...label,
    published: segment?.published,
    search: [
      label.industry,
      label.business,
      ...products,
      ...(segment?.lines.map((l) => l.category) ?? []),
    ].join(" "),
  };
}

const asNumber = (n: number | null | undefined) =>
  typeof n === "number" && Number.isFinite(n) ? n : null;
const positiveRatio = (a?: number, b?: number) =>
  a != null && b != null && b > 0 ? asNumber(a / b) : null;
const number = (n: number | null | undefined, suffix = "") =>
  n != null && Number.isFinite(n) ? fmt(n) + suffix : "—";
const amount = (n: number | null | undefined) =>
  n != null && Number.isFinite(n) ? money(n) : "—";
export function quoteChange(g: Game, id: number) {
  const x = g.economy.exchange![id],
    prior = x.bars.at(-2);
  return prior?.close && indexPosition(g, id).listed
    ? asNumber((x.price / prior.close - 1) * 100)
    : null;
}

export function screenerRows(g: Game, watchIds?: readonly number[]) {
  return (g.economy.exchange ?? []).flatMap((x, id) => {
    if (watchIds ? !watchIds.includes(id) : !x.listed) return [];
    const active =
      indexPosition(g, id).listed && outstanding(x) > 0 && x.price > 0;
    const f = companyFinancialMetrics(x, g.week);
    const label = publicCompanyInfo(g, id);
    // The existing public forecast period is preserved, not annualized from private records.
    const forecast = x.listed
      ? x.outlook?.consensus
          .filter(
            (s) =>
              s.week <= g.week &&
              s.forward.last - s.forward.first === 51 &&
              s.forward.last >= g.week,
          )
          .reduce<(typeof x.outlook.consensus)[number] | undefined>(
            (best, s) => (!best || s.week >= best.week ? s : best),
            undefined,
          )
      : undefined;
    const legacy = valuation(x, g.week);
    const cap = active ? asNumber(x.price * outstanding(x)) : null;
    const next = forecast?.forward.range.median;
    const name = g.companies[id]?.name ?? g.name;
    return [
      {
        id,
        x,
        name,
        label,
        active,
        inactiveLabel:
          x.listed ||
          g.economy.firms[id]?.book.failed != null ||
          g.economy.firms[id]?.business?.absorbed
            ? "停止"
            : "未上場",
        search: name + " " + label.search,
        price: active ? asNumber(yen(x)) : null,
        change: quoteChange(g, id),
        volume: x.bars.length ? shares(x, x.bars.at(-1)!.volume) : null,
        cap,
        legacyPer: active ? asNumber(legacy.per) : null,
        legacyPbr: active ? asNumber(legacy.pbr) : null,
        dividendYield: active ? asNumber(legacy.yield) : null,
        annual: f.annual,
        period: f.period,
        latest: f.latest,
        margin: asNumber(f.margin),
        roe: asNumber(f.roe),
        roa: asNumber(f.roa),
        salesGrowth: asNumber(f.salesGrowth),
        actualPer:
          active && cap != null ? positiveRatio(cap, f.annual?.net) : null,
        forecastPer:
          active && cap != null ? positiveRatio(cap, next?.net) : null,
        pbr:
          active && cap != null
            ? positiveRatio(cap, f.latest?.endEquity)
            : null,
        evEbitda: active ? asNumber(f.evEbitda) : null,
        forecastNet: next?.net,
        forecastPeriod: forecast?.forward,
        forecastPublished: forecast?.week,
      },
    ];
  });
}
const titles = [
  "銘柄",
  "業界",
  "業態",
  "現在株価(円/株)",
  "前週比",
  "出来高(株)",
  "時価総額(万円)",
  "従来年換算PER",
  "従来PBR",
  "実績配当利回り(52週・%)",
  "実績売上(52週・万円)",
  "実績営業利益(52週・万円)",
  "実績純利益(52週・万円)",
  "営業利益率(%)",
  "ROE(%)",
  "ROA(%)",
  "売上前年比(%)",
  "実績期間",
  "予想純利益(52週・万円)",
  "予想PER",
  "実績52週PER",
  "公表PBR",
  "EV/EBITDA",
  "予想期間",
  "決算公表",
] as const;
const fixed = titles.slice(0, 3);
const groups = [
  [...fixed, ...titles.slice(3, 10)],
  [...fixed, ...titles.slice(10, 18)],
  [...fixed, "現在株価(円/株)", "時価総額(万円)", ...titles.slice(18)],
];
const periodText = (p?: { first: number; last: number }) =>
  p ? `第${p.first}〜${p.last}週` : "—";
export function StockScreener({
  g,
  choose,
  watch,
  watchIds,
}: {
  g: Game;
  choose: (id: number) => ReactNode;
  watch?: (id: number) => ReactNode;
  watchIds?: readonly number[];
}) {
  const [view, set] = useView(
    watchIds ? "watchScreenerView" : "stockScreenerView",
    0,
  );
  const rows = useMemo(() => screenerRows(g, watchIds), [g, watchIds]);
  const hidden = titles.filter((t) => !(groups[view] ?? groups[0]).includes(t));
  return (
    <>
      <div className="tabs capitalScreenerTabs" aria-label="銘柄一覧の表示項目">
        {["株価・取引", "業績", "評価"].map((t, i) => (
          <button
            key={t}
            type="button"
            aria-pressed={view === i}
            className={view === i ? "on" : ""}
            onClick={() => set(i)}
          >
            {t}
          </button>
        ))}
      </div>
      <small className="capitalScreenerNote">
        業界・業態は公表決算に基づく分類。未公表は不明、非上場は公開情報の暫定分類。実績52週と市場予想52週は別の期間・指標です。
      </small>
      {watchIds && !rows.length && (
        <small className="capitalScreenerNote">
          ウォッチ銘柄がありません。上場銘柄の☆から登録できます。
        </small>
      )}
      <Directory
        memoryKey={watchIds ? "watchStocks" : "stocks"}
        data={rows}
        groupBy={(r) => r.label.industry}
        groupTitle="業界"
        groupAllLabel="すべての業界"
        own={(r) => r.id === g.companies.length}
        ownLabel="自社株のみ"
        search={(r) => r.search}
        order={{
          時価総額順: (r) => r.cap ?? -Infinity,
          騰落率順: (r) => r.change ?? -Infinity,
          出来高順: (r) => r.volume ?? -Infinity,
          配当利回り順: (r) => r.dividendYield ?? -Infinity,
        }}
        titles={titles.join(" ")}
        hidden={hidden}
        values={(r) => [
          r.name,
          r.label.industry,
          r.label.business,
          r.price,
          r.change,
          r.volume,
          r.cap,
          r.legacyPer,
          r.legacyPbr,
          r.dividendYield,
          r.annual?.sales,
          r.annual?.operating,
          r.annual?.net,
          r.margin,
          r.roe,
          r.roa,
          r.salesGrowth,
          periodText(r.period),
          r.forecastNet,
          r.forecastPer,
          r.actualPer,
          r.pbr,
          r.evEbitda,
          periodText(r.forecastPeriod),
          r.latest?.published,
        ]}
        row={(r) => [
          <span className="stockNameActions">
            {choose(r.id)}
            {watch?.(r.id)}
          </span>,
          <span title={r.label.source}>
            {r.label.industry}
            {r.label.source === "暫定" ? "（暫定）" : ""}
          </span>,
          r.label.business,
          r.active ? sharePrice(r.x) : r.inactiveLabel,
          <>
            {number(r.change, "%")}{" "}
            {r.change == null ? null : (
              <Delta now={r.x.price} prev={r.x.bars.at(-2)?.close} />
            )}
          </>,
          r.volume == null
            ? "未集計"
            : fmt(r.volume) +
              (r.x.bars.at(-1)!.week === g.week
                ? "（今週途中）"
                : "（直近確定）"),
          amount(r.cap),
          number(r.legacyPer),
          number(r.legacyPbr),
          number(r.dividendYield, "%"),
          amount(r.annual?.sales),
          amount(r.annual?.operating),
          amount(r.annual?.net),
          number(r.margin, "%"),
          number(r.roe, "%"),
          number(r.roa, "%"),
          number(r.salesGrowth, "%"),
          periodText(r.period),
          amount(r.forecastNet),
          number(r.forecastPer),
          number(r.actualPer),
          number(r.pbr),
          number(r.evEbitda),
          <>
            {periodText(r.forecastPeriod)}
            {r.forecastPublished != null && (
              <small> 更新 {weekName(r.forecastPublished)}</small>
            )}
          </>,
          r.latest ? weekName(r.latest.published) : "—",
        ]}
      />
    </>
  );
}
