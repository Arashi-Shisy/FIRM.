import {
  isProductBrief,
  productBriefLimits,
  type ProductBrief,
} from "../engine/productBrief";
import { samePlanningScope, type PlanningScope } from "../engine/planningRoom";
type Store = Pick<Storage, "getItem" | "setItem">;
export function briefStorageKey(owner: string, scope: PlanningScope) {
  return (
    "firm-product-brief:v1:" +
    JSON.stringify([owner, scope.world, scope.company])
  );
}
export function loadProductBriefs(
  owner: string,
  scope: PlanningScope,
  store: Store = localStorage,
): { briefs: ProductBrief[]; warning?: string } {
  try {
    const raw = store.getItem(briefStorageKey(owner, scope));
    if (!raw) return { briefs: [] };
    if (raw.length > productBriefLimits.storageChars) throw Error("容量超過");
    const json: unknown = JSON.parse(raw);
    if (!Array.isArray(json) || json.length > productBriefLimits.count)
      throw Error("形式不正");
    const seen = new Set<string>();
    const briefs = json.filter((p): p is ProductBrief => {
      if (
        !isProductBrief(p) ||
        !samePlanningScope(p.scope, scope) ||
        seen.has(p.id)
      )
        return false;
      seen.add(p.id);
      return true;
    });
    return {
      briefs,
      warning:
        briefs.length !== json.length
          ? "一部の商品企画書を読み込めませんでした。"
          : undefined,
    };
  } catch {
    return { briefs: [], warning: "商品企画書を読み込めませんでした。" };
  }
}
export function saveProductBriefs(
  owner: string,
  scope: PlanningScope,
  briefs: ProductBrief[],
  store: Store = localStorage,
) {
  if (
    briefs.length > productBriefLimits.count ||
    new Set(briefs.map((p) => p.id)).size !== briefs.length ||
    briefs.some((p) => !isProductBrief(p) || !samePlanningScope(p.scope, scope))
  )
    throw Error("企画書の形式・対象・保存件数を確認してください");
  const json = JSON.stringify(briefs);
  if (json.length > productBriefLimits.storageChars)
    throw Error("企画書の保存容量を超えています");
  try {
    store.setItem(briefStorageKey(owner, scope), json);
  } catch {
    throw Error("端末に企画書を保存できませんでした");
  }
}
