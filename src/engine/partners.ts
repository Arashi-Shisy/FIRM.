import { satisfiesSelection, type ProductSelection } from "./productSelection";
import { tradePoints, loadPoints, type Unit } from "./types";
import { preparing } from "./lifecycle";
import { skill as teamSkill } from "./catalog";
import { customerKey } from "./indexes";
import { ownerOf, tradeViews } from "./portfolio";
import { indexFor } from "./indexes";
import { groups } from "./catalog";
import { isTrade } from "./types";
import { firmState } from "./business";
import { matchRoute } from "./productTrade";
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
// Public staffing snapshot, separate from estimated physical supply/demand.
export function tradeStaffing(
  g: Game,
  category: number,
  company: number,
  buy: boolean,
  selection?: ProductSelection,
) {
  const role = buy ? 2 : 6;
  const b = g.economy.firms[company]?.business;
  const lookup = indexFor(g);
  let points = 0,
    used = 0;
  let assigned = 0,
    staffed = 0,
    people = 0,
    vacant = 0;
  let idle = 0,
    locked = 0,
    candidates = 0;
  let contractCandidates = 0,
    contractUnset = 0,
    maxContractTarget = 0;
  const views = tradeViews(b?.units ?? []);
  const deals = lookup.contracts[company] ?? [];
  const held = new Map<Unit, number>(),
    loads = new Map<Unit, number>(),
    peers = new Map<Unit, Set<number>>();
  for (const d of deals) {
    if ((buy ? d.seller : d.buyer) !== company) continue;
    const required =
      d.sku === d.item
        ? d.selection
        : { kind: "product" as const, ref: { company: d.seller, sku: d.sku } };
    const eligible = views.filter((u) => {
      if (!u.ids.length || u.role !== role) return false;
      const t = u.task;
      if (d.owner === company || d.owner == null)
        return isTrade(t) && t.contractId === d.id;
      return isTrade(t)
        ? t.item === (buy ? d.sku : d.item) &&
            satisfiesSelection(t.selection, required)
        : u.inbound == null || u.inbound === d.item;
    });
    const u =
      eligible.find(
        (u) => !isTrade(u.task) || u.task.count - (held.get(u) ?? 0) >= d.count,
      ) ?? eligible[0];
    if (!u) continue;
    held.set(u, (held.get(u) ?? 0) + d.count);
    const team = ownerOf(u);
    loads.set(team, (loads.get(team) ?? 0) + loadPoints.contract);
    const list = peers.get(u) ?? new Set<number>();
    list.add(buy ? d.buyer : d.seller);
    peers.set(u, list);
  }
  for (const u of views) {
    if (u.role !== role) continue;
    const task = u.task ?? u.vacancy;
    const p = isTrade(task)
      ? (b!.inventory[task.item] ?? g.items[task.item])
      : undefined;
    if (buy && preparing(p)) continue;
    const item = isTrade(task)
      ? p?.own
        ? lookup.categories.get(p.category!)
        : task.item
      : u.inbound;
    const count = u.ids.filter((id) => {
      const profile = g.economy.profiles[id];
      return (
        profile?.employer === company && !profile.retired && !g.people[id].hired
      );
    }).length;
    if (item == null && !task && !u.vacancy && u.inbound == null) {
      // NPC counterpart() can use an unassigned, staffed desk.
      if (count) {
        idle++;
        candidates++;
        contractCandidates++;
        contractUnset++;
      }
      continue;
    }
    if (item !== category) continue;
    assigned++;
    if (!count) {
      vacant++;
      continue;
    }
    const owner = ownerOf(u);
    const budget = tradePoints(
      teamSkill(
        { ...g, units: b!.units, economy: { ...g.economy, groups: b!.groups } },
        owner,
      ),
    );
    points += budget;
    used += owner.managed ?? 0;
    staffed++;
    people += count;
    const t = u.task;
    const existing =
      isTrade(t) && t.contractId
        ? deals.find((d) => d.id === t.contractId)
        : undefined;
    const left = budget - (loads.get(owner) ?? 0);
    const room = isTrade(t) ? t.count - (held.get(u) ?? 0) : Infinity;
    const partners = peers.get(u);
    if (
      (isTrade(t) &&
        ((t.contractId && !existing) ||
          (selection && !satisfiesSelection(t.selection, selection)))) ||
      room <= 0 ||
      left < loadPoints.spot ||
      (partners &&
        partners.size >= 3 &&
        !partners.has(g.controlledId ?? g.companies.length))
    ) {
      locked++;
      continue;
    }
    candidates++;
    if (left < loadPoints.talk || (existing && existing.owner == null))
      continue;
    contractCandidates++;
    if (isTrade(t)) maxContractTarget = Math.max(maxContractTarget, room);
    else contractUnset++;
  }
  return {
    role,
    assigned,
    points,
    used,
    staffed,
    people,
    vacant,
    idle,
    locked,
    candidates,
    contractCandidates,
    contractUnset,
    maxContractTarget,
  };
}

// An unassigned desk has no configured quantity; that is not unlimited demand.
export function contractTargetLabel(s: ReturnType<typeof tradeStaffing>) {
  if (!s.contractCandidates) return "なし";
  const target = s.maxContractTarget ? String(s.maxContractTarget) : "未設定";
  return (
    target + (s.maxContractTarget && s.contractUnset ? "＋未設定あり" : "")
  );
}

export function contractAdviceQuantity(
  s: ReturnType<typeof tradeStaffing>,
  estimated: number,
) {
  return Math.max(0, Math.min(Math.floor(estimated), s.maxContractTarget));
}

export function staffingRecord(s: ReturnType<typeof tradeStaffing>) {
  const name = s.role === 2 ? "先方営業" : "先方調達";
  return `${name} ${s.staffed}/${s.assigned}組（${s.people}人・欠員${s.vacant}組）｜${s.candidates ? "新規取引候補" + s.candidates + "組" : "新規取引候補なし"}${s.idle ? "・待機" + s.idle + "組" : ""}${s.locked ? "・契約専任" + s.locked + "組" : ""}`;
}
export function offers(
  g: Game,
  item: number,
  buy: boolean,
  skill = 60,
  count = 10,
  margin = 20,
  selection?: ProductSelection,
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
    .map((company) => {
      const b = g.economy.firms[company].business!;
      const owner = g.controlledId ?? g.companies.length;
      const filters = (buy ? g.units : b.units).flatMap((u) =>
        u.task?.role === 3 ? (u.task.selections?.[id] ?? []) : [],
      );
      const route =
        filters.length ||
        b.units.some((u) => isTrade(u.task) && u.task.selection)
          ? matchRoute(
              buy ? firmState(g, company) : g,
              buy ? company : owner,
              id,
              buy ? undefined : item,
              selection,
              buy,
              firmState(g, company),
              filters,
            )
          : { selection, sku: undefined };
      return {
        company,
        category: id,
        name: g.companies[company].name,
        ...negotiate(
          g,
          {
            item,
            company,
            buy,
            count,
            margin,
            selection: route.selection,
            sourceSku: route.sku,
          },
          skill,
        ),
        frequency:
          lookup.regulars.get(
            customerKey(
              buy ? company : (g.controlledId ?? g.companies.length),
              buy ? (g.controlledId ?? g.companies.length) : company,
              id,
            ),
          )?.weeks ?? 0,
        contracted:
          lookup.contracts[company]
            ?.filter(
              (d) =>
                d.item === id &&
                (buy ? d.buyer : d.seller) ===
                  (g.controlledId ?? g.companies.length),
            )
            .reduce((n, d) => n + d.count, 0) ?? 0,
        staffing: tradeStaffing(
          g,
          id,
          company,
          buy,
          g.items[item].own
            ? {
                kind: "product",
                ref: {
                  company: g.controlledId ?? g.companies.length,
                  sku: item,
                },
              }
            : route.selection,
        ),
      };
    })
    .sort((a, b) =>
      buy
        ? Number(b.capacity > 0 && b.staffing.candidates > 0) -
            Number(a.capacity > 0 && a.staffing.candidates > 0) ||
          a.price - b.price
        : b.price - a.price ||
          Number(b.accepted) - Number(a.accepted) ||
          b.capacity - a.capacity,
    );
}

export function tradingRecord(o: ReturnType<typeof offers>[number]) {
  return `安定性${o.stability == null ? "実績不足" : o.stability + "%"}（13週中${o.sample}週）・契約履行${o.fulfillment == null ? "実績なし" : o.fulfillment + "%"}・品質${o.quality}・信用${o.credit}・自社取引${o.history}件 ｜ ${staffingRecord(o.staffing)}`;
}
