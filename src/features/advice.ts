import { shopUnits } from "../engine/retailDemand";
import {
  consumerMarketMetrics,
  marketStage,
} from "../engine/marketDiagnostics";
import { lines as portfolio, pack } from "../engine/portfolio";
import { isTrade, tradePoints } from "../engine/types";
import { awareness, fame } from "../engine/publicity";
import { launchCategory } from "../engine/launchPlanning";
import { byProduct } from "../engine/lifecycle";
import type { Game, Task } from "../engine/types";
import { cashPlan, playerBook } from "../engine/accounting";
import {
  applicantAssessment,
  employeeManagementObservation,
  observationLabel,
  recruiterAbility,
  viewerCompany,
} from "../engine/personnelKnowledge";
import type { Role } from "../engine/types";
import { facility, holdings, estimate, packageFor } from "../engine/facilities";
import { contractAdviceQuantity, offers } from "../engine/partners";
import {
  makeCost,
  sourcingCost,
  sourcingRecommendation,
} from "../engine/sourcing";
import { productionPlan, purchaseRoom } from "../engine/planning";
import { budgets, direction, forecast } from "../engine/design";
import {
  policies,
  productionTargets,
  campaignTerms,
} from "../engine/management";
import {
  automaticSize,
  facilityAllocation,
  requirement,
  keyFor,
} from "../engine/facilities";
import { roles, skill } from "../engine/catalog";
import type { briefing } from "./briefing";
export function expression(r: ReturnType<typeof briefing>[number]) {
  if (
    r.label === "倒産" ||
    r.article?.key.startsWith("failed:") ||
    r.article?.key.startsWith("loss:")
  )
    return "sad";
  if (r.mood === "happy")
    return /^(ipo|rank|sales):/.test(r.article?.key ?? "") ? "joy" : "happy";
  if (r.mood === "worried" || (r.mood === "serious" && !r.article))
    return "worried";
  return r.action && !r.article && r.label !== "週次業績"
    ? "suggest"
    : "normal";
}
// The first line is the decision; the rest is supporting information.
export const adviceText = (decision: string, ...reasons: string[]) =>
  [decision, ...reasons.filter(Boolean)].join("\n");
const fmt = (n: number) =>
  n.toLocaleString("ja-JP", { maximumFractionDigits: 1 });

function finances(g: Game, excludeUnit?: number) {
  const plan = cashPlan(g, excludeUnit);
  const reserve =
    (plan.wages + plan.maintenance + plan.interest) * policies.販路重視.reserve;
  const spare = Math.min(g.cash, plan.forecast - reserve);
  const profit = g.history.slice(-13).reduce((n, r) => n + r.net, 0);
  return { ...plan, reserve, spare, profit, tight: spare < 100 };
}
export function hiring(
  g: Game,
  pay: number,
  count: number,
  id?: number,
  job = 1,
  displayedMinimum?: number,
) {
  const f = finances(g),
    w = g.economy.wage;
  const candidate =
    id == null
      ? 0
      : (displayedMinimum ??
        g.people[id].salary +
          Number(g.economy.profiles[id].preference !== job));
  const base = Math.ceil(Math.max(g.industrial ? 5 : 1, w, candidate));
  const offer =
    id != null &&
    displayedMinimum == null &&
    f.spare >= (base + 1) * 10 &&
    base < 100
      ? base + 1
      : base;
  const openings = g.units.filter((u) => u.vacancy || !u.ids.length).length;
  const people = Math.min(
    Math.floor(f.spare / (10 * (id == null ? Math.max(pay, offer) : offer))),
    id == null ? Math.max(1, openings) : 1,
    100,
  );
  const level =
    id == null
      ? null
      : observationLabel(
          applicantAssessment(
            g,
            viewerCompany(g),
            id,
            job as Role,
            recruiterAbility(g, viewerCompany(g)),
          ),
        );
  const decision =
    people < 1 || offer > 100
      ? "採用は見送りましょう。"
      : `週給${offer}万円（年俸${offer * 52}万円）、${people}人を目安に採用しましょう。`;
  return adviceText(
    decision,
    (id == null
      ? ""
      : `${g.people[id].name}さんの${roles[job]}は${level == null ? "未評価" : level + "点（推定）"}です。`) +
      `基準年俸は${fmt(w * 52)}万円。入力条件は週給${fmt(pay)}万円×${count}人で週${fmt(pay * count)}万円の増額です。計画支出後の資金見通し${fmt(f.forecast)}万円。`,
    people < 1 || offer > 100
      ? "10週分の給与を確保できる条件を待ちましょう。"
      : `${id == null ? "相場と空き枠" : displayedMinimum != null ? "表示条件と相場" : "現年収・希望職種と相場"}から算出。増員分の給与10週分を確保しましょう。`,
  );
}
export function productTip(g: Game, id: number) {
  const p = g.items[id];
  if (!p) return "品目を選んでください。";
  const m =
    g.economy.markets[
      p.own ? g.items.findIndex((x) => !x.own && x.name === p.category) : id
    ];
  const market = m && !p.mat ? consumerMarketMetrics(m) : undefined;
  const decision = !m
    ? "市場の集計を待ちましょう。"
    : !market
      ? "市場参考単価と自社の受注・在庫を分けて確認しましょう。"
      : market.unavailable > 0 && !market.unsold
        ? "調達余力と販路を確認して増産を検討しましょう。"
        : "増産を急がず、競合との価格・品質、認知度・ブランドを比較しましょう。";
  return adviceText(
    decision,
    p.name +
      (p.own || p.mat
        ? "の在庫は" + (p.qty ?? 0) + "個。"
        : "の自社製品在庫は" +
          g.items
            .filter((x) => x.own && x.category === p.name)
            .reduce((n, x) => n + (x.qty ?? 0), 0) +
          "個、仕入完成品在庫は" +
          (p.qty ?? 0) +
          "個。"),
    m
      ? `前週の市場全体は需要${m.demand}個、供給${m.supply}個。参考単価${fmt(m.average)}万円。自社の受注量ではありません。`
      : "",
    market
      ? `${marketStage(market.supplyRatio)}の市場です。${market.unavailable ? `供給不足${market.unavailable}個。` : ""}${market.unsold && market.unavailable ? "品不足でも売れ残りがあります。" : ""}`
      : "",
  );
}
export function investmentTip(g: Game, key: string) {
  const a = holdings(g.book).get(key),
    s = packageFor(key);
  const need = requirement(g, key),
    f = finances(g);
  const idle =
    !need && !g.units.some((u) => keyFor(g, u.task ?? u.vacancy) === key);
  const missing = [...facilityAllocation(g).assigned].find(
    ([u, indices]) => !indices.length && keyFor(g, u.task ?? u.vacancy) === key,
  );
  if (missing) {
    const lot = packageFor(key, missing[0].facilityLine === "large");
    return adviceText(
      `設備${lot.capacity}pt/週を再割当、または${lot.cost}万円で購入しましょう。`,
      `${missing[0].name}の専用設備が不足しています。`,
    );
  }
  const action =
    a && idle
      ? "設備の縮小を推奨します。"
      : need > (a?.capacity ?? 0) &&
          f.spare >= s.cost &&
          (!a ||
            (a.used >= a.capacity * 0.75 &&
              a.capacity < 990 &&
              f.profit > 0 &&
              f.spare > 520))
        ? "小型設備1基の増設を検討しましょう。"
        : a
          ? "設備は現状維持を推奨します。"
          : "必要枠と購入余力が揃うまで取得は見送りましょう。";
  return adviceText(
    action,
    (idle && a
      ? "割当予定がなく維持費の削減余地があります。"
      : need > (a?.capacity ?? 0)
        ? "必要枠が保有枠を超えています。"
        : "") +
      key +
      "の" +
      (a?.capacity
        ? "直近稼働率は" + fmt((a.used / a.capacity) * 100) + "%。"
        : "保有はありません。") +
      "小型の取得費" +
      s.cost +
      "万円を52週で回収するなら、維持費込みで週" +
      fmt(s.cost / 52 + s.fee) +
      "万円の追加粗利が目安です。増設は枠不足・稼働率75%以上・黒字・資金余力が判断材料です。",
  );
}
type Draft = {
  line?: number;
  contractCount?: number;
  index: number;
  task: Extract<Task, { role: 0 | 1 | 2 | 6 }>;
  install?: "small" | "large" | "";
};

function preview(g: Game, draft: Draft) {
  const units = g.units.slice();
  const rows = portfolio(units[draft.index]?.task);
  const pos = draft.line ?? rows.findIndex((t) => t.item === draft.task.item);
  if (isTrade(draft.task)) rows.splice(pos < 0 ? 0 : pos, 1, draft.task);
  units[draft.index] = {
    ...units[draft.index],
    task: isTrade(draft.task) ? pack(rows) : draft.task,
  };
  const state = { ...g, units, book: g.book ?? playerBook(g) };
  if (draft.task.role === 1 && (draft.install || !g.units[draft.index].task))
    units[draft.index].facilityLine =
      draft.install || automaticSize(state, units[draft.index]);
  if (draft.task.role === 1 && draft.install) {
    const key = facility(g.items[draft.task.item]);
    const lot = packageFor(key, draft.install === "large");
    const owned = holdings(g.book).get(key)?.capacity ?? 0;
    if (lot.cost > g.cash || owned + lot.capacity > 999) return;
    state.book = {
      ...state.book,
      equipment: [...state.book.equipment, [lot.cost, lot.life, lot]],
    };
  }
  return state;
}

export function assignmentTip(
  g: Game,
  id: number,
  role: number,
  n: number,
  price: number,
  term: number,
  buy: boolean,
  budget: number,
  duration: number,
  mode: number,
  spec?: { q: number; fee: number; weeks: number },
  draft?: Draft,
  editingIndex?: number,
) {
  const p = g.items[id],
    base = p?.own
      ? g.items.findIndex((x) => x.name === p.category && !x.own)
      : id,
    m = g.economy.markets[base];

  const f = finances(
      g,
      role === 0 || role === 5 || role === 6
        ? (editingIndex ?? draft?.index)
        : undefined,
    ),
    cash = f.forecast;
  if (role === 3) {
    const x = g.items
      .filter((x) => !x.mat && x.qty && x.life?.salesEnd == null)
      .sort((a, b) => (b.weekly?.sold ?? 0) - (a.weekly?.sold ?? 0))[0];
    if (!x) return "販売できる在庫がないので品揃えの拡大は見送りましょう。";
    const sold = x.weekly?.sold ?? 0;
    const discount = f.tight || x.qty! > 2 * Math.max(1, sold);
    const rate = discount ? policies.価格競争.rate : policies.販路重視.rate;
    const price =
      x.life?.price ||
      Math.round((Math.max(x.price, x.cost ?? 0) * rate) / 100);
    return adviceText(
      `${x.name}を主力に、倍率${rate}%（約${fmt(price)}万円/個）を推奨します。`,
      `直近販売${sold}個、在庫${x.qty}個。${discount ? "換金を優先します。" : "販売枠を分散させない標準案です。"}直販価格が優先されます。`,
    );
  }
  if (role === 5) {
    if (mode === 2)
      return !g.economy.listed || f.spare < 5
        ? "上場と資金余力を確認するまでIRは見送りましょう。"
        : "IRは今回限り5万円を推奨します。増額しても効果は増えません。";
    const current = `入力予算は合計${fmt(budget * duration)}万円。`;
    const growth = f.profit > 0 && m?.demand > m?.supply;
    const ad = campaignTerms(growth ? "成長投資" : "堅実経営");
    const brand = mode === 1;
    const score = brand ? Math.round(fame(g)) : p ? awareness(p) : 0;
    if (!brand && (!p?.qty || !m?.demand || p.life?.salesEnd != null))
      return adviceText(
        "製品広告は見送りましょう。",
        "在庫と市場需要の確認が必要です。" + current,
      );
    if (score >= (brand ? 60 : 70))
      return adviceText(
        "広告は見送りましょう。",
        `認知度が${score}点と高く、上積みが小さいです。` + current,
      );
    if (f.spare < (ad.budget + g.economy.wage) * ad.duration * 2)
      return adviceText(
        "広告は見送りましょう。",
        "人件費を含む資金余力が乏しいです。" + current,
      );
    return adviceText(
      `週${ad.budget}万円で${ad.duration}週の広告を推奨します。`,
      `${brand ? "企業全体" : p.name}は認知度${score}点。${growth ? "供給不足かつ黒字の成長案です。" : "資金を守る慎重案です。"}` +
        current +
        "実施後に売上を比較しましょう。",
    );
  }
  if (!p) return "品目を選ぶと市場の状況を確認できます。";
  if (role === 0 && spec) {
    const player = g.controlledId ?? g.companies.length;
    // Use public, actually offered products, not unpublished designs or unfilled listings.
    const listed = (m?.products ?? []).filter(
      (x) => x.supply > 0 && Number.isFinite(x.performance),
    );
    const highest = listed.reduce<(typeof listed)[number] | undefined>(
      (best, x) => (!best || x.performance > best.performance ? x : best),
      undefined,
    );
    // A product sold by multiple shops must not distort the competitive median.
    const rivals = byProduct(listed.filter((x) => x.ref?.company !== player));
    const q = rivals.map((x) => x.performance).sort((a, b) => a - b);
    const mid = Math.floor(q.length / 2);
    const median = q.length
      ? (q[mid] + q[Math.floor((q.length - 1) / 2)]) / 2
      : undefined;
    const gap = (value: number, benchmark: number) => {
      const diff = value - benchmark;
      return diff === 0
        ? "同水準"
        : diff > 0
          ? `${fmt(diff)}点上`
          : `${fmt(-diff)}点下`;
    };
    const marketPosition = (value: number) =>
      highest
        ? `市場最高比${gap(value, highest.performance)}${median == null ? "" : `・競合中央値比${gap(value, median)}`}`
        : "比較できる掲載製品なし";
    const low =
      f.tight || spec.weeks * spec.fee > f.spare || m?.average < p.price;
    const rule = low
      ? policies.価格競争
      : median != null && spec.q < median
        ? policies.技術重視
        : policies.成長投資;
    const d = budgets[rule.effort];
    let decision =
      spec.weeks * spec.fee > f.spare
        ? "現案は見送りましょう。"
        : "担当ユニットの条件を確認してから方針を比較しましょう。";
    let detail =
      spec.weeks * spec.fee > f.spare ? "現案は資金余力を超えています。" : "";
    if (draft?.task.role === 0) {
      const project = {
        ...draft.task,
        focus: rule.focus,
        effort: rule.effort,
        investment: d.fee,
      };
      const unit = g.units[draft.index];
      const next = forecast(
        g,
        project,
        skill(g, unit, project.item),
        unit.ids.length,
      );
      const total = next.weeks * next.fee;
      const remaining = f.spare - total;
      const result = `${direction(rule.focus)}（配分${rule.focus}）、${d.name}・週${next.fee}万円なら約${next.weeks}週、性能${next.q}点、直接費${fmt(total)}万円、投資後の余力${fmt(remaining)}万円。`;
      const rejection =
        remaining < 0
          ? "余力を超えるのでこの変更は見送りましょう。"
          : project.goal != null && next.q < project.goal
            ? "目標性能を下回るのでこの変更は見送りましょう。"
            : rule.focus > 0 && next.q <= spec.q
              ? "性能が上がらないため変更は見送りましょう。"
              : "";
      decision = rejection
        ? "開発方針の変更は見送りましょう。"
        : `${direction(rule.focus)}（配分${rule.focus}）、${d.name}・週${next.fee}万円を推奨します。完成予測${next.q}点。`;
      detail =
        result +
        (rejection ||
          (low
            ? "価格を抑えやすい生産効率重視です。"
            : rule.focus
              ? "競合性能に近づく重点投資です。"
              : "性能と価格の両立を狙う標準案です。")) +
        ` 試算後の性能は${marketPosition(next.q)}です。`;
    }
    return adviceText(
      decision,
      highest
        ? `前週の店頭最高性能：${fmt(highest.performance)}点（${highest.name}、${fmt(highest.price)}万円/個）。${median == null ? "競合の比較材料はまだありません。" : `自社と確認できる製品を除いた掲載製品${rivals.length}種の中央値：${fmt(median)}点。`}`
        : "前週の店頭掲載実績がなく、性能の比較材料はまだありません。",
      m && !p.mat
        ? `市場：需要${fmt(m.demand)}個/週、供給${fmt(m.supply)}個/週、参考単価${fmt(m.average)}万円/個。売れ残り${fmt(consumerMarketMetrics(m).unsold)}個。`
        : "",
      `入力案：完成予測${spec.q}点（${marketPosition(spec.q)}）、約${spec.weeks}週、残りの直接費${fmt(spec.weeks * spec.fee)}万円。週末予測は開発費を引く前で${fmt(cash)}万円。`,
      detail,
      median == null
        ? ""
        : spec.q < median
          ? "性能で競うなら、まず中央値以上を狙えるか検討しましょう。"
          : highest && spec.q < highest.performance
            ? "中央値以上です。最高性能を狙うか、価格・生産効率で差別化するか比較しましょう。"
            : "性能は現在の掲載上位水準です。価格・生産効率も確認しましょう。",
    );
  }

  if (role === 0) return "開発の予測が出てから配分を比較しましょう。";
  const state = draft ? preview(g, draft) : g;
  if (!state)
    return "資金または保有上限を超える設備投資です。取得条件を見直しましょう。";
  const unit = draft ? state.units[draft.index] : undefined;
  const plan = productionPlan(state),
    stock = p.qty ?? 0,
    sold = p.weekly?.sold ?? 0;
  const committed = plan.sales.get(id) ?? 0;
  const need = plan.needs.get(id) ?? 0;
  const qty = Math.max(1, Math.floor(n || 1));
  const cost = estimate(g, id, qty).total;
  if (role === 2 || role === 6) {
    if (!price || !n)
      return "見積もりと希望数量を確認するまで契約は見送りましょう。";
    const agreed = term ? (draft?.contractCount ?? qty) : 0;
    const quoted = term ? agreed : qty;
    let current = `提示${price}万円×週${quoted}個×${term || 1}週で${fmt(price * quoted * (term || 1))}万円。`;
    if (term)
      current += `総目標${qty}個のうち契約${agreed}個、スポット${Math.max(0, qty - agreed)}個/週。未履行分も補完対象です。スポットの収支は未確定です。`;
    const ability = unit ? skill(state, unit) : 60;
    const allowance = unit && !unit.ids.length ? 0 : qty;
    const points = tradePoints(ability);
    const shared = portfolio(unit?.task)
      .filter((t) => t.item !== id)
      .reduce((sum, t) => sum + (t.contractId ? 1 : 2), 0);
    const load =
      shared +
      (term ? 1 + Number(agreed < qty) * 2 : 2) +
      2 *
        (draft && isTrade(draft.task) ? (draft.task.backups?.length ?? 0) : 0);
    current += `前週使用${unit?.managed ?? 0}pt、管理枠は週${points}pt、全候補利用時${load}pt（商談時3pt）。${load > points ? "補完先の優先順を確認しましょう。" : ""}`;
    if (shared) current += "他品目の基本負荷は週" + shared + "ptです。";
    if (load > points)
      current += "不足が続く場合は担当品目を分けるか増員を検討しましょう。";
    const safetyStock = Math.ceil((plan.consumption.get(id) ?? qty) / 2);
    if (buy) {
      const level = safetyStock;
      current +=
        "予定消費・販売の半週分なら安全在庫" +
        level +
        "個（約" +
        level * price +
        "万円）。" +
        (f.tight
          ? "資金を優先するなら在庫目標を抑えましょう。"
          : "納入が不安定な場合の欠品に備えられます。");
    }
    const trade = draft && isTrade(draft.task) ? draft.task : undefined;
    const room = buy
      ? Math.min(
          Math.floor(f.spare / price),
          allowance,
          state.book
            ? purchaseRoom(state, plan, id, price, trade?.selection)
            : Math.floor(state.cash / price),
        )
      : Math.min(allowance, stock + (plan.planned.get(id) ?? 0) - committed);
    const volume = Math.min(qty, room);
    const comparison = buy
      ? `同量の内製総コストは約${fmt(makeCost(g, id, qty).total)}万円/個。`
      : "";
    if (volume < 1)
      return adviceText(
        buy ? "追加仕入れは見送りましょう。" : "新規販売は見送りましょう。",
        buy
          ? "追加需要と資金余力の確認が必要です。"
          : "既存契約後の在庫に余裕がありません。",
        current + comparison,
      );
    const bound = trade?.priceLimit;
    const matching = offers(
      g,
      id,
      buy,
      ability,
      volume,
      trade?.margin,
      trade?.selection,
    ).filter(
      (o) =>
        o.accepted &&
        (bound == null || (buy ? o.price <= bound : o.price >= bound)) &&
        (!buy || o.price * volume <= f.spare),
    );
    const options = matching.filter((o) => o.staffing.candidates > 0);
    options.sort(
      (a, b) =>
        Math.min(volume, b.capacity) - Math.min(volume, a.capacity) ||
        b.frequency - a.frequency ||
        (b.stability ?? 0) - (a.stability ?? 0),
    );
    const partner =
      options.find((o) => o.capacity >= volume) ??
      options.find((o) => o.capacity > 0);
    if (!partner)
      return adviceText(
        matching.some((o) => o.capacity > 0)
          ? "別の取引候補を探すか、先方の増員・再配置を待ちましょう。"
          : `週${volume}個を上限に、スポットで様子を見ましょう。`,
        matching.some((o) => o.capacity > 0)
          ? "数量の見込みはありますが、先方に新規取引を担当できるユニットがありません。"
          : "条件に合う取引余力は未確認です。",
        current + comparison,
      );
    const count = Math.min(volume, partner.capacity);
    if (partner.frequency >= 3)
      current +=
        partner.name +
        "とは直近13週のうち" +
        partner.frequency +
        "週でスポット実績があります。";
    if (!buy && partner.capacity >= qty)
      current +=
        "推計購入余力は週" +
        partner.capacity +
        "個ですが、担当目標とは別の推計です。";
    const backup = options.find(
      (o) => o.company !== partner.company && o.capacity > 0,
    );
    const comparisonCost = buy
      ? sourcingCost(g, id, count, unit, { ...partner, capacity: count })
      : undefined;
    const contractCount = contractAdviceQuantity(
      partner.staffing,
      Math.max(1, Math.floor(count * 0.6)),
    );
    const stable =
      contractCount > 0 &&
      !f.tight &&
      (partner.stability ?? 0) >= 70 &&
      (partner.fulfillment ?? 100) >= 85 &&
      (buy
        ? comparisonCost?.buy?.total != null &&
          comparisonCost.buy.total < comparisonCost.make.total &&
          comparisonCost.buy.additional != null &&
          comparisonCost.buy.additional < comparisonCost.make.additional
        : (p.weekly?.made ?? 0) >= committed + count);

    const sourcing =
      comparisonCost?.buy?.total != null
        ? `週${count}個の総コストは内製${fmt(comparisonCost.make.total)}、外部調達${fmt(comparisonCost.buy.total)}万円/個（調達人件費込み）。${sourcingRecommendation(comparisonCost, g.cash)}`
        : "";
    if (!buy && partner.price <= (p.cost ?? cost))
      return adviceText(
        "契約は見送りましょう。",
        "参考単価が原価以下です。" + current,
      );
    const diversify = backup
      ? `不足時は${backup.name}を補完先に（推計週${backup.capacity}個）。`
      : "補完先は未確認です。";
    return adviceText(
      (stable
        ? `${partner.name}と週${contractCount}個・13週の契約を推奨します。`
        : `${partner.name}と単価${partner.price}万円で週${count}個のスポットを推奨します。`) +
        (buy && !f.tight ? `安全在庫${safetyStock}個が目安です。` : ""),
      `能力${ability}の参考候補は${partner.name}、単価${partner.price}万円で週${count}個。先方の新規取引候補は${partner.staffing.candidates}組（確約なし）。新規契約は${partner.staffing.contractCandidates ? (partner.staffing.maxContractTarget ? `既契約を引いた単独担当の余力が最大週${partner.staffing.maxContractTarget}個${partner.staffing.contractUnset ? "、数量未設定の担当もあり" : ""}` : "数量未設定の担当のみ") : "担当候補なし"}。`,
      stable
        ? "安定性が高く、残りはスポットを検討できます。需要減でも約定分は受け渡すので資金・在庫に余裕を残しましょう。"
        : "履行と採算を確かめてから継続契約を検討しましょう。",
      sourcing,
      diversify,
      current,
    );
  }
  const installed = holdings(state.book).get(facility(p))?.capacity ?? 0;
  const cap = unit
    ? (plan.limits.get(unit) ?? 0)
    : (plan.capacity.get(id) ?? 0);
  const lines = Math.max(
    1,
    state.units.filter(
      (u) => u.task?.role === 1 && u.task.item === id && u.ids.length,
    ).length,
  );
  const shortage = m?.demand > m?.supply;
  const target = productionTargets(
    shortage && f.profit > 0 ? "成長投資" : "堅実経営",
    f.tight,
    Math.max(sold, committed),
    stock,
    lines,
    Math.max(0, need - committed),
    shortage,
  );
  const limit = stock >= target.goalStock ? 0 : Math.min(cap, target.target);
  // Include the proposed assignment but not a hypothetical equipment purchase:
  // the comparison explicitly includes its acquisition cost.
  const costState = draft ? { ...g, units: state.units } : g;
  const compare = sourcingCost(costState, id, qty);
  const sourcing =
    compare.buy?.total != null
      ? `外部調達は人件費込み${fmt(compare.buy.total)}万円/個。${sourcingRecommendation(compare, g.cash)}`
      : "全量の外部見積は未確認です。";
  const decision = !installed
    ? "設備がなく内製は見送りましょう。"
    : !cap
      ? "今週は生産休止を推奨します。"
      : !limit
        ? "在庫が足りているので今週は生産休止を推奨します。"
        : `目標在庫${target.goalStock}個、週産上限${limit}個を推奨します。`;
  return adviceText(
    decision,
    (n === 0 ? "入力は計画休止です。" : "") +
      `直近販売${sold}個、卸契約は週${committed}個。目標在庫${target.goalStock}個、週産上限${limit}個が目安です。` +
      (!cap ? "人員・設備配分・入力上限・在庫目標から制限されています。" : ""),
    `週${qty}個なら内製総コストは約${fmt(compare.make.total)}万円/個、追加設備取得${fmt(compare.make.investment)}万円。` +
      sourcing,
    productTip(g, id).split("\n").slice(1).join("\n"),
  );
}
import { limit } from "../engine/economy";
import { orgForecast, orgUnits } from "../engine/orgManagement";
import { policyOf } from "../engine/delegation";
export function organizationTip(g: Game) {
  const groups = g.economy.groups;
  for (const [i, a] of groups.entries()) {
    const prefix = a.name + "は";
    if (a.proposal)
      return adviceText(
        "今週中に「委任・提案」で費用と効果を確認しましょう。",
        a.name + "から提案があります。",
      );
    if (a.manager == null && a.children.length)
      return adviceText(
        "管理職を任命してから委任しましょう。",
        prefix + "管理職が不在です。",
      );
    if (
      a.manager != null &&
      employeeManagementObservation(g, viewerCompany(g), a.manager).kind ===
        "observed" &&
      a.children.length > limit(g.economy.profiles[a.manager])
    )
      return adviceText(
        "配下を分けて責任者を増やしましょう。",
        prefix + "管理範囲を超えています。",
      );
    const f = orgForecast(g, i);
    if (f.activity + f.wages > (a.plan?.budget ?? Infinity))
      return adviceText(
        "活動費と追加支出の権限を見直しましょう。",
        prefix + "運営予算を超えます。",
      );
    if (
      orgUnits(g, i).some(
        (j) => g.units[j].vacancy || g.units[j].status === "人員不足",
      )
    )
      return adviceText(
        "同職種の配置余力と異動権限を確認しましょう。",
        prefix + "欠員があります。",
      );
    if (
      a.actual &&
      (a.actual.sales < (a.plan?.revenue ?? 0) ||
        a.plan?.production?.some(
          (r) => (a.actual!.production[r.item] ?? 0) < r.quantity,
        ))
    )
      return adviceText(
        policyOf(g, i).mode === "manual"
          ? "提案モードで部署長の改善案を確認しましょう。"
          : "人員・材料の不足と委任上限を確認しましょう。",
        prefix + "目標未達です。",
      );
  }
  const assigned = new Set(
    groups.filter((a) => !a.division).flatMap((a) => a.children),
  );
  if (g.units.length - assigned.size >= 5)
    return adviceText(
      "同じ職種を部署にまとめ、調整を提案モードで任せてみましょう。",
      "本社直轄のユニットが増えています。",
    );
}
export function screenTip(g: Game, page: number) {
  if (page === 2) {
    const tip = organizationTip(g);
    if (tip) return tip;
  }
  const available = cashPlan(g).forecast;
  const plant = holdings(g.book).keys().next().value;
  return [
    "今週の経営判断を一緒に確認しましょう。",
    hiring(g, g.economy.wage, 1),
    adviceText(
      "増員前に実効能力と管理範囲を比較しましょう。",
      "仕事を待つユニットは" +
        g.units.filter((u) => !u.task).length +
        "組です。",
    ),
    adviceText(
      "販売可能な製品を店舗や卸売に割り当てましょう。",
      "在庫原価と店頭価格の差が粗利の目安です。",
    ),
    "取引量を増やす前に、需要と供給の差、相手の履行実績を確認しましょう。",
    adviceText(
      plant
        ? investmentTip(g, plant)
        : "借入時は毎週の利息も見込んでください。",
      "週末予測は" +
        fmt(available) +
        "万円。活動費、契約の即時決済、計画操業費とスポット即時仕入を含み、スポット販売・店頭売上・税金等は含みません。",
    ),
    "前週の利益と手元資金を分けて確認しましょう。\n売掛・買掛の決済時期で差が生じます。",
    "",
    "株価と直近の公表利益を比べましょう。増資では調達額と創業者の持株比率が変わります。",
    "記事の発生日と公表日を確認しましょう。関連する企業や人物から経緯を追えます。",
  ][page];
}

export function bankTip(g: Game, change: number) {
  const plan = finances(g);
  const rate = (g.economy.rate - 3 * g.economy.bank) / 10000;
  const gap = plan.reserve - plan.forecast;
  const loan = Math.min(
    5000 - g.debt,
    Math.max(0, Math.ceil((gap + g.debt * rate - plan.interest) / (1 - rate))),
  );
  const advice =
    gap > 0
      ? `固定費10週分の確保には追加借入${loan}万円が目安です。${loan + g.debt >= 5000 ? "融資枠いっぱいなので投資は見送りましょう。" : ""}`
      : `追加借入は見送り、固定費10週分を残した投資余力は最大${fmt(Math.max(0, plan.spare))}万円です。`;
  const interest = Math.ceil(
    ((g.debt + change) * (g.economy.rate - 3 * g.economy.bank)) / 10000,
  );
  const remaining = plan.forecast + change + plan.interest - interest;
  return adviceText(
    advice,
    "この条件で週の利息は" +
      fmt(interest) +
      "万円。計画支出後の資金見通しは" +
      fmt(remaining) +
      "万円です。" +
      (remaining < 0
        ? "支払いに不足します。借入額と予定支出を見直しましょう。"
        : "未見積の取引や税金等は別途確保しましょう。計画支出は反映済みです。"),
  );
}

// A launch checklist uses the player's configured distribution, not the entire market
// as if it were assured orders. The target is advisory; no cash or stock is reserved.
export function launchAdvice(g: Game, sku: number) {
  const p = g.items[sku],
    plan = productionPlan(g);
  const category = g.items.findIndex((x) => !x.own && x.name === p.category);
  const demand = g.economy.markets[category]?.demand ?? 0;
  const retail = [...plan.shops].reduce((n, [u, slots]) => {
    const t = u.task;
    return (
      n +
      (t?.role === 3 && t.list.includes(sku)
        ? (shopUnits(g.items, t.list, slots).get(sku) ?? 0)
        : 0)
    );
  }, 0);
  const wholesale = g.units.reduce(
    (n, u) =>
      n +
      (u.ids.length
        ? portfolio(u.task).reduce(
            (sum, t) =>
              sum + (t.role === 2 && !t.buy && t.item === sku ? t.count : 0),
            0,
          )
        : 0),
    0,
  );
  const weekly = Math.min(retail, demand) + wholesale;
  const desired = Math.ceil(
    weekly * (launchCategory(p).sensitivity >= 0.55 ? 2 : 1),
  );
  const financesPlan = finances(g);
  const direct = Math.max(1, makeCost(g, sku, Math.max(1, weekly)).direct);
  const affordable = Math.floor(Math.max(0, financesPlan.spare) / direct);
  const target = Math.min(desired, (p.qty ?? 0) + affordable);
  const capacity = plan.capacity.get(sku) ?? 0;
  const message = !weekly
    ? "先に営業または店舗に製品を割り当てましょう。販売先なしでは初期在庫の積み増しは不要です。"
    : target < desired
      ? "手元資金と固定費の余裕を優先し、初期在庫は少なめに。"
      : capacity < weekly
        ? "販売設定に対して週産能力が不足しています。初期在庫を確保するか販売枠を見直してください。"
        : (p.qty ?? 0) < target
          ? "目安まで初期在庫を確保してから発売すると欠品リスクを抑えられます。"
          : "初期在庫は目安を満たしています。発売日と価格を確認しましょう。";
  return {
    weekly,
    target,
    message: adviceText(
      !weekly
        ? "先に営業または店舗に製品を割り当てましょう。"
        : `初期在庫${target}個を目安にしましょう。`,
      message,
      `販売枠は週${weekly}個の推計で、受注・売上の確約ではありません。`,
    ),
  };
}
