import { lines } from "./portfolio";
import { isTrade } from "./types";
import type { Game } from "./types";
import { owner, shares, sharePrice } from "./stocks";
import type { Command } from "./commands";
import {
  catalogueOf,
  itemAt,
  publicProduct,
  preparing,
  type Ref,
} from "./lifecycle";
import { cashPlan, earnings, A } from "./accounting";
import { launchInterest } from "./launchPlanning";

export const sections = [
  "企業",
  "製品",
  "人事",
  "決算",
  "株式",
  "市場",
  "経営",
] as const;
export const relations = [
  "自社",
  "取引先",
  "競合",
  "関連市場",
  "その他",
] as const;
type Relation = (typeof relations)[number];
export interface Article {
  key: string;
  week: number;
  occurred?: number;
  section: (typeof sections)[number];
  title: string;
  body: string;
  importance: 1 | 2 | 3;
  internal?: number;
  companies: number[];
  people?: number[];
  product?: Ref;
  market?: number;
  relations: Relation[];
}
type Story = Omit<Article, "week" | "relations" | "importance"> & {
  importance?: 1 | 2 | 3;
};

const companyName = (g: Game, i: number) => g.companies[i]?.name ?? g.name;
const fmt = (n: number) =>
  n.toLocaleString("ja-JP", { maximumFractionDigits: 2 });
export const visibleNews = (g: Game) =>
  (g.news ?? []).filter((a) => a.internal == null || a.internal === owner(g));

export function founding(g: Game) {
  g.news = [
    {
      key: "founding",
      week: g.week,
      section: "企業",
      title: g.name + "、事業を開始",
      body:
        g.name +
        "が新たに設立された。創業時の現預金は" +
        fmt(g.cash) +
        "万円。",
      importance: 3,
      companies: [owner(g)],
      relations: ["自社"],
    },
  ];
  return g;
}

// Classify using relationships at publication. Never derive competitors from an unreleased project.
function editor(g: Game, week = g.week) {
  const me = owner(g),
    home = companyName(g, me);
  const partners = new Set<string>(),
    markets = new Set<number>(),
    rivals = new Set<number>();
  for (const t of g.economy.trades) {
    if (t.from === home) partners.add(t.to);
    if (t.to === home) partners.add(t.from);
  }
  const categories = new Map(
    g.items.flatMap((p, i) => (p.own ? [] : [[p.name, i] as const])),
  );
  for (const ref of catalogueOf(g, me)) {
    const p = itemAt(g, ref)!;
    const id = categories.get(p.category!);
    if (id != null && p.life?.salesEnd == null) markets.add(id);
  }
  for (const u of g.economy.firms[me]?.business?.units ?? g.units) {
    if (!u.task) continue;
    const items =
      u.task.role === 3
        ? u.task.list
        : isTrade(u.task)
          ? lines(u.task).map((r) => r.item)
          : [u.task.item];
    for (const i of items) {
      if (i == null) continue;
      const id = g.items[i]?.own ? categories.get(g.items[i].category!) : i;
      if (id != null && g.economy.markets[id]) markets.add(id);
    }
  }
  for (const m of g.economy.markets) {
    if (!m) continue;
    if (m.products.some((p) => p.ref?.company === me)) markets.add(m.id);
    if (markets.has(m.id))
      for (const p of m.products)
        if (p.ref && p.ref.company !== me) rivals.add(p.ref.company);
  }
  const used = new Set<string>();
  for (const a of g.news ?? []) {
    if (a.week < week - 4) break;
    if (a.week === week || /^(price|market|cash|loss):/.test(a.key))
      used.add(a.key);
  }
  const candidates: Article[] = [];
  function add(story: Story) {
    if (used.has(story.key)) return;
    used.add(story.key);
    const tags: Relation[] = [];
    if (story.companies.includes(me)) tags.push("自社");
    if (story.companies.some((i) => partners.has(companyName(g, i))))
      tags.push("取引先");
    if (story.companies.some((i) => rivals.has(i))) tags.push("競合");
    if (story.market != null && markets.has(story.market))
      tags.push("関連市場");
    const importance = story.importance ?? (tags.length ? 2 : 1);
    candidates.push({
      ...story,
      week,
      importance,
      relations: tags.length ? tags : ["その他"],
    });
  }
  function commit() {
    const counts = new Map<string, number>();
    for (const a of g.news ?? []) {
      if (a.week < week) break;
      if (
        a.week === week &&
        a.importance !== 3 &&
        !a.relations.includes("自社")
      )
        counts.set(a.section, (counts.get(a.section) ?? 0) + 1);
    }
    const score = (a: Article) =>
      a.importance * 10 +
      (a.relations.includes("自社")
        ? 5
        : a.relations.includes("その他")
          ? 0
          : 2) +
      // Keep genuine business decisions visible even when a quarter produces
      // many contract announcements. This stays within the existing news cap.
      (a.key.startsWith("business:") && a.importance === 2 ? 3 : 0) +
      (a.key.startsWith("announce:") ? 2 : a.key.startsWith("launch:") ? 1 : 0);
    const selected = candidates
      .sort((a, b) => score(b) - score(a))
      .filter((a) => {
        if (a.importance === 3 || a.relations.includes("自社")) return true;
        const n = counts.get(a.section) ?? 0;
        if (n >= (a.importance === 2 ? 4 : 2)) return false;
        counts.set(a.section, n + 1);
        return true;
      });
    // Routine briefs expire after two years. Major events and company milestones survive.
    g.news = [
      ...selected,
      ...(g.news ?? []).filter(
        (a) =>
          a.importance === 3 ||
          a.relations.includes("自社") ||
          week - a.week < 104,
      ),
    ];
  }
  return { add, commit, me, categories };
}
type Add = ReturnType<typeof editor>["add"];
function personnel(
  g: Game,
  add: Add,
  id: number,
  from: number,
  to: number | null,
  action: string,
) {
  const person = g.people[id].name,
    source = companyName(g, from);
  const profile = g.economy.profiles[id];
  const detail =
    to == null
      ? source + "を" + action
      : source + "から" + companyName(g, to) + "へ転職";
  add({
    key: "career:" + id + ":" + from + ":" + to,
    section: "人事",
    title:
      person + "、" + (to != null ? companyName(g, to) + "へ転職" : action),
    body:
      person +
      "（" +
      profile.age +
      "歳）が" +
      detail +
      "した。" +
      (profile.founder ? "屋号は「" + profile.founder + "」。" : ""),
    companies: to == null ? [from] : [from, to],
    people: [id],
    ...(from === owner(g) || to === owner(g) ? { importance: 3 as const } : {}),
  });
}
export function commandNews(prev: Game, g: Game, c: Command) {
  const investment =
    c.type === "invest" ||
    (c.type === "facilityLine" &&
      ((g.economy.firms[owner(g)]?.book ?? g.book)?.equipment.length ?? 0) >
        ((prev.economy.firms[owner(g)]?.book ?? prev.book)?.equipment.length ??
          0)) ||
    ((c.type === "assign" || c.type === "editTask") && c.install);
  const policy =
    [
      "acquire",
      "buyback",
      "cancel",
      "issue",
      "dividend",
      "split",
      "merge",
    ].includes(c.type) ||
    (c.type === "buy" &&
      g.economy.exchange![owner(g)].capitalHistory?.length !==
        prev.economy.exchange![owner(g)].capitalHistory?.length);
  if (
    !investment &&
    !policy &&
    !["ipo", "hire", "person", "group", "product"].includes(c.type)
  )
    return g;
  const { add, commit, me, categories } = editor(g);
  const name = companyName(g, me),
    companies = [me],
    internal = me;
  if (investment) {
    const b = g.economy.firms[me]?.book ?? g.book!;
    const lot = b.equipment.at(-1)!;
    const key = lot[2]?.key ?? "生産設備";
    add({
      key: "plant:" + me + "/" + g.week + "/" + b.equipment.length,
      section: "企業",
      companies,
      importance: 3,
      title: name + "、" + key + "に投資",
      body:
        key +
        "を" +
        lot[0] +
        "万円で取得。" +
        (lot[2] ? "週" + lot[2].capacity + "個の処理能力を追加。" : ""),
    });
  }
  if (policy) {
    const x = g.economy.exchange![me];
    const body = x.capitalHistory!.at(-1)!.text;
    add({
      key: "capital:" + me + "/" + x.capitalHistory!.length,
      section: "株式",
      companies:
        c.type === "acquire" || c.type === "buy" ? [me, c.target] : companies,
      importance: 3,
      title:
        c.type === "acquire" || c.type === "buy" ? body : name + "、" + body,
      body,
    });
  }
  if (c.type === "ipo") {
    const x = g.economy.exchange![me];
    add({
      key: "ipo:" + me,
      section: "企業",
      companies,
      importance: 3,
      title: name + "、株式を新規上場",
      body:
        x.events[0].text +
        "。上場後の発行済株式数は" +
        fmt(shares(x, x.issued)) +
        "株。",
    });
  }
  if (c.type === "hire") {
    const former = prev.people[c.id].hired
      ? g.companies.length
      : prev.economy.profiles[c.id].employer;
    if (former != null) personnel(g, add, c.id, former, me, "転職");
  }
  if (c.type === "group" && c.group.manager != null) {
    const id = c.group.manager,
      old = (prev.economy.firms[me]?.business?.groups ?? prev.economy.groups)[
        c.index
      ]?.manager;
    if (old !== id)
      add({
        key: "manager:" + c.index + ":" + id,
        section: "人事",
        companies,
        internal,
        people: [id],
        title: g.people[id].name + "、" + c.group.name + "の管理職に就任",
        body:
          "直属の" +
          (c.group.division ? "部署" : "ユニット") +
          "は" +
          c.group.children.length +
          "組。",
      });
  }
  if (
    c.type === "product" &&
    (c.action === "announce" || c.action === "launch")
  ) {
    const product = { company: me, sku: c.item },
      p = itemAt(g, product)!;
    const announced = c.action === "announce";
    const people = p.life?.events.find((e) => e.text === "開発完了")?.people;
    add({
      key: (announced ? "announce:" : "launch:") + me + "/" + c.item,
      section: "製品",
      companies,
      product,
      market: categories.get(p.category!),
      importance: 3,
      ...(people?.length ? { people: [...people] } : {}),
      title: name + "、" + p.name + "を" + (announced ? "発表" : "発売"),
      body:
        "「" +
        p.name +
        "」の性能は" +
        p.q +
        "、基準価格は" +
        fmt(p.price) +
        "万円。" +
        (announced
          ? (p.life?.launch?.scheduled == null
              ? "発売日は未定。"
              : "発売予定は通算第" + p.life.launch.scheduled + "週。") +
            "発表時の期待度 " +
            Math.round(100 * launchInterest(p, g.week)) +
            "点。"
          : "販売を開始した。"),
    });
  }
  if (c.type === "product" && c.action === "schedule") {
    const product = { company: me, sku: c.item },
      p = itemAt(g, product)!,
      l = p.life!.launch!;
    if (l.announced != null)
      add({
        key: "schedule:" + me + "/" + c.item + "/" + l.revision,
        section: "製品",
        companies,
        product,
        market: categories.get(p.category!),
        importance: 2,
        title:
          name +
          "、" +
          p.name +
          "の発売予定を" +
          (l.scheduled == null ? "取り消し" : "公表・更新"),
        body:
          l.scheduled == null
            ? "発売日は未定となった。"
            : "発売予定は通算第" + l.scheduled + "週。",
      });
  }
  if (c.type === "product" && (c.action === "stop" || c.action === "end")) {
    const product = { company: me, sku: c.item },
      p = itemAt(g, product)!,
      end = c.action === "end";
    add({
      key: c.action + ":" + me + ":" + c.item,
      section: "製品",
      companies,
      product,
      market: categories.get(p.category!),
      title: name + "、" + p.name + "の" + (end ? "販売" : "生産") + "を終了",
      body:
        p.category +
        "市場の「" +
        p.name +
        "」が" +
        (end ? "終売となった。" : "生産を終えた。販売は終了していない。"),
      importance: 3,
    });
  }
  commit();
  return g;
}
export function staffSnapshot(g: Game) {
  return Int32Array.from(g.economy.profiles, (p, i) =>
    g.people[i].hired ? g.companies.length : (p.employer ?? -1),
  );
}
export function weeklyNews(g: Game, staff: Int32Array) {
  const edition = editor(g, g.week - 1);
  const { add, me } = edition;
  const week = g.week - 1;
  const e = g.economy;
  for (const d of e.contracts) {
    const signed = d.start === week,
      expired = d.end === week;
    if ((!signed && !expired) || (d.owner !== me && d.count * d.price < 100))
      continue;
    const parties = companyName(g, d.seller) + "・" + companyName(g, d.buyer);
    add({
      key: "contract:" + d.id + "/" + week,
      section: "企業",
      companies: [d.seller, d.buyer],
      market: d.item,
      ...(d.seller === g.companies.length && g.items[d.sku].own
        ? { product: { company: d.seller, sku: d.sku } }
        : {}),
      importance: d.owner === me ? 3 : 2,
      title:
        parties +
        "、" +
        g.items[d.item].name +
        "の継続契約" +
        (signed ? "成立" : "満了"),
      body:
        "週" +
        d.count +
        "個、" +
        d.term +
        "週間。" +
        (expired
          ? "履行 " +
            d.delivered +
            " / " +
            d.due +
            "個、取引総額" +
            d.amount +
            "万円。"
          : "第" + d.end + "週まで供給予定。"),
    });
  }
  for (const [id, from] of staff.entries()) {
    if (from < 0) continue;
    const a = e.profiles[id],
      to = g.people[id].hired ? g.companies.length : a.employer;
    if (to === from) continue;
    if (to != null || a.retired || a.founder || from === me)
      personnel(
        g,
        add,
        id,
        from,
        to,
        a.retired ? "引退" : a.founder ? "退職し独立" : "退職",
      );
  }
  for (const [id, x] of e.exchange!.entries()) {
    const f = e.firms[id],
      book = f?.book ?? g.book!,
      name = companyName(g, id),
      companies = [id],
      mine = id === me;
    for (const [n, event] of (
      f?.business?.management?.events ?? []
    ).entries()) {
      if (event.week !== week) continue;
      // A staged market entry has a dedicated launch article below.
      const product =
        event.sku == null ? undefined : f?.business?.inventory[event.sku];
      if (
        product?.life?.launch &&
        product.launched === week &&
        event.text.includes("参入")
      )
        continue;
      add({
        key: "business:" + id + "/" + n,
        section: "企業",
        companies,
        title: name + "、" + event.text.split("。")[0],
        body: name + "が第" + week + "週に発表。" + event.text + "。",
        market: event.market,
        ...(event.people ? { people: event.people } : {}),
        ...(event.sku == null
          ? {}
          : { product: { company: id, sku: event.sku } }),
        ...(/創業|参入|撤退|方針を|へ成長|代表交代|増設|大型化/.test(event.text)
          ? { importance: 2 as const }
          : {}),
      });
    }
    if (!mine)
      for (const event of x.capitalHistory?.slice(-4) ?? []) {
        if (event.week !== week || event.passive) continue;
        const target = event.target ?? -1,
          acquisition = target >= 0;
        add({
          key: "policy:" + id + "/" + week + "/" + event.text,
          section: "株式",
          companies: target >= 0 ? [id, target] : companies,
          title: acquisition ? event.text : name + "、" + event.text,
          body: event.text,
          importance: acquisition || event.text.startsWith("IPO") ? 3 : 2,
        });
      }
    const guidance = x.outlook?.guidance.at(-1);
    if (
      guidance?.published === week &&
      (mine || x.outlook?.guidance.at(-2)?.last === guidance.last)
    ) {
      const revised = x.outlook?.guidance.at(-2)?.last === guidance.last;
      add({
        key: "guidance:" + id + ":" + week,
        companies,
        section: "株式",
        title: name + (revised ? "、通期予想を修正" : "、通期予想を公表"),
        body:
          "売上高 " +
          guidance.result.sales +
          "万円、営業利益 " +
          guidance.result.operating +
          "万円、純利益 " +
          guidance.result.net +
          "万円。",
      });
    }
    if (x.ir?.week === week)
      add({
        key: "ir:" + id + ":" + week,
        companies,
        section: "企業",
        title: name + "、IR発信",
        body: x.ir.message,
      });
    if (book.failed === week && !f?.business?.absorbed)
      add({
        key: "failed:" + id,
        section: "企業",
        companies,
        title: name + (book.closed ? "、自主廃業" : "、資金不足で倒産"),
        body:
          name +
          "は第" +
          week +
          (book.closed ? "週に再建を断念し自主廃業した。" : "週に倒産した。") +
          (x.listed ? "株式の売買は停止された。" : ""),
        importance: 3,
      });
    if (book.failed != null) continue;
    if (week % 13 === 0 && (mine || (x.listed && x.report?.week === week))) {
      const row = book.quarters.at(-1),
        prev = book.quarters.at(-2);
      if (row && row[A.Count + 1] === week) {
        const now = earnings(row),
          old = prev && earnings(prev);
        const reversal =
          old && ((old.net < 0 && now.net > 0) || (old.net > 0 && now.net < 0));
        add({
          key: "result:" + id,
          section: "決算",
          companies,
          ...(!x.listed ? { internal: id } : {}),
          title:
            name +
            "、" +
            (reversal
              ? now.net >= 0
                ? "黒字転換"
                : "赤字転落"
              : "四半期売上 " + fmt(now.sales) + "万円"),
          body:
            "第" +
            row[A.Count] +
            "〜" +
            week +
            "週の売上高は" +
            fmt(now.sales) +
            "万円、純利益は" +
            fmt(now.net) +
            "万円。" +
            (old
              ? "前期（" +
                (prev![A.Count + 1] <= 0
                  ? "創業前の" +
                    (prev![A.Count + 1] - prev![A.Count] + 1) +
                    "週間"
                  : "第" + prev![A.Count] + "〜" + prev![A.Count + 1] + "週") +
                "）は売上高" +
                fmt(old.sales) +
                "万円、純利益" +
                fmt(old.net) +
                "万円だった。"
              : ""),
          ...(mine
            ? { importance: 3 as const }
            : reversal
              ? { importance: 2 as const }
              : {}),
        });
      }
    }
    const last = x.bars.at(-1),
      before = x.bars.at(-2);
    if (
      x.listed &&
      last?.week === week &&
      last.volume &&
      before?.week === week - 1 &&
      before.close > 0
    ) {
      const delta = (last.close / before.close - 1) * 100;
      if (Math.abs(delta) >= 10)
        add({
          key: "price:" + id + ":" + Math.sign(delta),
          companies,
          section: "株式",
          title:
            name +
            "、株価が前週比" +
            Math.abs(delta).toFixed(1) +
            "％" +
            (delta > 0 ? "上昇" : "下落"),
          body:
            "終値は" +
            sharePrice(x, before.close) +
            "から" +
            sharePrice(x, last.close) +
            "に変化。今週の出来高は" +
            fmt(shares(x, last.volume)) +
            "株。",
        });
    }
    productStories(g, id, week, edition);
  }
  marketStories(g, week, add);
  if (me === g.companies.length && g.book?.failed == null)
    managementStories(g, me, add);
  edition.commit();
  const batch = e.graduates;
  if (batch?.week === g.week) {
    const intake = editor(g);
    intake.add({
      key: "graduates:" + g.week,
      section: "人事",
      title:
        2026 +
        Math.floor(g.week / 52) +
        "年度 新卒入社・自社 " +
        batch.own.length +
        "名",
      body:
        "世界の新卒 " +
        batch.total +
        "名のうち " +
        batch.hired +
        "名が入社。" +
        batch.own.map((i) => g.people[i].name).join("、"),
      people: batch.own,
      companies: [me],
      importance: 3,
    });
    intake.commit();
  }
}
function productStories(
  g: Game,
  id: number,
  week: number,
  { add, categories, me }: ReturnType<typeof editor>,
) {
  const name = companyName(g, id),
    mine = me === id,
    companies = [id];
  const refs = catalogueOf(g, id);
  for (const product of refs) {
    const p = itemAt(g, product)!,
      l = p.life;
    if (!l || (!mine && !publicProduct(p))) continue;
    const market = categories.get(p.category!),
      base = { companies, product, market },
      key = id + "/" + product.sku;
    let sale = false;
    for (let i = l.events.length - 1; i >= 0; i--) {
      const a = l.events[i];
      if (a.week < (mine ? week : week - 12)) break;
      if (a.week < 1 || a.week > week) continue;
      if (/累計販売|初販売/.test(a.text)) {
        if (sale || (!mine && week % 13 !== 0)) continue;
        sale = true;
        const total = mine ? l.total[2] : l.published?.total[2];
        if (!total) continue;
        if (!mine && !a.text.includes("累計販売")) continue;
        add({
          ...base,
          key: "sales:" + key,
          ...(mine ? { internal: me } : {}),
          section: "製品",
          occurred: a.week,
          title: p.name + "、" + a.text,
          body:
            name +
            "の「" +
            p.name +
            "」は第" +
            a.week +
            "週に" +
            a.text +
            "を記録。第" +
            week +
            "週末の集計開始以来の販売数は" +
            fmt(total) +
            "個。",
        });
        continue;
      }
      if (a.week !== week || a.private) continue;
      if (a.text === "製品発表") {
        const plan = l.launch;
        if (plan?.announced !== week) continue;
        const people = l.events.find((v) => v.text === "開発完了")?.people;
        add({
          ...base,
          key: "announce:" + key,
          section: "製品",
          title: name + "、" + p.name + "を発表",
          body:
            "「" +
            p.name +
            "」の性能は" +
            p.q +
            "、基準価格は" +
            fmt(p.price) +
            "万円。" +
            (plan.scheduled == null
              ? "発売日は未定。"
              : "発売予定は通算第" + plan.scheduled + "週。") +
            "発表時の期待度 " +
            Math.round(100 * (plan.attention ?? 0)) +
            "点。",
          ...(people?.length ? { people: [...people] } : {}),
          ...(mine ? { importance: 3 as const } : {}),
        });
      } else if (a.text.startsWith("発売予定") && l.launch?.announced != null) {
        // The last public schedule revision of the week is authoritative.
        add({
          ...base,
          key: "schedule:" + key + "/" + l.launch.revision,
          section: "製品",
          title:
            name +
            "、" +
            p.name +
            "の発売予定を" +
            (l.launch.scheduled == null ? "取り消し" : "公表・更新"),
          body:
            l.launch.scheduled == null
              ? "発売日は未定となった。"
              : "発売予定は通算第" + l.launch.scheduled + "週。",
        });
      } else if (a.text === "発売") {
        const first = !refs.some((r) => {
          const other = itemAt(g, r)!;
          return (
            other.category === p.category &&
            !preparing(other) &&
            (other.launched == null || other.launched < week)
          );
        });
        const people = l.events.find((v) => v.text === "開発完了")?.people;
        add({
          ...base,
          key: "launch:" + key,
          section: "製品",
          title: name + "、" + p.name + "を発売",
          body:
            (first
              ? name + "が自社製品で" + p.category + "市場に参入した。"
              : name + "の" + p.category + "に新製品が加わった。") +
            "「" +
            p.name +
            "」の性能は" +
            p.q +
            "、基準価格は" +
            fmt(p.price) +
            "万円。",
          ...(people?.length ? { people: [...people] } : {}),
          ...(mine ? { importance: 3 as const } : {}),
        });
      } else if (a.text.startsWith("改良 v")) {
        add({
          ...base,
          key: "improve:" + key,
          section: "製品",
          title: name + "、" + p.name + "を改良",
          body:
            "「" +
            p.name +
            "」はバージョン" +
            ((p.version ?? 2) - 1) +
            "から" +
            p.version +
            "に更新された。改良後の性能は" +
            p.q +
            "。",
          ...(a.people?.length ? { people: [...a.people] } : {}),
        });
      } else if (a.text.includes("シェア初の1位")) {
        const share = l.rows.at(-1)?.[6];
        if (share != null)
          add({
            ...base,
            key: "rank:" + key,
            section: "製品",
            title: p.name + "、" + a.text,
            body:
              p.category +
              "市場で" +
              name +
              "の「" +
              p.name +
              "」が販売数量シェア" +
              fmt(share) +
              "％を獲得した。",
          });
      }
    }
  }
}
function marketStories(g: Game, week: number, add: Add) {
  const e = g.economy;
  for (const m of e.markets) {
    if (!m) continue;
    if (m.deferred && m.deferred >= Math.max(4, m.demand * 0.25)) {
      add({
        key: "market:" + m.id,
        market: m.id,
        companies: [],
        section: "市場",
        title: g.items[m.id].name + "、店頭価格が購入の壁に",
        body:
          "需要" +
          fmt(m.demand) +
          "個のうち、在庫があっても" +
          fmt(m.deferred) +
          "個分の購入が見送られた。性能やブランド、発売時期に対して店頭価格が顧客の予算を超えた。",
      });
      continue;
    }
    const old = m.history.at(-2);
    if (!old || Math.abs(m.average / old - 1) < 0.15) {
      const prev = m.quantities?.at(-2);
      if (
        !prev ||
        prev[0] !== week - 1 ||
        prev[1] <= 0 ||
        Math.abs(m.demand - prev[1]) < Math.max(10, prev[1] * 0.3)
      )
        continue;
      add({
        key: "market:" + m.id,
        market: m.id,
        companies: [],
        section: "市場",
        title:
          g.items[m.id].name +
          "の需要が" +
          (m.demand > prev[1] ? "拡大" : "縮小"),
        body:
          "需要は前週の" +
          fmt(prev[1]) +
          "個から" +
          fmt(m.demand) +
          "個へ、供給は" +
          fmt(prev[2]) +
          "個から" +
          fmt(m.supply) +
          "個へ変化した。" +
          (m.driver
            ? "潜在需要の変動要因は" +
              m.driver +
              "。週次傾向は" +
              ((m.trend ?? 0) * 100).toFixed(2) +
              "%。"
            : "各社の生産計画と手持ち在庫が発注量に影響する。"),
      });
      continue;
    }
    const name = g.items[m.id].name;
    add({
      key: "market:" + m.id,
      market: m.id,
      companies: [],
      section: "市場",
      title: name + "の平均成約単価が" + (m.average > old ? "急騰" : "急落"),
      body:
        "前週の" +
        fmt(old) +
        "万円から" +
        fmt(m.average) +
        "万円に変化。今週の需要は" +
        fmt(m.demand) +
        "個、供給は" +
        fmt(m.supply) +
        "個。",
    });
  }
}
function managementStories(g: Game, me: number, add: Add) {
  const { fixedForecast, forecast } = cashPlan(g);
  if (forecast < 0)
    add({
      key: "cash:" + me,
      companies: [me],
      internal: me,
      section: "経営",
      importance: 3,
      title:
        g.name +
        (fixedForecast < 0
          ? "、次週の資金不足に注意"
          : "、次週の計画資金が不足"),
      body:
        "週末の現預金は" +
        fmt(g.cash) +
        "万円。" +
        (fixedForecast < 0
          ? "確定支払い後に" +
            fmt(-fixedForecast) +
            "万円、計画支出まで含めると" +
            fmt(-forecast) +
            "万円不足する見込み。"
          : "確定支払いは可能だが、活動費・操業費・スポット仕入見込みと契約の即時決済まで含めると" +
            fmt(-forecast) +
            "万円不足する見込み。生産・仕入・活動が休止する可能性がある。") +
        "契約は全量履行を仮定し、操業費は計画上限、スポット販売・店頭売上・税金等は含まない。",
    });
  const last = g.history.at(-1)!,
    old = g.history.at(-2);
  if (old?.accrual && old.net >= 0 && last.net < 0 && old.sales > 0)
    add({
      key: "loss:" + me,
      companies: [me],
      internal: me,
      section: "経営",
      title: g.name + "、週次損益が赤字に",
      body:
        "純利益は前週の" +
        fmt(old.net) +
        "万円から" +
        fmt(last.net) +
        "万円に変化。売上高は" +
        fmt(old.sales) +
        "万円から" +
        fmt(last.sales) +
        "万円となった。",
    });
}
