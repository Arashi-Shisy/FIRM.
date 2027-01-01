import {
  consumerMarketMetrics,
  marketStage,
} from "../engine/marketDiagnostics";
import { lines as portfolio, pack } from "../engine/portfolio";
import { isTrade, tradePoints } from "../engine/types";
import { awareness, fame } from "../engine/publicity";
import { launchCategory } from "../engine/launchPlanning";
import type { Game, Task } from "../engine/types";
import { cashPlan, playerBook } from "../engine/accounting";
import { visible } from "../engine/economy";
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
import { roles, skill, inputQty } from "../engine/catalog";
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
  const level = id == null ? null : visible(g, id, job);
  return (
    (id == null
      ? ""
      : g.people[id].name +
        "さんの" +
        roles[job] +
        "は" +
        (level == null ? "未評価" : level + "点") +
        "です。") +
    "基準年俸は" +
    fmt(w * 52) +
    "万円。週給" +
    fmt(pay) +
    "万円で" +
    count +
    "人なら週" +
    fmt(pay * count) +
    "万円の増額です。計画支出後の資金見通し" +
    fmt(f.forecast) +
    "万円。" +
    (people < 1 || offer > 100
      ? "10週分の給与を確保できる条件まで採用は見送りましょう。"
      : `${id == null ? "相場と空き枠" : displayedMinimum != null ? "表示条件と相場" : "現年収・希望職種と相場"}から週給${offer}万円（年俸${offer * 52}万円）、${people}人を目安に、増員分も10週分確保しましょう。`)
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
  return (
    p.name +
    (p.own || p.mat
      ? "の在庫は" + (p.qty ?? 0) + "個。"
      : "の自社製品在庫は" +
        g.items
          .filter((x) => x.own && x.category === p.name)
          .reduce((n, x) => n + (x.qty ?? 0), 0) +
        "個、仕入完成品在庫は" +
        (p.qty ?? 0) +
        "個。") +
    (!m
      ? "市場はまだ未集計です。"
      : "前週の市場全体は需要" +
        m.demand +
        "個、供給" +
        m.supply +
        "個。参考単価は" +
        fmt(m.average) +
        "万円です。自社の受注量とは分けて考えましょう。") +
    (!market
      ? ""
      : marketStage(market.supplyRatio) +
        "の市場です。" +
        (market.unavailable > 0 && !market.unsold
          ? "供給不足は" +
            market.unavailable +
            "個です。調達余力と販路を確かめ、増産を検討しましょう。"
          : (market.unavailable
              ? "品不足でも売れ残りがあります。増産前に"
              : "") +
            "競合との価格・品質の差を比べ、認知度とブランドを確認しましょう。"))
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
    return (
      missing[0].name +
      "は専用設備が不足しています。" +
      lot.capacity +
      "pt/週の設備を再割当するか、" +
      lot.cost +
      "万円で購入できます。"
    );
  }
  const action =
    a && idle
      ? "割当予定がないため維持費を減らす縮小案を推奨します。"
      : need > (a?.capacity ?? 0) &&
          f.spare >= s.cost &&
          (!a ||
            (a.used >= a.capacity * 0.75 &&
              a.capacity < 990 &&
              f.profit > 0 &&
              f.spare > 520))
        ? "必要枠が保有枠を超えています。小型1基の増設を検討しましょう。"
        : a
          ? "現状維持を推奨します。増設は枠不足・稼働率75%以上・黒字・資金余力が揃ってからです。"
          : "必要枠と購入余力が揃うまで取得は見送りましょう。";
  return (
    action +
    key +
    "の" +
    (a?.capacity
      ? "直近稼働率は" + fmt((a.used / a.capacity) * 100) + "%。"
      : "保有はありません。") +
    "小型の取得費" +
    s.cost +
    "万円を52週で回収するなら、維持費込みで週" +
    fmt(s.cost / 52 + s.fee) +
    "万円の追加粗利が目安です。"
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
    return `販売枠を分散させず、まず${x.name}を主力に。直近販売${sold}個、在庫${x.qty}個なので${discount ? "換金を優先し" : "標準案は"}倍率${rate}%、約${fmt(price)}万円/個が目安です。直販価格が優先されます。`;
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
      return (
        current + "在庫と市場需要が確認できるまで製品広告は見送りましょう。"
      );
    if (score >= (brand ? 60 : 70))
      return (
        current + `認知度が${score}点と高く、上積みが小さいので見送りましょう。`
      );
    if (f.spare < (ad.budget + g.economy.wage) * ad.duration * 2)
      return current + "人件費を含む資金余力が乏しく、広告は見送りましょう。";
    return (
      current +
      `${brand ? "企業全体" : p.name}は認知度${score}点で伸びしろがあります。${growth ? "供給不足で黒字のため成長案は" : "慎重案は"}週${ad.budget}万円で${ad.duration}週。実施後に売上を比べましょう。`
    );
  }
  if (!p) return "品目を選ぶと市場の状況を確認できます。";
  if (role === 0 && spec) {
    const q = (m?.products ?? [])
      .filter((x) => x.ref?.company !== (g.controlledId ?? g.companies.length))
      .map((x) => x.performance)
      .sort((a, b) => a - b);
    const mid = Math.floor(q.length / 2);
    const median = (q[mid] + q[Math.floor((q.length - 1) / 2)]) / 2;
    const low =
      f.tight || spec.weeks * spec.fee > f.spare || m?.average < p.price;
    const rule = low
      ? policies.価格競争
      : q.length && spec.q < median
        ? policies.技術重視
        : policies.成長投資;
    const d = budgets[rule.effort];
    let advice =
      spec.weeks * spec.fee > f.spare
        ? "現案は資金余力を超えるので見送りましょう。"
        : "担当ユニットの条件を確認してから方針を比較しましょう。";
    if (draft?.task.role === 0) {
      const project = {
        ...draft.task,
        focus: rule.focus,
        effort: rule.effort,
        investment: d.fee,
      };
      const unit = g.units[draft.index];
      const next = forecast(g, project, skill(g, unit), unit.ids.length);
      const total = next.weeks * next.fee;
      const remaining = f.spare - total;
      const result = `${direction(rule.focus)}（配分${rule.focus}）、${d.name}・週${next.fee}万円なら約${next.weeks}週、性能${next.q}点、直接費${fmt(total)}万円、投資後の余力${fmt(remaining)}万円。`;
      advice =
        result +
        (remaining < 0
          ? "余力を超えるのでこの変更は見送りましょう。"
          : project.goal != null && next.q < project.goal
            ? "目標性能を下回るのでこの変更は見送りましょう。"
            : rule.focus > 0 && next.q <= spec.q
              ? "性能が上がらないため変更は見送りましょう。"
              : low
                ? "価格を抑えやすい生産効率重視を推奨します。"
                : rule.focus
                  ? "競合性能に近づく重点投資を推奨します。"
                  : "性能と価格の両立を狙う標準案です。");
    }
    return (
      (q.length
        ? "他社の店頭掲載性能の中央値は" +
          fmt(median) +
          "点、市場参考単価は" +
          fmt(m.average) +
          "万円。"
        : "競合の比較材料はまだありません。") +
      "予測" +
      spec.q +
      "点まで約" +
      spec.weeks +
      "週。残りの直接費は" +
      fmt(spec.weeks * spec.fee) +
      "万円、週末予測は開発費を引く前で" +
      fmt(cash) +
      "万円です。" +
      advice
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
    if (buy) {
      const level = Math.ceil((plan.consumption.get(id) ?? qty) / 2);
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
    const incoming = plan.buys.get(id) ?? 0;
    const room = buy
      ? Math.min(
          Math.floor(f.spare / price),
          allowance,
          state.book
            ? purchaseRoom(state, plan, id, price)
            : Math.floor(state.cash / price),
          need - inputQty(state, id) - incoming,
        )
      : Math.min(allowance, stock + (plan.planned.get(id) ?? 0) - committed);
    const volume = Math.min(qty, room);
    const comparison = buy
      ? `同量の内製総コストは約${fmt(makeCost(g, id, qty).total)}万円/個。`
      : "";
    if (volume < 1)
      return (
        current +
        comparison +
        (buy
          ? "追加需要と資金余力が確認できるまで仕入れは見送りましょう。"
          : "既存契約後の在庫に余裕がなく、新規販売は見送りましょう。")
      );
    const trade = draft && isTrade(draft.task) ? draft.task : undefined;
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
      return (
        current +
        comparison +
        (matching.some((o) => o.capacity > 0)
          ? "数量の見込みはありますが、先方に新規取引を担当できるユニットがありません。増員・再配置を待つか、別の候補を探しましょう。"
          : `週${volume}個が上限ですが、条件に合う取引余力が未確認です。スポットで様子を見ましょう。`)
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
      return current + "参考単価が原価以下なので契約は見送りましょう。";
    const diversify = backup
      ? `不足時は${backup.name}を補完先に（推計週${backup.capacity}個）。`
      : "補完先は未確認です。";
    return (
      current +
      `能力${ability}の参考候補は${partner.name}、単価${partner.price}万円で週${count}個。先方の新規取引候補は${partner.staffing.candidates}組（確約なし）。新規契約は${partner.staffing.contractCandidates ? (partner.staffing.maxContractTarget ? `設定済みの単独担当目標が最大週${partner.staffing.maxContractTarget}個${partner.staffing.contractUnset ? "、数量未設定の担当もあり" : ""}` : "数量未設定の担当のみ") : "担当候補なし"}。${sourcing}${diversify}${stable ? `安定性が高く、週${contractCount}個を13週契約に、残りはスポットを検討できます。需要減でも約定分は受け渡すので、資金と在庫に余裕を残しましょう。` : "履行と採算を確かめるまでスポットを推奨します。"}`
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
  return (
    (n === 0 ? "入力は計画休止です。" : "") +
    `直近販売${sold}個、卸契約は週${committed}個。目標在庫${target.goalStock}個、週産上限${limit}個が目安です。${!installed ? "設備がなく内製は見送りましょう。" : !cap ? "人員・設備配分・入力上限・在庫目標から今週は休止です。" : !limit ? "在庫が足りているので休止を推奨します。" : ""}週${qty}個なら内製総コストは約${fmt(compare.make.total)}万円/個、追加設備取得${fmt(compare.make.investment)}万円。${sourcing}` +
    productTip(g, id)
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
      return (
        a.name +
        "から提案があります。経営管理の「委任・提案」で今週中に費用と効果を確認しましょう。"
      );
    if (a.manager == null && a.children.length)
      return prefix + "管理職が不在です。担当者を任命してから委任しましょう。";
    if (
      a.manager != null &&
      a.children.length > limit(g.economy.profiles[a.manager])
    )
      return (
        prefix + "管理範囲を超えています。配下を分けて責任者を増やしましょう。"
      );
    const f = orgForecast(g, i);
    if (f.activity + f.wages > (a.plan?.budget ?? Infinity))
      return (
        prefix + "運営予算を超えます。活動費と追加支出の権限を見直しましょう。"
      );
    if (
      orgUnits(g, i).some(
        (j) => g.units[j].vacancy || g.units[j].status === "人員不足",
      )
    )
      return (
        prefix + "欠員があります。同職種の配置余力と異動権限を確認しましょう。"
      );
    if (
      a.actual &&
      (a.actual.sales < (a.plan?.revenue ?? 0) ||
        a.plan?.production?.some(
          (r) => (a.actual!.production[r.item] ?? 0) < r.quantity,
        ))
    )
      return (
        prefix +
        "目標未達です。" +
        (policyOf(g, i).mode === "manual"
          ? "提案モードで部署長の改善案を確認しましょう。"
          : "人員・材料の不足と委任上限を確認しましょう。")
      );
  }
  const assigned = new Set(
    groups.filter((a) => !a.division).flatMap((a) => a.children),
  );
  if (g.units.length - assigned.size >= 5)
    return "本社直轄のユニットが増えています。同じ職種を部署にまとめ、日常の調整を提案モードで任せてみましょう。";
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
    "仕事を待つユニットは" +
      g.units.filter((u) => !u.task).length +
      "組です。人員を増やす前に実効能力と管理範囲を見比べましょう。",
    "在庫原価と店頭価格の差が粗利の目安です。販売可能でも、店舗や卸売の割当が必要です。",
    "取引量を増やす前に、需要と供給の差、相手の履行実績を確認しましょう。",
    "週末予測は" +
      fmt(available) +
      "万円。活動費、契約の即時決済、計画操業費とスポット即時仕入を含み、スポット販売・店頭売上・税金等は含みません。" +
      (plant
        ? investmentTip(g, plant)
        : "借入時は毎週の利息も見込んでください。"),
    "前週の報告です。利益と手元資金は売掛・買掛の決済時期でずれます。",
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
  return (
    advice +
    "この条件で週の利息は" +
    fmt(interest) +
    "万円。計画支出後の資金見通しは" +
    fmt(remaining) +
    "万円です。" +
    (remaining < 0
      ? "支払いに不足します。借入額と予定支出を見直しましょう。"
      : "未見積の取引や税金等は別途確保しましょう。計画支出は反映済みです。")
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
        ? Math.floor(slots / Math.max(1, new Set(t.list).size))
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
    message:
      message +
      " 販売枠は設定・設備からの推計で、受注・売上の確約ではありません。",
  };
}
