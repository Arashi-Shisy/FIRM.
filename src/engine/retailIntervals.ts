interface Row {
  category: string;
  cost: number;
  limit: number;
  count: number;
  used: number;
}

// Equal allocation up to each finite cap. For the SKU pass a remaining
// fraction of a round goes to the earliest unsaturated rows in input order.
function level(budget: number, caps: number[]) {
  caps.sort((a, b) => a - b);
  for (const [i, cap] of caps.entries()) {
    const share = Math.floor(budget / (caps.length - i));
    if (cap > share) return share;
    budget -= cap;
  }
  return Infinity;
}

// The least-work scheduler serves categories at work totals 0,cost,2*cost...
// At every common multiple of all costs each nonempty category has consumed
// exactly the same number of ticks. Process only these complete intervals.
// The original scheduler handles partial intervals, including skipped expensive
// choices and order changes after an early SKU runs out.
export function allocateCompleteIntervals(
  rows: Row[],
  budget: number,
  work: Map<string, number>,
) {
  const interval = 96;
  const groups = new Map<string, { rows: Row[]; cap: number }>();
  for (const row of rows) {
    if (interval % row.cost !== 0) return budget;
    let group = groups.get(row.category);
    if (!group) {
      group = { rows: [], cap: 0 };
      groups.set(row.category, group);
    }
    group.rows.push(row);
    group.cap += row.limit * row.cost;
  }
  const share = level(
    budget,
    Array.from(groups.values(), (g) => g.cap),
  );
  const threshold = Math.floor(share / interval) * interval;
  for (const [category, group] of groups) {
    const ticks = Math.min(group.cap, threshold);
    if (!ticks) continue;
    let remaining = ticks / group.rows[0].cost;
    const perSku = level(
      remaining,
      group.rows.map((r) => r.limit),
    );
    for (const row of group.rows) {
      row.count = Math.min(perSku, row.limit);
      remaining -= row.count;
    }
    for (const row of group.rows) {
      if (remaining && row.count < row.limit) {
        row.count++;
        remaining--;
      }
      row.used = row.count * row.cost;
    }
    budget -= ticks;
    work.set(category, ticks);
  }
  return budget;
}
