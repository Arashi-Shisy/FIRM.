import { contributionProfit, grossProfit } from "../engine/productProfit";
import { preparing } from "../engine/lifecycle";
import type { Game } from "../engine/types";
import type {
  ProductBrief,
  estimateProductBrief,
} from "../engine/productBrief";
import { adviceText } from "./advice";
import {
  profitRows,
  profitBookFor,
  selectedProfitPeriod,
  type ProfitViewRow,
} from "./productProfitView";

const money = (n: number) => Math.round(n).toLocaleString("ja-JP") + "万円";
const qty = (n: number) => Math.ceil(n).toLocaleString("ja-JP") + "個/週";

/** Decisions use the most recent actually observed 13 weeks, not the selected display period. */
export function profitAdvice(g: Game, key?: ProfitViewRow["key"]) {
  const p = selectedProfitPeriod(g, 13);
  if (!p || p.coveredWeeks < 8)
    return adviceText(
      "実測が8週以上揃うまで採算判断を保留しましょう。",
      `直近13週の観測は${p?.coveredWeeks ?? 0}週。未観測は赤字・黒字どちらとも判断しません。`,
    );
  const rows = profitRows(g, p);
  const observed = (r: ProfitViewRow) =>
    profitBookFor(g)?.history.weeks.filter(
      (w) =>
        w.week >= g.week - 13 &&
        w.week < g.week &&
        (w.entries[r.key as keyof typeof w.entries] ||
          w.flows?.[r.key as keyof typeof w.flows]),
    ).length ?? 0;
  const row = key
    ? rows.find((r) => r.key === key)
    : rows
        .filter(
          (r) =>
            r.item != null &&
            r.amounts &&
            observed(r) >= 8 &&
            g.items[r.item].life?.salesEnd == null &&
            !preparing(g.items[r.item]) &&
            (g.items[r.item].launched == null ||
              g.week - g.items[r.item].launched! >= 13),
        )
        .sort(
          (a, b) =>
            contributionProfit(a.amounts!) - contributionProfit(b.amounts!),
        )[0];
  if (!row?.amounts)
    return adviceText(
      "まず実績が記録されている品目を確認しましょう。",
      "未観測品目は比較対象外です。開発と共通費は個別に確認してください。",
    );
  const a = row.amounts,
    product = row.item == null ? undefined : g.items[row.item];
  const contribution = contributionProfit(a),
    gross = grossProfit(a);
  const basis = `直近13週中、会社観測${p.coveredWeeks}週の集計：${row.name}の貢献利益${money(contribution)}、粗利${money(gross)}。`;
  if (
    row.kind === "開発中案件" ||
    preparing(product) ||
    (product?.launched != null && g.week - product.launched < 13)
  )
    return adviceText(
      `${row.name}は先行投資として管理し、発売後13週で採算を再確認しましょう。`,
      basis,
      "資金計画は別途確認してください。",
    );
  if (row.item == null || product?.life?.salesEnd != null)
    return adviceText(
      `${row.name}は過去実績・共通費として確認しましょう。`,
      basis,
      "新規生産・販売の判断には使いません。",
    );
  const observedWeeks = observed(row);
  if (observedWeeks < 8)
    return adviceText(
      `${row.name}は品目の実測が8週以上揃うまで採算判断を保留しましょう。`,
      `直近13週の品目記録${observedWeeks}週。`,
      basis,
    );
  const f = row.flow;
  if ((f?.internalUsedQty ?? 0) > 0 && (a.sales === 0 || contribution < 0))
    return adviceText(
      `${row.name}は社内の必要量を基準にしましょう。`,
      basis,
      "内部投入は外部売上ではありません。外販だけの赤字を理由に停止せず、内製と外製の原価を比較してください。",
    );
  const sold =
    (f?.wholesaleQty ?? 0) + (f?.retailQty ?? 0) + (f?.otherSoldQty ?? 0);
  const capturedSales =
    (f?.wholesaleSales ?? 0) + (f?.retailSales ?? 0) + (f?.otherSales ?? 0);
  const knownQuantity =
    !!sold &&
    observedWeeks === p.coveredWeeks &&
    p.flowWeeks === p.coveredWeeks &&
    capturedSales === a.sales;
  if (contribution >= 0)
    return adviceText(
      `${row.name}の現行採算を維持しましょう。増産は需要・販路と資金の余力を確認してから。`,
      basis,
      "実測の黒字は将来の販売を保証しません。共通費は全社の採算で確認します。",
    );
  if (gross <= 0 && a.sales > 0)
    return adviceText(
      `${row.name}の価格・原価を見直し、まず粗利を黒字化しましょう。`,
      basis,
      "販売数量を増やすだけでは改善しない可能性があります。",
    );
  if (knownQuantity && gross > 0) {
    const breakEven = (gross - contribution) / (gross / sold) / p.coveredWeeks;
    return adviceText(
      `${row.name}は現状の単価・原価なら${qty(breakEven)}の販売を目安に、販路・固定費を見直しましょう。`,
      basis,
      `実測販売は${qty(sold / p.coveredWeeks)}。販売構成・帰属費用を一定とする参考値で、追加設備や資金回収は含みません。`,
    );
  }
  return adviceText(
    `${row.name}は販路・固定費を見直し、改善しない場合は縮小候補としましょう。`,
    basis,
    "金額と数量の観測範囲が一致しないため、損益分岐数量は推定しません。",
  );
}

export function briefAdvice(
  g: Game,
  p: ProductBrief,
  r?: ReturnType<typeof estimateProductBrief>,
) {
  if (!r) return adviceText("品目・入力値を確認して試算を完成させましょう。");
  const standard = r.scenarios[1];
  if (r.initial > g.cash)
    return adviceText(
      `初期資金を${money(r.initial - g.cash)}追加確保するか、設備等の初期計画を縮小しましょう。`,
      `初期費用の仮定${money(r.initial)}、現在資金${money(g.cash)}。既存事業の必要資金は別です。`,
    );
  if (r.spec.q < p.performance)
    return adviceText(
      `開発人員・期間・目標性能を見直しましょう。`,
      `目標${p.performance}点に対し、現条件の見込み${r.spec.q}点。`,
    );
  if (r.breakEven == null || (r.unitMargin ?? 0) <= 0)
    return adviceText(
      "価格・変動原価・販路を先に見直しましょう。",
      "現在の仮定では損益分岐数量を算出できません。",
    );
  const basis = `標準（成約率80%の仮定）販売${qty(standard.sold)}、損益分岐${qty(r.breakEven)}、貢献利益${money(standard.contribution)}／週。`;
  if (standard.contribution < 0)
    return adviceText(
      `販売目標を${qty(r.breakEven)}以上にするか、設備・人件費・価格を再検討しましょう。`,
      basis,
      "販路・設備上限に達している場合は固定費削減を優先。試算は実行されません。",
    );
  if (standard.unsold > 0 && standard.cash < 0)
    return adviceText(
      `生産計画を販売目安${qty(standard.sold)}に近づけましょう。`,
      basis,
      `標準仮定では未販売${standard.unsold}個が資金${money(standard.inventoryTieUp)}を拘束します。`,
    );
  return adviceText(
    `標準仮定の販売${qty(standard.sold)}を目安に、悲観ケースも確認しましょう。`,
    basis,
    "成約率60/80/100%は予測ではなく仮定。資金回収額・実績と混同しないでください。",
  );
}
