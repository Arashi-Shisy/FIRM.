import { requirePlayableMoneyWorld } from "./money";
import { seeking } from "./recruitment";
import { ownershipGraph, votingRatio } from "./ownership";
import { A, carrying, liabilities } from "./accounting";
import { firmState } from "./business";
import { materials } from "./catalog";
import { live } from "./contracts";
import { facilityAllocation, keyFor } from "./facilities";
import { groupSnapshot } from "./groupManagement";
import { lines } from "./portfolio";
import type { Game, Unit } from "./types";

export type OrgKind = "division" | "department" | "unit" | "person";
export interface OrgNode {
  key: string;
  id: number;
  kind: OrgKind;
  name: string;
  parent?: string;
  role?: number;
  detail?: string;
  salary?: number;
}
export type OrgView = {
  company: number;
  name: string;
  nodes: OrgNode[];
  issues: string[];
};
export type ReorganizationDraft = {
  kind: "establish" | "absorb";
  source: number;
  name: string;
  capital: number;
  mode: "autonomous" | "direct";
  ceo?: number;
  externalCEO?: number;
  selected: string[];
  /** Only absorption: keep, dissolve, or merge into an existing compatible group. */
  placement: Record<string, "keep" | "dissolve" | string>;
};
const key = (company: number, kind: OrgKind, id: number) =>
  `${company}:${kind}:${id}`;

// Only the player's company or an intact wholly-owned chain is visible here.
// Actual legal/economic operations must re-check these permissions when executed.
export function reorganizationOptions(g: Game) {
  requirePlayableMoneyWorld(g);
  const { home, companies } = groupSnapshot(g);
  return {
    home,
    sources: companies.filter((c) => c.authority.mayDirect),
    absorptions: companies.filter(
      (c) =>
        c.id !== home &&
        c.authority.mayDirect &&
        c.parent != null &&
        c.directStake === 1,
    ),
  };
}
function corporateState(g: Game, company: number) {
  return company === g.companies.length ? g : firmState(g, company);
}
function buildOrganization(g: Game, company: number): OrgView {
  const s = corporateState(g, company),
    groups = s.economy.groups;
  const nodes: OrgNode[] = [],
    issues: string[] = [];
  const parents = new Map<string, string>(),
    seenPeople = new Set<number>();
  const staff = new Set(
    g.people.flatMap((p, i) => {
      const profile = g.economy.profiles[i];
      return (p.hired ? g.companies.length : profile?.employer) === company &&
        profile?.executive == null &&
        !profile?.retired
        ? [i]
        : [];
    }),
  );
  const groupKey = (id: number) =>
    key(company, groups[id]?.division ? "division" : "department", id);
  const unitKey = (id: number) => key(company, "unit", id);
  function parent(child: string, owner: string) {
    if (parents.has(child)) issues.push("所属先が重複しています：" + child);
    else parents.set(child, owner);
  }
  for (const [i, a] of groups.entries()) {
    for (const child of a.children) {
      if (
        a.division ? !groups[child] || groups[child].division : !s.units[child]
      ) {
        issues.push(a.name + "：配下の組織参照が不正");
        continue;
      }
      parent(a.division ? groupKey(child) : unitKey(child), groupKey(i));
    }
  }
  function person(id: number, owner?: string, detail?: string) {
    if (!staff.has(id)) {
      issues.push("所属外の人員参照：" + (g.people[id]?.name ?? id));
      return;
    }
    if (seenPeople.has(id)) {
      issues.push("人員の重複所属：" + g.people[id].name);
      return;
    }
    seenPeople.add(id);
    nodes.push({
      key: key(company, "person", id),
      id,
      kind: "person",
      name: g.people[id].name,
      parent: owner,
      salary: g.people[id].salary,
      detail,
    });
  }
  for (const [i, a] of groups.entries()) {
    const k = groupKey(i);
    nodes.push({
      key: k,
      id: i,
      kind: a.division ? "division" : "department",
      name: a.name,
      parent: parents.get(k),
    });
    if (a.manager != null) person(a.manager, k, "管理職");
  }
  for (const [i, u] of s.units.entries()) {
    const k = unitKey(i);
    nodes.push({
      key: k,
      id: i,
      kind: "unit",
      name: u.name,
      parent: parents.get(k),
      role: u.role,
      detail: (u.task ?? u.vacancy)?.label ?? "未割当",
    });
    for (const id of u.ids) person(id, k);
  }
  for (const id of staff)
    if (!seenPeople.has(id)) person(id, undefined, "未配置");
  return { company, name: s.name, nodes, issues: [...new Set(issues)] };
}
/** Authorized read-only projection. Company-local group/unit indices are namespaced. */
export function reorganizationOrganization(
  g: Game,
  company: number,
): OrgView | undefined {
  requirePlayableMoneyWorld(g);
  if (!reorganizationOptions(g).sources.some((c) => c.id === company))
    return undefined;
  return buildOrganization(g, company);
}
export function subtreeKeys(nodes: readonly OrgNode[], root: string) {
  const children = new Map<string, string[]>();
  for (const n of nodes)
    if (n.parent != null) {
      const a = children.get(n.parent) ?? [];
      a.push(n.key);
      children.set(n.parent, a);
    }
  const result = new Set<string>(),
    queue = [root];
  while (queue.length) {
    const k = queue.pop()!;
    if (result.has(k)) continue;
    result.add(k);
    queue.push(...(children.get(k) ?? []));
  }
  return [...result];
}
export function toggleSubtree(
  nodes: readonly OrgNode[],
  selected: readonly string[],
  root: string,
) {
  if (!nodes.some((n) => n.key === root)) return [...selected];
  const keys = subtreeKeys(nodes, root),
    next = new Set(selected);
  const remove = keys.every((k) => next.has(k));
  for (const k of keys) remove ? next.delete(k) : next.add(k);
  return [...next];
}
function totals(nodes: readonly OrgNode[]) {
  const people = nodes.filter((n) => n.kind === "person");
  return {
    people: people.length,
    units: nodes.filter((n) => n.kind === "unit").length,
    groups: nodes.filter(
      (n) => n.kind === "division" || n.kind === "department",
    ).length,
    wages: people.reduce((sum, n) => sum + (n.salary ?? 0), 0),
  };
}
export function reorganizationDependencies(
  s: Game,
  company: number,
  moved: Unit[],
  remaining: Unit[],
  all: boolean,
) {
  const items = new Set<number>(),
    kept = new Set<number>(),
    equipment = new Set<string>(),
    keptEquipment = new Set<string>();
  const contractIds = new Set<number>();
  function read(
    u: Unit,
    ids: Set<number>,
    facilities: Set<string>,
    collect: boolean,
  ) {
    const t = u.task ?? u.vacancy;
    if (!t) return;
    if (t.item != null) ids.add(t.item);
    if (t.role === 3) t.list.forEach((i) => ids.add(i));
    if (t.role === 0 && t.predecessor != null) ids.add(t.predecessor);
    for (const l of lines(t)) {
      ids.add(l.item);
      if (collect && l.contractId != null) contractIds.add(l.contractId);
    }
    const f = keyFor(s, t);
    if (f) facilities.add(f);
    // Production inputs are dependencies, not automatically transferred inventory.
    if (t.role === 1)
      for (const input of s.items[t.item] ? materials(s.items[t.item]) : [])
        ids.add(input.id);
  }
  moved.forEach((u) => read(u, items, equipment, true));
  remaining.forEach((u) => read(u, kept, keptEquipment, false));
  if (all) {
    s.items.forEach((p, id) => {
      if (p && (p.own || p.qty)) items.add(id);
    });
    for (const lot of s.book?.equipment ?? [])
      if (lot[2]) equipment.add(lot[2].key);
  }
  const products = [...items]
    .sort((a, b) => a - b)
    .flatMap((id) => {
      const p = s.items[id];
      return p
        ? [
            {
              id,
              name: p.name,
              own: !!p.own,
              qty: p.qty ?? 0,
              value: carrying(p, s.moneyUnit),
              shared: kept.has(id),
            },
          ]
        : [];
    });
  const allocation = facilityAllocation(s);
  const follows = new Set(
    moved.flatMap((u) => allocation.assigned.get(u) ?? []),
  );
  const stays = new Set(
    remaining.flatMap((u) => allocation.assigned.get(u) ?? []),
  );
  const facilities = [...equipment].sort().map((name) => {
    const lots = (s.book?.equipment ?? []).flatMap((l, index) =>
      l[2]?.key === name && (all || !stays.has(index))
        ? [
            {
              index,
              dedicated: follows.has(index),
              value: l[0],
              capacity: l[2].capacity,
            },
          ]
        : [],
    );
    return {
      name,
      lots,
      value: lots.reduce((n, l) => n + l.value, 0),
      capacity: lots.reduce((n, l) => n + l.capacity, 0),
      shared: keptEquipment.has(name),
    };
  });
  const contracts = s.economy.contracts
    .filter(
      (c) =>
        live(c) &&
        (c.buyer === company || c.seller === company) &&
        (all ||
          contractIds.has(c.id) ||
          (c.seller === company
            ? items.has(c.sku) || items.has(c.item)
            : items.has(c.item))),
    )
    .map((c) => ({
      id: c.id,
      item: c.item,
      sku: c.sku,
      name:
        s.items[c.seller === company ? c.sku : c.item]?.name ??
        s.items[c.item]?.name ??
        "品目不明",
      partner: c.buyer === company ? c.seller : c.buyer,
      status: c.status,
      count: c.count,
      shared: !all && !contractIds.has(c.id),
    }));
  return {
    products,
    facilities,
    contracts,
    untypedEquipment: (s.book?.equipment ?? []).some((l) => !l[2]),
  };
}

/** Validate and project only. No dispatch, book posting, NPC re-employment,
 * ID allocation, or saved-state mutation. The executor will revalidate fresh IDs. */
export function previewReorganization(g: Game, draft: ReorganizationDraft) {
  requirePlayableMoneyWorld(g);
  return project(g, draft);
}
// The autonomous path can only project an absorption by the immediate owner.
export function npcAbsorption(
  g: Game,
  draft: ReorganizationDraft,
  parent: number,
) {
  requirePlayableMoneyWorld(g);
  const stocks = g.economy.exchange!;
  if (
    draft.kind !== "absorb" ||
    !g.economy.firms[parent] ||
    !g.economy.firms[draft.source] ||
    g.economy.firms[parent].book.failed != null ||
    g.economy.firms[draft.source].book.failed != null ||
    ownershipGraph(stocks).parent.get(draft.source) !== parent ||
    votingRatio(stocks[draft.source], parent) !== 1
  )
    return;
  return project(g, draft, parent);
}
function project(g: Game, draft: ReorganizationDraft, parent?: number) {
  const options =
    parent == null
      ? reorganizationOptions(g)
      : {
          sources: [{ id: draft.source }],
          absorptions: [{ id: draft.source, parent }],
        };
  const sourceInfo = options.sources.find((c) => c.id === draft.source);
  const absorbing = draft.kind === "absorb";
  const eligible = options.absorptions.find((c) => c.id === draft.source);
  if (!sourceInfo || (absorbing && !eligible)) return undefined;
  const source = buildOrganization(g, draft.source);
  const destination = absorbing
    ? buildOrganization(g, eligible!.parent!)
    : undefined;
  const s = corporateState(g, draft.source);
  const issues = [...source.issues, ...(destination?.issues ?? [])],
    warnings: string[] = [];
  const valid = new Set(source.nodes.map((n) => n.key));
  const picked = absorbing
    ? valid
    : new Set(draft.selected.filter((k) => valid.has(k)));
  if (!absorbing && draft.selected.some((k) => !valid.has(k)))
    issues.push("移管対象が変更されています。選択し直してください。");
  if (!absorbing) {
    const name = draft.name.trim();
    if (!name) issues.push("新会社名を入力してください");
    else if (name === g.name || g.companies.some((c) => c.name === name))
      issues.push("同名企業が存在します");
    if (
      !Number.isSafeInteger(draft.capital) ||
      draft.capital <= 0 ||
      draft.capital > s.cash
    )
      issues.push("資本金は現預金以内の正の整数（万円）で指定してください");
    if (
      draft.ceo != null &&
      !source.nodes.some(
        (n) => n.kind === "person" && n.id === draft.ceo && picked.has(n.key),
      )
    )
      issues.push("CEO候補は移管対象の人員から選択してください");
    if (
      draft.externalCEO != null &&
      (draft.ceo != null ||
        !Number.isInteger(draft.externalCEO) ||
        !seeking(g, draft.externalCEO))
    )
      issues.push("社外候補の所属を確認してください");
    if (draft.ceo == null && draft.externalCEO == null)
      warnings.push("CEOは設立時に選任。既存会社のCEOは自動移管しません。");
  } else
    warnings.push(
      "吸収会社のCEOは維持。消滅会社CEOの処遇と子会社・出資の承継は実行時に決定。",
    );
  const byKey = new Map(source.nodes.map((n) => [n.key, n]));
  const destByKey = new Map(destination?.nodes.map((n) => [n.key, n]) ?? []);
  const moved = source.nodes.filter((n) => picked.has(n.key));
  const left = source.nodes
    .filter((n) => !picked.has(n.key))
    .map((n) => {
      const parent = n.parent && !picked.has(n.parent) ? n.parent : undefined;
      return {
        ...n,
        parent,
        detail: n.kind === "person" && !parent ? "未配置" : n.detail,
      };
    });
  const receiving: OrgNode[] = (destination?.nodes ?? []).map((n) => ({
    ...n,
  }));
  const placement = new Map<string, string | undefined>();
  for (const n of moved) {
    if (n.kind === "person") continue;
    const rule = absorbing ? (draft.placement[n.key] ?? "keep") : "keep";
    if (rule === "keep") placement.set(n.key, n.key);
    else if (rule === "dissolve") placement.set(n.key, undefined);
    else {
      const dest = destByKey.get(rule);
      if (!dest || dest.kind !== n.kind || n.kind === "unit") {
        issues.push(n.name + "：統合先が不正です");
        placement.set(n.key, n.key);
      } else placement.set(n.key, dest.key);
    }
  }
  function targetParent(n: OrgNode): string | undefined {
    // A manager cannot silently become a second manager in an existing or
    // dissolved department. People moved without their parent become unassigned.
    const p = n.parent && byKey.get(n.parent);
    if (!p || !picked.has(p.key)) return undefined;
    const target = placement.get(p.key);
    if (n.kind === "person" && target !== p.key) return undefined;
    if (n.kind === "unit" && p.kind !== "department") return undefined;
    return target;
  }
  for (const n of moved) {
    if (n.kind !== "person" && placement.get(n.key) !== n.key) continue;
    const ceo = !absorbing && n.kind === "person" && n.id === draft.ceo;
    const parent = ceo ? undefined : targetParent(n);
    receiving.push({
      ...n,
      parent,
      detail: ceo
        ? "CEO候補"
        : n.kind === "person" && !parent
          ? "未配置"
          : n.detail,
    });
  }
  const movedUnits = moved
    .filter((n) => n.kind === "unit")
    .map((n) => s.units[n.id]);
  const remainingUnits = left
    .filter((n) => n.kind === "unit")
    .map((n) => s.units[n.id]);
  const staffByParent = new Map<string, OrgNode[]>();
  for (const p of source.nodes)
    if (p.kind === "person" && p.parent) {
      const staff = staffByParent.get(p.parent) ?? [];
      staff.push(p);
      staffByParent.set(p.parent, staff);
    }
  for (const n of source.nodes.filter((n) => n.kind === "unit")) {
    const persons = staffByParent.get(n.key) ?? [];
    if (!persons.length) continue;
    const count = persons.filter((p) => picked.has(p.key)).length;
    if (picked.has(n.key) && count < persons.length)
      warnings.push(n.name + "：移管後の人員不足に注意");
    if (!picked.has(n.key) && count > 0)
      warnings.push(n.name + "：元会社側の人員補充を確認");
    if (
      !absorbing &&
      draft.ceo != null &&
      persons.some((p) => p.id === draft.ceo && picked.has(p.key))
    )
      warnings.push(n.name + "：CEO候補選任後のユニット人員を確認");
  }
  for (const n of source.nodes.filter(
    (n) => n.kind === "department" || n.kind === "division",
  )) {
    const manager = staffByParent
      .get(n.key)
      ?.find((p) => p.detail === "管理職");
    if (
      manager &&
      (picked.has(manager.key) !== picked.has(n.key) ||
        manager.id === draft.ceo)
    )
      warnings.push(n.name + "：管理職の再配置を確認");
  }
  const names = new Set(
    destination?.nodes.filter((n) => n.kind !== "person").map((n) => n.name) ??
      [],
  );
  if (
    absorbing &&
    receiving.some(
      (n) => !destByKey.has(n.key) && n.kind !== "person" && names.has(n.name),
    )
  )
    warnings.push(
      "同名組織があります。実行時に名称・参照IDを調整してください。",
    );
  const dependenciesView = reorganizationDependencies(
    s,
    draft.source,
    movedUnits,
    remainingUnits,
    absorbing,
  );
  if (
    dependenciesView.products.some((p) => p.shared) ||
    dependenciesView.facilities.some((p) => p.shared)
  )
    warnings.push(
      "両社で使う製品・設備があります。重複移管せず、配分や内部取引を指定してください。",
    );
  if (dependenciesView.facilities.some((p) => !p.lots.length))
    warnings.push("必要設備の保有を確認できないユニットがあります。");
  if (dependenciesView.untypedEquipment)
    warnings.push("用途不明の設備簿価があります。実行時に個別確認が必要です。");
  if (dependenciesView.contracts.length)
    warnings.push("契約の相手方・承継可否・残存債権債務は実行時に確認。");
  return {
    source,
    destination,
    issues: [...new Set(issues)],
    warnings: [...new Set(warnings)],
    left: { ...source, nodes: left },
    right: {
      company: destination?.company,
      name: destination?.name ?? (draft.name.trim() || "新会社"),
      nodes: receiving,
    },
    moved: totals(moved),
    remaining: totals(left),
    receiving: totals(receiving),
    cash: s.cash,
    capital: absorbing ? 0 : draft.capital,
    capitalAfter: absorbing ? undefined : s.cash - draft.capital,
    book:
      absorbing && s.book
        ? {
            cash: s.book.balance[A.Cash],
            inventory: s.book.balance[A.Inventory],
            plant: s.book.balance[A.Plant],
            liabilities: liabilities(s.book.balance),
            securities: s.book.balance[A.Securities],
          }
        : undefined,
    dependencies: dependenciesView,
  };
}
