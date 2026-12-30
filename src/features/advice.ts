import { awareness, fame } from "../engine/publicity";
import type { Game } from "../engine/types";
import { cashPlan } from "../engine/accounting";
import { visible } from "../engine/economy";
import { facility, holdings, estimate, packageFor } from "../engine/facilities";
import { offers } from "../engine/partners";
import { roles } from "../engine/catalog";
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
export function hiring(
  g: Game,
  pay: number,
  count: number,
  id?: number,
  job = 1,
) {
  const w = g.economy.wage;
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
    "万円の増額です。週末の簡易予測" +
    fmt(cashPlan(g).forecast) +
    "万円と比べ、固定費を抑えるなら段階採用も考えましょう。"
  );
}
export function productTip(g: Game, id: number) {
  const p = g.items[id];
  if (!p) return "品目を選んでください。";
  const m =
    g.economy.markets[
      p.own ? g.items.findIndex((x) => !x.own && x.name === p.category) : id
    ];
  return (
    p.name +
    "の自社在庫は" +
    (p.qty ?? 0) +
    "個。" +
    (!m
      ? "市場はまだ未集計です。"
      : "前週の市場全体は需要" +
        m.demand +
        "個、供給" +
        m.supply +
        "個。参考単価は" +
        fmt(m.average) +
        "万円です。自社の受注量とは分けて考えましょう。")
  );
}
export function investmentTip(g: Game, key: string) {
  const a = holdings(g.book).get(key),
    s = packageFor(key);
  return (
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
) {
  const p = g.items[id],
    base = p?.own
      ? g.items.findIndex((x) => x.name === p.category && !x.own)
      : id,
    m = g.economy.markets[base];
  const cash = cashPlan(g).forecast;
  if (role === 5)
    return mode === 2
      ? "IRは一度限り。5万円を超えても効果は増えません。決算の内容と市場の期待を照らしましょう。"
      : "予算は合計" +
          fmt(budget * duration) +
          "万円。企業ブランドは" +
          g.brand +
          "点です。" +
          (mode === 0
            ? (p ? "認知度は" + awareness(p) + "点。" : "") +
              "製品の認知が高いほど上積みは小さくなります。在庫も確認しましょう。"
            : "企業認知度は" +
              Math.round(fame(g)) +
              "点です。信頼を築くには品質と安定供給も必要です。");
  if (!p) return "品目を選ぶと市場の状況を確認できます。";
  if (role === 0 && spec) {
    const q = (m?.products ?? [])
      .filter((x) => x.ref?.company !== g.companies.length)
      .map((x) => x.performance)
      .sort((a, b) => a - b);
    const mid = Math.floor(q.length / 2);
    return (
      (q.length
        ? "他社の店頭掲載性能の中央値は" +
          fmt((q[mid] + q[Math.floor((q.length - 1) / 2)]) / 2) +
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
      "万円です。"
    );
  }
  if (role === 3)
    return "店頭枠は全商品で共有します。品揃えを増やす前に主力品の在庫と直販価格を確認しましょう。";
  if (role === 1 && n === 0)
    return "週産上限が0なので計画休止です。再開時は在庫と既存の卸売契約を確認しましょう。";
  if (role === 2 && (!price || !n))
    return "先方の見積もりと数量が揃うまでは、取引額を試算できません。";
  const qty = Math.max(1, Math.floor(n || 1));
  const cost = estimate(g, id, qty).total;
  if (role === 2)
    return (
      "市場参考" +
      (m ? fmt(m.average) + "万円" : "値なし") +
      (term ? "、提示" : "、参考交渉単価") +
      price +
      "万円×週" +
      qty +
      "個" +
      (term ? "×" + term + "週" : "") +
      "を全量履行すると" +
      fmt(price * qty * (term || 1)) +
      "万円。" +
      (buy
        ? "同量の内製試算は人件費・設備費込みで" +
          fmt(cost) +
          "万円/個。継続なら相手の履行率も確認しましょう。"
        : "在庫" +
          (p.qty ?? 0) +
          "個。週産と既存の契約分を引き合わせ、欠品を避けましょう。")
    );
  const quote = offers(g, base, true, 60, qty)[0];
  const cap = holdings(g.book).get(facility(p))?.capacity ?? 0;
  return (
    "週" +
    qty +
    "個で内製は約" +
    fmt(cost) +
    "万円/個。" +
    (quote
      ? "能力60での仕入参考は" + quote.price + "万円。"
      : "仕入の比較先は未確認です。") +
    "設備枠は全社で週" +
    cap +
    "個。" +
    productTip(g, id)
  );
}
export function screenTip(g: Game, page: number) {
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
      "万円。新規投資や税金は含みません。" +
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
  const plan = cashPlan(g);
  const interest = Math.ceil(
    ((g.debt + change) * (g.economy.rate - 3 * g.economy.bank)) / 10000,
  );
  const remaining = plan.forecast + change + plan.interest - interest;
  return (
    "この条件で週の利息は" +
    fmt(interest) +
    "万円。週末の簡易予測は" +
    fmt(remaining) +
    "万円です。" +
    (remaining < 0
      ? "支払いに不足します。借入額と予定支出を見直しましょう。"
      : "開発・広告・税金などは別途確保しましょう。")
  );
}
