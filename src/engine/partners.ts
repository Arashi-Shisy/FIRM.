import { groups } from "./catalog";
import { quote } from "./operations";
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
export function offers(g: Game, item: number, buy: boolean) {
  return g.companies
    .flatMap(({ name }, company) =>
      handles(name, g.items[item], buy)
        ? [{ company, name, price: quote(g, { item, company, buy }) }]
        : [],
    )
    .sort((a, b) => (buy ? a.price - b.price : b.price - a.price));
}
