import type { Role } from "./types";
import {
  productAffinity,
  specializes,
  type SpecializedRole,
} from "./productAffinity";

/** Sparse direct experience only; no derived affinity values are persisted.
 * Optional on a profile until a later migration/learning stage.
 */
export type Familiarity = Partial<
  Record<SpecializedRole, Record<string, number>>
>;
const bounded = (value: number) =>
  Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;

/** Use a directly acquired score plus a fraction of its remaining gap
 * from the strongest related category. Multiple related experiences
 * cannot be stacked, and derived scores never become direct experience.
 */
export function effectiveFamiliarity(
  experience: Familiarity | undefined,
  role: Role,
  category: string,
): number {
  if (!specializes(role) || !category) return 0;
  const direct = experience?.[role];
  const own = bounded(direct?.[category] ?? 0);
  if (own === 100 || !direct) return own;
  let related = 0;
  for (const [source, value] of Object.entries(direct)) {
    if (source === category) continue;
    related = Math.max(
      related,
      (bounded(value) * productAffinity(role, source, category)) / 100,
    );
  }
  return own + ((100 - own) * related) / 100;
}

/** Neutral for non-product work. Apply per person, before team aggregation. */
export function specializedAbility(
  base: number,
  experience: Familiarity | undefined,
  role: Role,
  category?: string,
): number {
  if (!category || !specializes(role)) return base;
  return (
    (base * (70 + 0.3 * effectiveFamiliarity(experience, role, category))) / 100
  );
}

/** A standard effective work week closes 2% of the remaining knowledge gap.
 * Fractional exposure is composable, so mixed assignments cannot multiply learning.
 * Caller supplies observed productive exposure and bounded individual learning rate.
 */
export function learnFamiliarity(
  before: Familiarity | undefined,
  role: Role,
  category: string,
  exposure: number,
  learningMultiplier = 1,
): Familiarity {
  const current = before ?? {};
  if (
    !specializes(role) ||
    !category ||
    !Number.isFinite(exposure) ||
    !Number.isFinite(learningMultiplier) ||
    exposure <= 0 ||
    learningMultiplier <= 0
  )
    return current;
  const direct = current[role] ?? {};
  const own = bounded(direct[category] ?? 0);
  const rate = Math.min(0.08, 0.02 * learningMultiplier);
  const next = 100 - (100 - own) * (1 - rate) ** Math.min(1, exposure);
  return { ...current, [role]: { ...direct, [category]: next } };
}
