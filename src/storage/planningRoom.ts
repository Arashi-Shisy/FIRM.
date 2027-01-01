import {
  isPlanningScenario,
  planningLimits,
  samePlanningScope,
  type PlanningScenario,
  type PlanningScope,
} from "../engine/planningRoom";

type Store = Pick<Storage, "getItem" | "setItem">;

// Separate local namespace: existing game restore/save migration only considers
// "firm:". No automatic week-end cloud sync or game slot operations.
export function planningStorageKey(owner: string, scope: PlanningScope) {
  return "firm-plan:v1:" + JSON.stringify([owner, scope.world, scope.company]);
}
export function loadPlanningScenarios(
  owner: string,
  scope: PlanningScope,
  store: Store = localStorage,
): { scenarios: PlanningScenario[]; warning?: string } {
  try {
    const raw = store.getItem(planningStorageKey(owner, scope));
    if (!raw) return { scenarios: [] };
    if (raw.length > planningLimits.storageChars) throw Error("容量超過");
    const json: unknown = JSON.parse(raw);
    if (!Array.isArray(json) || json.length > planningLimits.scenarios)
      throw Error("案データ形式");
    const seen = new Set<string>();
    const scenarios = json.filter(
      (candidate): candidate is PlanningScenario => {
        if (
          !isPlanningScenario(candidate) ||
          !samePlanningScope(candidate.scope, scope) ||
          seen.has(candidate.id)
        )
          return false;
        seen.add(candidate.id);
        return true;
      },
    );
    return {
      scenarios,
      warning:
        scenarios.length !== json.length
          ? "一部の計画案を読み込めませんでした。"
          : undefined,
    };
  } catch {
    return { scenarios: [], warning: "端末の計画案を読み込めませんでした。" };
  }
}
export function savePlanningScenarios(
  owner: string,
  scope: PlanningScope,
  scenarios: PlanningScenario[],
  store: Store = localStorage,
) {
  if (
    scenarios.length > planningLimits.scenarios ||
    scenarios.some(
      (s) => !isPlanningScenario(s) || !samePlanningScope(s.scope, scope),
    ) ||
    new Set(scenarios.map((s) => s.id)).size !== scenarios.length
  )
    throw Error("計画案の形式・対象または保存件数を確認してください");
  const json = JSON.stringify(scenarios);
  if (json.length > planningLimits.storageChars)
    throw Error("計画案の保存容量を超えています");
  try {
    store.setItem(planningStorageKey(owner, scope), json);
  } catch {
    throw Error("端末に計画案を保存できませんでした");
  }
}
