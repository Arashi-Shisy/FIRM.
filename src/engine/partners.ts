import { indexFor } from "./indexes";
import { groups } from "./catalog";
import { negotiate } from "./exchange";
import type { Game, Item } from "./types";

// 既存の取引先名をキーに、素材と製品の取扱範囲を定義する。
const partners: Record<string, { produce: string[]; purchase: string[] }> = {
  東都物産: {
    produce: ["電子部品", "情報機器", "家電"],
    purchase: ["電子部品", "鋼材", "家電", "自動車"],
  },
  北辰商事: {
    produce: ["鋼材", "合金", "自動車"],
    purchase: ["電子部品", "合金", "情報機器", "家電"],
  },
  青葉産業: {
    produce: ["繊維", "化学原料", "アパレル", "化学"],
    purchase: ["繊維", "化学原料", "アパレル", "化学"],
  },
  大和流通: {
    produce: ["繊維", "アパレル", "家電"],
    purchase: ["繊維", "情報機器", "家電", "アパレル", "化学"],
  },
  中央貿易: {
    produce: ["電子部品", "化学原料", "情報機器", "化学"],
    purchase: ["化学原料", "鋼材", "自動車", "アパレル"],
  },
  京浜商会: {
    produce: ["合金", "鋼材", "自動車"],
    purchase: ["合金", "電子部品", "自動車", "情報機器", "化学"],
  },
};
export function handles(company: string, p: Item, buy: boolean) {
  if (p.component)
    return (
      buy ? ["東都物産", "北辰商事", "中央貿易"] : ["大和流通", "京浜商会"]
    ).includes(company);
  if (buy && p.own) return false;
  const key = p.mat
    ? p.name
    : Object.entries(groups).find(([, list]) =>
        list.split(" ").includes(p.category ?? p.name),
      )?.[0];
  return (
    !!key && !!partners[company]?.[buy ? "produce" : "purchase"].includes(key)
  );
}
export function canTrade(g: Game, item: number, company: number, buy: boolean) {
  const c = g.companies[company],
    p = g.items[item];
  if (!c || !p || (buy && p.own)) return false;
  const id = p.own ? indexFor(g).categories.get(p.category!)! : item;
  if (g.economy.firms[company].book.failed != null) return false;
  if (buy && (c.makes || c.channel === "卸売"))
    return indexFor(g).sellers[id].includes(company);
  return (buy ? c.makes : c.buys)?.includes(id) ?? handles(c.name, p, buy);
}
export function offers(
  g: Game,
  item: number,
  buy: boolean,
  skill = 60,
  count = 10,
  margin = 20,
) {
  if (!g.items[item] || (buy && g.items[item].own)) return [];
  const lookup = indexFor(g);
  const id = g.items[item].own
    ? lookup.categories.get(g.items[item].category!)!
    : item;
  const ids = g.companies[0].makes
    ? buy
      ? lookup.sellers[id]
      : lookup.buyers[id]
    : g.companies.flatMap((_, i) => (canTrade(g, item, i, buy) ? [i] : []));
  return ids
    .filter((company) => company !== g.controlledId)
    .map((company) => ({
      company,
      name: g.companies[company].name,
      ...negotiate(g, { item, company, buy, count, margin }, skill),
    }))
    .sort((a, b) =>
      buy
        ? a.price - b.price
        : b.price - a.price ||
          Number(b.accepted) - Number(a.accepted) ||
          b.capacity - a.capacity,
    );
}

export function tradingRecord(o: ReturnType<typeof offers>[number]) {
  return `安定性${o.stability == null ? "実績不足" : o.stability + "%"}（13週中${o.sample}週）・契約履行${o.fulfillment == null ? "実績なし" : o.fulfillment + "%"}・品質${o.quality}・信用${o.credit}・自社取引${o.history}件`;
}
