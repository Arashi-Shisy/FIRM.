import type { Game, Item } from "../engine/types";
import { lines } from "../engine/portfolio";
import { isTrade } from "../engine/types";

// SKU indices (especially an NPC's local inventory) are not market IDs.
export function marketFor(items: Item[], product?: Item) {
  if (!product) return -1;
  return items.findIndex(
    (p) => !p.own && p.name === (product.own ? product.category : product.name),
  );
}

export function ownMarketIds(g: Pick<Game, "items" | "units">) {
  const ids = new Set<number>();
  function add(id: number) {
    const market = marketFor(g.items, g.items[id]);
    if (market >= 0) ids.add(market);
  }
  for (const u of g.units) {
    const t = u.task ?? u.vacancy;
    if (!t) continue;
    if (isTrade(t)) lines(t).forEach((r) => add(r.item));
    else if (t.role === 1) add(t.item);
    else if (t.role === 3) t.list.forEach(add);
  }
  return ids;
}
