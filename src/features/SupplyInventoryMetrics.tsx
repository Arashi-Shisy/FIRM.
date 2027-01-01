import { inputIds, inputQty, type Game } from "../engine";
import type { Plan } from "../engine/planning";

/** Category stock includes its own SKUs; planned purchases for a category
 * are not attributed to a specific SKU. All figures use the current plan. */
export function inventoryMetrics(g: Game, plan: Plan, id: number) {
  const ids = new Set(inputIds(g, id));
  const sum = (map: Map<number, number>) =>
    [...ids].reduce((n, k) => n + (map.get(k) ?? 0), 0);
  const targets = new Map<number, number>();
  for (const u of g.units) {
    const t = u.task;
    if (t?.role !== 1 || !ids.has(t.item)) continue;
    const target =
      plan.targets?.get(t.item) ??
      t.stock ??
      2 * (plan.capacity.get(t.item) ?? 0);
    targets.set(t.item, Math.max(targets.get(t.item) ?? 0, target));
  }
  const production = sum(plan.planned),
    procurement = sum(plan.buys) + sum(plan.orders);
  return {
    stock: inputQty(g, id),
    production,
    procurement,
    productionTarget: targets.size ? sum(targets) : undefined,
    safetyTarget: [...ids].some((k) => plan.safety.has(k))
      ? sum(plan.safety)
      : undefined,
  };
}

export function SupplyInventoryMetrics({
  g,
  plan,
  id,
  risk = false,
}: {
  g: Game;
  plan: Plan;
  id: number;
  risk?: boolean;
}) {
  const m = inventoryMetrics(g, plan, id);
  const format = (n: number) => n.toLocaleString("ja-JP");
  const hasBoth = m.productionTarget != null && m.safetyTarget != null;
  const target = m.productionTarget ?? m.safetyTarget;
  return (
    <div className="chainInventoryMetrics" aria-label="在庫・次週計画">
      <div data-metric="stock" className={risk ? "warn" : undefined}>
        <small>実在庫（個）</small>
        <b>{format(m.stock)}</b>
      </div>
      <div
        data-metric="incoming"
        title="人員・設備・契約・資金等から見積もった次週の入庫予定。実際の入荷・生産を保証しない。"
      >
        <small>生産/調達予定（個）</small>
        <b>{format(m.production + m.procurement)}</b>
        <small className="chainInventoryDetail">
          <span>生産 {format(m.production)}</span>
          <span>調達 {format(m.procurement)}</span>
        </small>
      </div>
      <div
        data-metric="target"
        title="生産の全社在庫目標と調達の安全在庫目標は別々に表示。"
      >
        <small>在庫目標（個）</small>
        {hasBoth ? (
          <>
            <b>生産 {format(m.productionTarget!)}</b>
            <b>安全 {format(m.safetyTarget!)}</b>
          </>
        ) : (
          <>
            <b>{target == null ? "未設定" : format(target)}</b>
            {target != null && (
              <small>{m.productionTarget != null ? "生産" : "安全在庫"}</small>
            )}
          </>
        )}
      </div>
    </div>
  );
}
