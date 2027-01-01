import type { Game, Item } from "./types";
import { allocateRetail } from "./retailCoefficients";
import { inputQty } from "./catalog";
import { stockSlices } from "./inventoryLots";
import { satisfiesSelection, type ProductSelection } from "./productSelection";
import type { Contract } from "./contracts";

export function shopUnits(
  items: Item[],
  list: number[],
  points: number,
  available?: (id: number) => number,
) {
  const rows = [...new Set(list)].map((id) => ({
    key: String(id),
    item: items[id],
    available: available?.(id),
  }));
  return new Map(
    [...allocateRetail(points, rows).units].map(([key, n]) => [Number(key), n]),
  );
}

type Need = { count: number; filters: ProductSelection[] };
export type Assortment = Map<number, Need[]>;
type Supply = { count: number; selection?: ProductSelection };

// Match disjoint quantities, rerouting an earlier OR match if another shop needs
// that particular product. Unrestricted uses consume whatever is left.
function missing(needs: Need[], stock: Supply[]) {
  const matched = stock.map(() => needs.map(() => 0));
  const free = stock.map((s) => s.count);
  function fill(i: number, limit: number, seen: Set<number>): number {
    let left = limit;
    for (const [j, s] of stock.entries()) {
      if (
        !left ||
        seen.has(j) ||
        !needs[i].filters.some((f) => satisfiesSelection(f, s.selection))
      )
        continue;
      seen.add(j);
      for (let k = 0; k < needs.length && free[j] < left; k++) {
        const n = matched[j][k];
        if (k === i || !n) continue;
        const moved = fill(k, Math.min(n, left - free[j]), new Set(seen));
        matched[j][k] -= moved;
        free[j] += moved;
      }
      const used = Math.min(left, free[j]);
      free[j] -= used;
      matched[j][i] += used;
      left -= used;
    }
    return limit - left;
  }
  return needs.reduce(
    (n, r, i) => n + r.count - fill(i, r.count, new Set()),
    0,
  );
}

export function incomingSelection(d: Contract): ProductSelection | undefined {
  return d.sku !== d.item
    ? { kind: "product", ref: { company: d.seller, sku: d.sku } }
    : d.selection;
}

export function demandRoom(
  g: Game,
  id: number,
  total: number,
  assortment: Assortment,
  pending: Contract[],
  selection?: ProductSelection,
  weekly = false,
  orders: Supply[] = [],
) {
  const rows = assortment.get(id);
  const supply: Supply[] = pending
    .filter((d) => d.item === id)
    .map((d) => ({ count: d.count, selection: incomingSelection(d) }));
  supply.push(...orders);
  const general =
    total -
    (weekly ? 0 : inputQty(g, id)) -
    supply.reduce((n, s) => n + s.count, 0);
  if (!rows) return Math.max(0, general);
  if (!weekly)
    for (const s of stockSlices(g.items[id]))
      supply.push({
        count: s.qty,
        selection: s.ref ? { kind: "product", ref: s.ref } : undefined,
      });
  const gap = missing(rows, supply);
  if (!selection) return Math.max(0, gap, general);
  const unmet = missing(rows, [...supply, { count: total, selection }]);
  return Math.max(0, Math.max(gap, general) - unmet);
}
