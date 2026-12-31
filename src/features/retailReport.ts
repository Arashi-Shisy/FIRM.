import type { Game, Unit } from "../engine/types";

type Actual = { qty: number; amount: number };
function sum(rows: Actual[]): Actual {
  return rows.reduce(
    (a, r) => ({ qty: a.qty + r.qty, amount: a.amount + r.amount }),
    { qty: 0, amount: 0 },
  );
}

// New saves use the actual settled inventory item, including zero sales.
// Older saves have no store ID in public listings; only use an exact,
// unambiguous match and never guess from a store's aggregate revenue.
export function retailReport(
  g: Game,
  u: Unit,
  category: number,
  target: number,
  specific: boolean,
) {
  const matches = (id: number) =>
    specific
      ? id === target
      : id === category || g.items[id]?.category === g.items[category]?.name;
  const task = u.task;
  if (task?.role !== 3 || g.week <= 1 || /^次週から/.test(u.status ?? ""))
    return {};
  const stored = u.retailSales;
  if (stored) {
    if (stored.week !== g.week - 1 || stored.store !== task.name) return {};
    const all = Object.entries(stored.items);
    const selected = all.filter(([id]) => matches(+id)).map(([, row]) => row);
    return {
      selected: selected.length ? sum(selected) : undefined,
      total: sum(all.map(([, row]) => row)),
    };
  }
  // A duplicate name cannot be disambiguated from the historical maker string.
  if (
    g.units.filter((v) => {
      const t = v.task ?? v.vacancy;
      return t?.role === 3 && t.name === task.name;
    }).length !== 1
  )
    return {};
  const maker = g.name + " / " + task.name;
  const rows = g.economy.markets.flatMap(
    (m) => m?.products?.filter((p) => p.maker === maker) ?? [],
  );
  const value = (p: (typeof rows)[number]) => ({
    qty: p.sold,
    amount: p.sold * p.price,
  });
  const total = sum(rows.map(value));
  const status = /^店頭売上 (\d+)万円$/.exec(u.status ?? "");
  if (!rows.length || !status || +status[1] !== total.amount) return {};
  const categoryRows =
    g.economy.markets[category]?.products?.filter((p) => p.maker === maker) ??
    [];
  const selected = specific
    ? task.list.includes(category)
      ? []
      : categoryRows.filter(
          (p) =>
            p.ref?.company === (g.controlledId ?? g.companies.length) &&
            p.ref?.sku === target,
        )
    : categoryRows;
  return {
    selected: selected.length ? sum(selected.map(value)) : undefined,
    total,
  };
}
