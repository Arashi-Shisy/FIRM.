import { launchCategory } from "./launchPlanning";
import type { Item } from "./types";

/** No changes to prehistory, existing products, or cash-constrained new entrants. */
export function shouldStageNPCLaunch(
  category: Item,
  beforeFounding: boolean,
  cashHeadroom: number,
  weeklyFixed: number,
) {
  return (
    !beforeFounding &&
    !category.mat &&
    launchCategory(category).sensitivity >= 0.55 &&
    cashHeadroom >= Math.max(100, 2 * weeklyFixed)
  );
}

/**
 * Readiness is derived by the caller from real staffed lines, facilities,
 * material supply, assigned distribution and the existing cash reserve.
 * Estimates are not orders or guarantees. No state, money or stock is created.
 */
export interface LaunchReadiness {
  salesCapacity: number;
  producible: number;
  cashHeadroom: number;
  weeklyFixed: number;
  openingCost: number;
}
export type NPCLaunchDecision =
  | { action: "wait" }
  | { action: "blocked"; reason: "販路不足" | "供給不足" }
  | {
      action: "schedule";
      week: number;
      announce: boolean;
      stockTarget: number;
    };

export function npcLaunchDecision(
  product: Item,
  week: number,
  readiness: LaunchReadiness,
): NPCLaunchDecision {
  const plan = product.life?.launch;
  if (
    !product.own ||
    !plan ||
    product.launched != null ||
    product.life?.salesEnd != null ||
    product.life?.productionEnd != null ||
    plan.scheduled != null
  )
    return { action: "wait" };

  const age = Math.max(0, week - plan.completed);
  const stock = Math.max(0, product.qty ?? 0);
  const sales = Math.max(0, Math.floor(readiness.salesCapacity));
  const production = Math.max(0, Math.floor(readiness.producible));
  if (!sales || (!stock && !production))
    return age < 4
      ? { action: "wait" }
      : { action: "blocked", reason: !sales ? "販路不足" : "供給不足" };

  const category = launchCategory(product);
  const target = Math.max(
    1,
    Math.min(sales, stock + production * category.weeks),
  );
  const tight =
    readiness.cashHeadroom <
    Math.max(0, readiness.openingCost) + Math.max(0, readiness.weeklyFixed);
  const announce =
    plan.announced == null && category.sensitivity >= 0.55 && !tight;
  // A viable but cash-constrained product should start earning rather than
  // accumulating buffers. An announced product is never announced again.
  if (stock >= target || tight || age >= 4)
    return {
      action: "schedule",
      week: week + 1,
      announce,
      stockTarget: target,
    };
  if (announce && age < 3 && stock + production >= target)
    return {
      action: "schedule",
      week: week + 2,
      announce,
      stockTarget: target,
    };
  return { action: "wait" };
}
