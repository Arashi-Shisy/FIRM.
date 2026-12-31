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
  const max = Math.min(
    999,
    Math.ceil(x.requested),
    hire ? maxHires * x.staffCapacity : Infinity,
    e ? free + maxPackages * e.capacity : Infinity,
  );
  for (let quantity = Math.floor(max); quantity > 0; quantity--) {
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
    if (x.unitMargin * quantity > fixed && investment <= x.spare)
      return { quantity, hires, packages, fixed, investment };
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
