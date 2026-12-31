import { tradeLineReport } from "./tradeReport";
import { lines } from "../engine/portfolio";
import type { Destination } from "../components/navigation";
import type { Game } from "../engine/types";
import { visibleNews, type Article } from "../engine/news";
import { cashPlan } from "../engine/accounting";
type BriefAction = [string, number | Destination];
type Mood = "normal" | "happy" | "serious" | "worried";
type Brief = {
  contract?: number;
  unit?: number;
  label: string;
  text: string;
  mood: Mood;
  score: number;
  article?: Article;
  action?: BriefAction;
};
const yen = (n: number) => n.toLocaleString("ja-JP") + "万円";
function story(a: Article): Brief {
  const own = a.relations.includes("自社"),
    partner = a.relations.includes("取引先");
  const kind = a.key.split(":")[0];
  const bad =
    ["failed", "loss"].includes(kind) || (own && a.title.endsWith("赤字転落"));
  const good =
    own &&
    ([
      "ipo",
      "launch",
      "sales",
      "rank",
      "promotion",
      "manager",
      "improve",
    ].includes(kind) ||
      a.title.endsWith("黒字転換"));
  const mood = bad ? "worried" : good ? "happy" : "serious";
  const label = own
    ? a.section
    : partner
      ? "取引先"
      : a.relations.includes("競合")
        ? "競合"
        : a.section;
  const intro = good
    ? "社長、うれしいご報告です。"
    : bad
      ? "社長、気がかりな動きがあります。"
      : partner
        ? "取引先の動きです。"
        : label === "競合"
          ? "競合の動きをお伝えします。"
          : "社長、こちらをご確認ください。";
  const body = a.body
    .replace(/だった。$/, "でした。")
    .replace(/となった。$/, "となりました。")
    .replace(/(転職|退職|引退|独立|参入|獲得|倒産)した。/g, "$1しました。")
    .replace(/上がった。$/, "上がりました。")
    .replace(/された。$/, "されました。");
  const message = kind === "ipo" ? "上場が完了しました。" + body : body;
  return {
    article: a,
    label,
    mood,
    text: intro + message,
    score:
      (own ? 60 : partner ? 40 : 30) +
      a.importance * 5 +
      (bad ? 16 : good ? 10 : 0),
    ...(["決算", "経営"].includes(a.section) && own
      ? { action: ["財務諸表", "finance"] as BriefAction }
      : {}),
  };
}
export function briefing(g: Game): Brief[] {
  const list: Brief[] = [];
  const last = g.history.at(-1),
    prior = g.history.at(-2);
  const failed = g.book?.failed;
  const { fixedForecast, forecast } = cashPlan(g);
  if (failed != null)
    return [
      {
        label: "倒産",
        mood: "worried",
        score: 100,
        text:
          "社長、第" +
          failed +
          "週の決済で資金が不足し、当社は倒産しました。最終決算をご確認ください。",
        action: ["最終決算", "finance"],
      },
    ];
  if (forecast < 0)
    list.push({
      label: "資金繰り",
      mood: "worried",
      score: 100,
      text:
        fixedForecast < 0
          ? "社長、今週の確定支払いを反映すると、" +
            yen(-fixedForecast) +
            "不足する見込みです。計画支出まで含めると" +
            yen(-forecast) +
            "不足します。スポット販売・店頭売上・税金等は含みません。"
          : "社長、確定支払いは可能ですが、活動費・操業費・スポット仕入見込みと契約の即時決済まで含めると" +
            yen(-forecast) +
            "不足する見込みです。生産・仕入・活動が休止する可能性があるので、予算や資金調達を見直しましょう。",
      action: ["資金計画", "bank"],
    });
  const staff = g.people.some((p) => p.hired);
  if (
    (!last ||
      last.staff !== g.people.filter((p) => p.hired).length ||
      last.units !== g.units.length) &&
    (!staff || !g.units.length || g.units.some((u) => !u.task))
  ) {
    const step = !staff ? 0 : !g.units.length ? 1 : 2;
    list.push({
      label: ["採用", "編成", "配属"][step],
      mood: "normal",
      score: g.week === (g.playerFoundedWeek ?? 1) ? 65 : 15,
      text:
        step === 0
          ? g.week === (g.playerFoundedWeek ?? 1)
            ? "社長、会社の設立おめでとうございます。秘書の凪です。まずは、最初の事業を一緒に始める仲間を探しましょう。"
            : "社長、現在の従業員は0名です。労働市場で採用候補を確認できます。"
          : step === 1
            ? "社長、採用した方の得意分野を見ながら、最初のユニットを編成しましょう。"
            : "社長、仕事の割当を待っているユニットが" +
              g.units.filter((u) => !u.task).length +
              "組あります。編成と担当業務をご確認ください。",
      action: [
        ["採用へ", "hire"],
        ["新設へ", -1],
        ["組織へ", "units"],
      ][step] as BriefAction,
    });
  }
  for (const a of visibleNews(g)) {
    if (a.week < g.week - 1) break;
    if (a.week < g.week && /^(promotion|manager|ipo|end|stop):/.test(a.key))
      continue;
    if (
      a.key === "founding" ||
      a.key.startsWith("cash:") ||
      (a.relations.includes("その他") && a.importance < 3)
    )
      continue;
    list.push(story(a));
  }
  const signed = g.economy.contracts?.find(
    (d) =>
      d.owner === g.companies.length &&
      d.status === "active" &&
      d.start === g.week - 1,
  );
  if (signed)
    list.push({
      contract: signed.id,
      label: "契約成立",
      mood: "happy",
      score: 82,
      text:
        g.items[signed.item].name +
        "の契約が成立しました。週" +
        signed.count +
        "個を" +
        signed.term +
        "週間、単価" +
        yen(signed.price) +
        "で履行します。",
      action: ["契約条件へ", "contracts"],
    });
  const pending = g.economy.contracts?.findLast((d) => {
    if (d.owner !== g.companies.length) return false;
    if (d.status === "expired") return d.end === g.week - 1;
    if (d.status !== "counter" && d.status !== "rejected") return false;
    const u = g.units.find((u) =>
      lines(u.task).some((r) => r.contractId === d.id),
    );
    const status = d.status === "counter" ? "対案あり" : d.reason;
    return (
      !!u &&
      !!status &&
      last?.log.includes(u.name + "　" + status) &&
      !prior?.log.includes(u.name + "　" + status)
    );
  });
  if (pending) {
    const partner =
      g.companies[
        pending.buyer === pending.owner ? pending.seller : pending.buyer
      ].name;
    const item = g.items[pending.item].name;
    const detail =
      pending.status === "counter"
        ? "先方から週" +
          pending.count +
          "個、単価" +
          yen(pending.price) +
          "の対案が届きました。"
        : pending.status === "expired"
          ? "契約が満了しました。更新条件をご確認ください。"
          : "今回は合意に至りませんでした。" + pending.reason + "。";
    list.push({
      contract: pending.id,
      label: "契約",
      score: 84,
      mood: "serious",
      text: partner + "との" + item + "のお取引です。" + detail,
      action: ["契約一覧へ", "contracts"],
    });
  }
  const problem = g.units
    .flatMap((u, index) =>
      lines(u.task).map((t) => ({
        u,
        index,
        t,
        report: tradeLineReport(u, t),
      })),
    )
    .find(({ report }) => report.issue);
  if (problem) {
    const { u, index, t, report } = problem;
    list.push({
      unit: index,
      label: t.buy ? "調達" : "卸売",
      score: 78,
      mood: "serious",
      text:
        "社長、" +
        u.name +
        "の" +
        g.items[t.item].name +
        "は前週" +
        report.qty +
        "個（週次上限" +
        t.count +
        "個）、" +
        report.reasons.join("・") +
        "との報告です。品目別の取引実績と取引先条件をご確認ください。",
      action: ["組織へ", "units"],
    });
  }
  const legacyLimited =
    !problem &&
    g.units.find(
      (u) =>
        lines(u.task).some((t) => !t.buy) &&
        u.status?.startsWith("先方の") &&
        !prior?.log.includes(u.name + "　" + u.status),
    );
  if (legacyLimited)
    list.push({
      unit: g.units.indexOf(legacyLimited),
      label: "卸売",
      score: 78,
      mood: "serious",
      text:
        legacyLimited.name +
        "から「" +
        legacyLimited.status +
        "」との報告です。取引先条件をご確認ください。",
      action: ["組織へ", "units"],
    });
  if (last?.brand != null && prior?.brand != null && last.brand < prior.brand)
    list.push({
      label: "ブランド",
      score: 64,
      mood: "serious",
      text:
        "企業ブランドが" +
        prior.brand +
        "から" +
        last.brand +
        "に低下しました。自社製品の販売実績・品質・市場の最高性能との差を4週ごとに評価しています。",
      action: ["製品・在庫", 3],
    });
  const blocked = g.units.find(
    (u) =>
      u.task &&
      (!problem || u !== problem.u) &&
      /不足|不成立/.test(u.status ?? "") &&
      !prior?.log.includes(u.name + "　" + u.status),
  );
  if (blocked)
    list.push({
      unit: g.units.indexOf(blocked),
      label: "稼働状況",
      score: 76,
      mood: "serious",
      text:
        "社長、「" +
        blocked.name +
        "」から「" +
        blocked.status +
        "」との報告です。担当は「" +
        blocked.task!.label +
        "」です。",
      action: ["組織へ", "units"],
    });
  if (last && !list.some((b) => b.article?.key.startsWith("loss:"))) {
    const changed =
      prior && prior.week === last.week - 1 && prior.sales !== last.sales;
    const profit =
      last.accrual && prior?.accrual && last.net > 0 && last.net > prior.net;
    list.push({
      label: "週次業績",
      score: changed || profit ? 55 : 20,
      mood: profit ? "happy" : last.net < 0 ? "serious" : "normal",
      text:
        "社長、第" +
        last.week +
        "週の売上は" +
        yen(last.sales) +
        (changed
          ? "で、前の週から" +
            yen(Math.abs(last.sales - prior.sales)) +
            (last.sales > prior.sales ? "増えました。" : "減りました。")
          : "でした。") +
        (last.accrual ? "純利益" : "収支") +
        "は" +
        yen(last.net) +
        "です。",
      action: ["週次報告", "latest"],
    });
  }
  if (!list.length)
    list.push({
      label: "業務開始",
      mood: "normal",
      score: 1,
      text: "社長、ユニットの割当が整いました。次週に進めると業務の結果をご報告します。",
      action: ["組織へ", "units"],
    });
  return list
    .sort((a, b) => b.score - a.score)
    .filter((r, i, all) => all.findIndex((x) => x.text === r.text) === i)
    .slice(0, 8);
}
