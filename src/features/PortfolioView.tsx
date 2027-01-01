import { useMemo, type ReactNode } from "react";
import { Directory } from "../components/Directory";
import { useView } from "../components/navigation";
import { money } from "../components/ui";
import { equityRelationship } from "../engine/ownership";
import { companySegmentLabel } from "../engine/companySegments";
import { indexPosition } from "../engine/stockIndex";
import { shares, percent, yen, sharePrice } from "../engine/stocks";
import type { Game } from "../engine/types";
import { Hint } from "./Guide";
import { adviceText } from "./advice";
import { fmt } from "./Stocks";
export function portfolioSummary(g: Game) {
  const home = g.companies.length;
  const rows = (g.economy.exchange ?? []).flatMap((x, id) => {
    const h = x.holders[home];
    if (!h) return [];
    const active =
      indexPosition(g, id).listed && x.price > 0 && x.issued > x.treasury;
    const firm = g.economy.firms[id];
    const stopped =
      firm?.book.failed != null ||
      !!firm?.business?.absorbed ||
      !!firm?.book.closed;
    const state = stopped ? "停止" : active ? "上場" : "未上場";
    const industry = companySegmentLabel(g, id).industry;
    return [
      {
        id,
        x,
        h,
        name: g.companies[id]?.name ?? g.name,
        industry,
        state,
        marketValue: active && h.qty > 0 ? x.price * h.qty : null,
        unrealized: active && h.qty > 0 ? x.price * h.qty - h.cost : null,
      },
    ];
  });
  const listedValue = rows.reduce((s, r) => s + (r.marketValue ?? 0), 0);
  const listedProfit = rows.reduce((s, r) => s + (r.unrealized ?? 0), 0);
  const unlistedCost = rows.reduce(
    (s, r) => s + (r.state === "未上場" && r.h.qty > 0 ? r.h.cost : 0),
    0,
  );
  const stoppedCost = rows.reduce(
    (s, r) => s + (r.state === "停止" && r.h.qty > 0 ? r.h.cost : 0),
    0,
  );
  const realized = rows.reduce((s, r) => s + r.h.realized, 0);
  const income = rows.reduce((s, r) => s + r.h.income, 0);
  const concentration = rows
    .filter((r) => r.marketValue != null && r.marketValue > 0)
    .map((r) => ({
      ...r,
      weight: listedValue > 0 ? (r.marketValue! * 100) / listedValue : null,
    }))
    .sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0) || a.id - b.id);
  const industries = new Map<string, number>();
  for (const r of concentration)
    industries.set(
      r.industry,
      (industries.get(r.industry) ?? 0) + r.marketValue!,
    );
  const sectors = [...industries.entries()]
    .map(([industry, value]) => ({
      industry,
      value,
      weight: listedValue > 0 ? (value * 100) / listedValue : null,
    }))
    .sort(
      (a, b) => b.value - a.value || a.industry.localeCompare(b.industry, "ja"),
    );
  return {
    rows,
    listedValue,
    listedProfit,
    unlistedCost,
    stoppedCost,
    realized,
    income,
    concentration,
    sectors,
  };
}
export function portfolioAdvice(
  g: Game,
  p: ReturnType<typeof portfolioSummary>,
) {
  const a = p.concentration[0],
    b = p.sectors[0];
  if (!a)
    return adviceText(
      "上場時価の集中度は算出できません。",
      "取引可能な上場保有株式がありません。未上場・停止は取得原価を別に確認してください。",
    );
  return adviceText(
    `${a.name}への投資偏りを確認しましょう。`,
    `上場保有時価の${fmt(a.weight)}%が同社、最大業界は${b.industry}（${fmt(b.weight)}%）。`,
    "グループ支配目的や自社事業との関係も考慮してください。未上場・停止株式の取得原価は集中度の分母に含みません。",
    `現在の現預金は${money(g.cash)}。投資前に給与・借入・事業資金を確保してください。`,
  );
}
const value = (n: number | null) => (n == null ? "—" : money(n));
const pct = (n: number | null) => (n == null ? "—" : fmt(n) + "%");
export function PortfolioView({
  g,
  choose,
}: {
  g: Game;
  choose: (id: number) => ReactNode;
}) {
  const p = useMemo(() => portfolioSummary(g), [g]);
  const [tab, setTab] = useView("portfolioTab", 0);
  const [includeClosed, setClosed] = useView("portfolioClosed", true);
  return (
    <>
      <Hint text={portfolioAdvice(g, p)} />
      <article className="capitalPortfolioSummary">
        <span>
          上場評価額 <b>{money(p.listedValue)}</b>
        </span>
        <span>
          上場評価損益 <b>{money(p.listedProfit)}</b>
        </span>
        <span>
          実現損益 <b>{money(p.realized)}</b>
        </span>
        <span>
          受取配当 <b>{money(p.income)}</b>
        </span>
        <span>未上場取得原価 {money(p.unlistedCost)}</span>
        <span>停止取得原価 {money(p.stoppedCost)}</span>
      </article>
      <div className="tabs" aria-label="保有資産の表示">
        {["保有銘柄", "銘柄集中度", "業界集中度"].map((t, i) => (
          <button
            type="button"
            key={t}
            className={tab === i ? "on" : ""}
            aria-pressed={tab === i}
            onClick={() => setTab(i)}
          >
            {t}
          </button>
        ))}
        {tab === 0 && (
          <button
            type="button"
            className={includeClosed ? "on" : ""}
            aria-pressed={includeClosed}
            onClick={() => setClosed(!includeClosed)}
          >
            売却済も含む
          </button>
        )}
      </div>
      {tab === 0 && (
        <Directory
          memoryKey="positions"
          data={p.rows.filter((r) => includeClosed || r.h.qty > 0)}
          search={(r) => r.name + " " + r.industry}
          values={(r) => [
            r.name,
            r.industry,
            r.h.qty === 0 ? "売却済" : r.state,
            shares(r.x, r.h.qty),
            percent(r.x, r.h.qty),
            r.h.qty ? yen(r.x, r.h.cost / r.h.qty) : null,
            r.marketValue != null ? yen(r.x) : null,
            r.marketValue,
            r.unrealized,
            r.h.realized,
            r.h.income,
            equityRelationship(r.x, g.companies.length),
          ]}
          titles="投資先 業界 状態 株数 持株比率 取得単価(円/株) 株価(円/株) 時価(万円) 評価損益 実現損益 受取配当 関係"
          row={(r) => [
            choose(r.id),
            r.industry,
            r.h.qty === 0 ? "売却済" : r.state,
            shares(r.x, r.h.qty),
            fmt(percent(r.x, r.h.qty)) + "%",
            r.h.qty ? sharePrice(r.x, r.h.cost / r.h.qty) : "—",
            r.marketValue != null ? sharePrice(r.x) : "—",
            value(r.marketValue),
            value(r.unrealized),
            money(r.h.realized),
            money(r.h.income),
            equityRelationship(r.x, g.companies.length),
          ]}
        />
      )}
      {tab !== 0 && (
        <small className="capitalScreenerNote">
          取引可能な上場保有時価を100%とする比率。未上場・停止・売却済は除外。複合・不明は別分類。
        </small>
      )}
      {tab === 1 && (
        <Directory
          memoryKey="portfolioCompanyConcentration"
          data={p.concentration}
          search={(r) => r.name}
          titles="投資先 業界 時価(万円) 集中度(%)"
          values={(r) => [r.name, r.industry, r.marketValue, r.weight]}
          row={(r) => [
            choose(r.id),
            r.industry,
            value(r.marketValue),
            pct(r.weight),
          ]}
        />
      )}
      {tab === 2 && (
        <Directory
          memoryKey="portfolioSectorConcentration"
          data={p.sectors}
          search={(r) => r.industry}
          titles="業界 時価(万円) 集中度(%)"
          values={(r) => [r.industry, r.value, r.weight]}
          row={(r) => [r.industry, money(r.value), pct(r.weight)]}
        />
      )}
    </>
  );
}
