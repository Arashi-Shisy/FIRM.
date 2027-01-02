/** Quantities are weekly; all money is in 万円. These are estimates, not sales. */
export function growthOpportunity(
  average: number,
  favorable: boolean,
  base: number,
): number {
  return Math.max(
    0,
    Math.min(999 - base, Math.ceil(average * (favorable ? 0.5 : 0.25))),
  );
}

/** Quarterly review of one direction. Use the fourth strongest week so a
 * single order cannot justify a permanent target or a new desk. */
export function reviewTradeTargets(
  rows: { count: number; contractId?: number }[],
  weeks: {
    sold: number;
    retail: number;
    stock: number;
    gross: number;
    need: number;
    bought: number;
    slots: number;
    capacity: number;
    made: number;
    funds: number;
    due: number;
  }[],
  buy: boolean,
  spare: number,
  price: number,
  committed: number,
) {
  if (!rows.length || weeks.length < 4) return;
  const current = rows.reduce((n, r) => n + r.count, 0);
  const frequent = (fn: (w: (typeof weeks)[number]) => number) =>
    weeks.map(fn).sort((a, b) => b - a)[3];
  const sold = frequent((w) =>
    buy ? w.sold : Math.max(w.due, w.sold - w.retail),
  );
  const needed = frequent((w) => w.need);
  const capacity = frequent((w) =>
    buy ? w.slots : Math.max(0, w.capacity + w.bought - w.retail),
  );
  const inputs = buy && !capacity && needed > 0;
  const strained = weeks.filter((w) => w.funds).length >= 3 || spare <= 0;
  const excess =
    weeks.filter((w) => w.stock > 2 * Math.max(1, w.sold, buy ? w.need : 0))
      .length >= 4;
  const margin = weeks.reduce((n, w) => n + w.gross, 0);
  const shortage =
    weeks.filter((w) =>
      buy ? w.stock <= 1 && w.need > w.bought : w.sold - w.retail >= current,
    ).length >= 4;
  let goal = current;
  if (strained || excess || (!inputs && margin < 0)) {
    goal = Math.max(
      committed,
      inputs ? needed : sold,
      Math.ceil(current * 0.75),
    );
    let cut = current - goal;
    for (const r of rows) {
      if (cut <= 0) break;
      if (r.contractId) continue;
      const n = Math.min(cut, r.count - 1);
      r.count -= n;
      cut -= n;
    }
  } else if (shortage && (inputs || (sold > 0 && margin > 0))) {
    goal = Math.min(
      999,
      inputs ? needed : capacity,
      inputs ? needed : Math.ceil(sold * 1.5),
      current + Math.floor(spare / (2 * Math.max(1, price))),
    );
    increaseTradeTargets(rows, goal);
  }
}

interface ExpansionInput {
  requested: number;
  // Capacity of one additional staffed unit (0 if no staffing change).
  staffCapacity: number;
  existingTeams: number;
  wage: number;
  reserve: number;
  spare: number;
  unitMargin: number;
  unitCost: number;
  equipment?: {
    existing: number;
    free: number;
    maxCapacity: number;
    capacity: number;
    cost: number;
    fee: number;
    life: number;
  };
}
export interface ExpansionPlan {
  quantity: number;
  hires: number;
  packages: number;
  fixed: number;
  investment: number;
}

// Stage each investment by the actual operation's size. A single staffed line
// may add one line, eight staffed lines may add two. With assets but no staff
// addition, grow by at most one quarter of already-installed packages.
// No investment can be justified using throughput that the planned resources
// cannot support. Try smaller feasible batches instead of abandoning growth.
export function planExpansion(x: ExpansionInput): ExpansionPlan | undefined {
  const e = x.equipment;
  const hire = x.staffCapacity > 0;
  const maxHires = hire ? Math.max(1, Math.ceil(x.existingTeams / 4)) : 0;
  const maxPackages = e
    ? Math.max(
        0,
        Math.min(
          Math.max(1, Math.ceil(e.existing / e.capacity / 4)),
          Math.floor((e.maxCapacity - e.existing) / e.capacity),
        ),
      )
    : 0;
  // For an equipment-only expansion, the existing free capacity is not new
  // capacity. When staffing is expanded, usable spare equipment can help.
  const free = e && hire ? Math.max(0, e.free) : 0;
  if (e && !maxPackages && !free) return;
  const max = Math.floor(
    Math.min(
      Math.ceil(x.requested),
      hire ? maxHires * x.staffCapacity : Infinity,
      e ? free + maxPackages * e.capacity : Infinity,
    ),
  );
  if (!Number.isSafeInteger(max) || max < 1 || x.unitMargin <= 0) return;
  function estimate(quantity: number) {
    const hires = hire ? Math.ceil(quantity / x.staffCapacity) : 0;
    const packages = e
      ? Math.ceil(Math.max(0, quantity - free) / e.capacity)
      : 0;
    const fixed =
      hires * x.wage + (e ? packages * (e.fee + e.cost / e.life) : 0);
    const investment =
      (e ? packages * e.cost : 0) +
      fixed * x.reserve +
      x.unitCost * quantity * 2;
    return { quantity, hires, packages, fixed, investment };
  }
  let best = estimate(max);
  // Only the budget predicate is monotone. Profit may fall at either
  // staffing or equipment boundaries, so never binary-search the margin.
  if (best.investment > x.spare) {
    let low = 0,
      high = max;
    while (high - low > 1) {
      const mid = low + Math.floor((high - low) / 2);
      const candidate = estimate(mid);
      if (candidate.investment <= x.spare) {
        low = mid;
        best = candidate;
      } else high = mid;
    }
    if (!low) return;
  }
  while (best.quantity > 0) {
    if (x.unitMargin * best.quantity > best.fixed && best.investment <= x.spare)
      return best;
    const staffStep = best.hires ? (best.hires - 1) * x.staffCapacity : 0;
    const plantStep =
      e && best.packages ? free + (best.packages - 1) * e.capacity : 0;
    const next = Math.min(
      best.quantity - 1,
      Math.floor(Math.max(staffStep, plantStep)),
    );
    if (next <= 0) return;
    best = estimate(next);
  }
}

/** Grow the total of one direction without cloning the full target into each line. */
export function increaseTradeTargets<
  T extends { count: number; contractId?: number },
>(lines: T[], target: number) {
  let remaining = Math.max(
    0,
    Math.ceil(target) - lines.reduce((n, t) => n + t.count, 0),
  );
  const spot = lines.filter((t) => !t.contractId && t.count < 999);
  for (let i = 0; i < spot.length && remaining; i++) {
    const t = spot[i];
    const additional = Math.min(
      999 - t.count,
      Math.ceil(remaining / (spot.length - i)),
    );
    t.count += additional;
    remaining -= additional;
  }
}
