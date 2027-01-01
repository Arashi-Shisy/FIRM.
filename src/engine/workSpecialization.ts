import type { Game, Unit, Role, Item } from "./types";
import { isTrade } from "./types";
import { lines } from "./portfolio";
import {
  productCategory,
  specializes,
  type SpecializedRole,
} from "./productAffinity";
import { specializedAbility } from "./familiarity";

export type LegacyNeutral = Partial<Record<SpecializedRole, string[]>>;

/** Match category rather than SKU. Shared work uses one capacity for
 * one team: equal weight of distinct planned categories, not physical
 * item counts or the number of SKUs/partners. Per-route pricing can
 * specify the exact item separately.
 */
export function unitCategories(
  g: Game,
  u: Unit,
  item?: number | readonly number[] | Item,
  inventory?: Record<number, Item>,
): string[] {
  if (!specializes(u.role)) return [];
  if (item && typeof item === "object" && "name" in item)
    return [productCategory(item)];
  const t = u.task ?? u.vacancy;
  const ids =
    item != null
      ? typeof item === "number"
        ? [item]
        : [...item]
      : t?.role === 3
        ? t.list
        : isTrade(t)
          ? lines(t).map((x) => x.item)
          : t?.role === 5 && t.mode !== 0
            ? []
            : t?.item != null
              ? [t.item]
              : u.inbound != null
                ? [u.inbound]
                : [];
  return [
    ...new Set(
      ids.flatMap((i) => {
        const p = inventory?.[i] ?? g.items[i];
        return p ? [productCategory(p)] : [];
      }),
    ),
  ];
}
export function personProductAbility(
  g: Game,
  id: number,
  role: Role,
  categories: string[],
): number {
  const base = g.people[id].skills[role],
    p = g.economy.profiles[id];
  if (!categories.length || !specializes(role) || p.familiarity == null)
    return base;
  return (
    categories.reduce(
      (sum, key) =>
        sum +
        (p.legacyNeutral?.[role]?.includes(key)
          ? base
          : specializedAbility(base, p.familiarity, role, key)),
      0,
    ) / categories.length
  );
}

/**
 * Legacy ambiguity is not assigned a fictitious familiarity score. Preserve
 * the old unit capability for currently occupied categories. New assignments
 * use actual observed/related experience. Once snapshotted, never add more
 * exceptions through a transfer or reload. New-world and genuinely known
 * graduates never get this migration-only protection.
 */
export function migrateLegacyNeutral(g: Game) {
  if (
    !g.economy.profiles.some((p) => p.legacyCareer && p.legacyNeutral == null)
  )
    return;
  const existing = new Map<
    number,
    { role: SpecializedRole; categories: string[] }
  >();
  function collect(scope: Game) {
    for (const u of scope.units) {
      if (!specializes(u.role)) continue;
      const categories = unitCategories(scope, u);
      if (!categories.length) continue;
      for (const id of u.ids) existing.set(id, { role: u.role, categories });
    }
  }
  collect(g);
  for (const firm of g.economy.firms)
    if (firm.business) {
      const items = g.items.slice();
      for (const [id, p] of Object.entries(firm.business.inventory))
        items[+id] = p;
      collect({ ...g, items, units: firm.business.units });
    }
  for (const [id, p] of g.economy.profiles.entries()) {
    if (!p.legacyCareer || p.legacyNeutral != null) continue;
    const row = existing.get(id);
    p.legacyNeutral = row ? { [row.role]: row.categories } : {};
  }
}

/** Estimate direct familiarity from public career weeks. Missing legacy history remains unknown. */
export function observedCareerFamiliarity(g: Game, id: number, role: Role) {
  if (!specializes(role)) return undefined;
  const p = g.economy.profiles[id];
  const weeks = { ...p.productExperience?.[role] };
  for (const row of p.priorCareer ?? []) {
    if (row.role !== role || !row.category) continue;
    weeks[row.category] = (weeks[row.category] ?? 0) + row.effectiveWeeks;
  }
  // Legacy absent history is uncertain; do not reject applicants as
  // inexperienced solely because the save predates recording.
  if (p.legacyCareer && !Object.keys(weeks).length) return undefined;
  return Object.fromEntries(
    Object.entries(weeks).map(([key, n]) => [
      key,
      100 * (1 - 0.98 ** Math.max(0, n)),
    ]),
  );
}

/** A hiring/placement fit estimate, derived from the observed career, not
 * latent sense/growth or an omniscient estimate of their learning speed.
 * The caller decides whether the role's base ability is assessed or estimated. */
export function observedProductAbility(
  g: Game,
  id: number,
  role: Role,
  categories: string[],
  base = g.people[id].skills[role],
): number {
  if (!categories.length || !specializes(role)) return base;
  const direct = observedCareerFamiliarity(g, id, role);
  if (!direct) return base * 0.85;
  return (
    categories.reduce(
      (sum, key) =>
        sum + specializedAbility(base, { [role]: direct }, role, key),
      0,
    ) / categories.length
  );
}
export function companyUnitCategories(g: Game, company: number, unit: Unit) {
  return unitCategories(
    g,
    unit,
    undefined,
    g.economy.firms[company]?.business?.inventory,
  );
}
