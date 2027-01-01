import { itemAt, publicProduct, saleable, type Ref } from "./lifecycle";
import { stockSlices, type StockSlice } from "./inventoryLots";
import { tradeViews } from "./portfolio";
import type { Game, Item } from "./types";

import {
  categorySelection,
  matchesProduct,
  type ProductSelection,
} from "./productSelection";
export type { ProductSelection } from "./productSelection";

/** FIFO order, original slices, no inventory or accounting mutations. */
export function selectedStock(
  item: Item,
  selection: ProductSelection = categorySelection,
  ownRef?: Ref,
) {
  return stockSlices(item, ownRef).filter((s) => matchesProduct(s, selection));
}

export function selectedQuantity(
  item: Item,
  selection: ProductSelection = categorySelection,
  ownRef?: Ref,
) {
  return selectedStock(item, selection, ownRef).reduce((n, s) => n + s.qty, 0);
}

export interface SupplierProduct {
  /** Local inventory key at the seller. Distinct from the manufacturer's SKU. */
  sellerItem: number;
  ref?: Ref;
  maker: string;
  name: string;
  qty: number;
  quality: number | null;
  referencePrice: number | null;
}

/** Read a seller's publicly saleable output routes, not its unrelated warehouse.
 * Multiple units for the same local item share inventory. Known origins and
 * unknown stock are separate rows. A discontinued upstream product can still
 * be resold from a wholesaler's existing lots.
 */
export function supplierProducts(
  g: Game,
  seller: number,
  category: number,
): SupplierProduct[] {
  const base = g.items[category];
  const company = g.companies[seller];
  const firm = g.economy.firms[seller];
  const business = firm?.business;
  if (!base || base.own || !company || !business || firm.book.failed != null)
    return [];
  const itemIds = new Set<number>();
  for (const u of tradeViews(business.units)) {
    const t = u.task;
    if (t?.role !== 1 && !(t?.role === 2 && !t.buy)) continue;
    const x = business.inventory[t.item];
    if (!x || !saleable(x)) continue;
    if (x.own ? x.category === base.name : t.item === category)
      itemIds.add(t.item);
  }
  const rows: SupplierProduct[] = [];
  for (const sku of itemIds) {
    const x = business.inventory[sku];
    const ownRef = x.own ? { company: seller, sku } : undefined;
    const groups = new Map<string, SupplierProduct>();
    const add = (
      s: Pick<StockSlice, "ref" | "qty" | "quality" | "revision">,
    ) => {
      const model = s.ref ? itemAt(g, s.ref) : undefined;
      // Never expose the identity of an unpublished product, including through
      // a malformed old inventory reference. Such lots remain unidentified.
      const known = !!model && publicProduct(model);
      const ref = known ? s.ref : undefined;
      const key = ref ? ref.company + "/" + ref.sku : "unknown";
      const maker = ref
        ? ref.company === g.companies.length
          ? (g.homeView?.name ?? g.name)
          : (g.companies[ref.company]?.name ?? "不明")
        : "不明";
      const referencePrice = ref
        ? s.qty
          ? (s.revision?.referencePrice ?? null)
          : model!.price
        : null;
      const old = groups.get(key);
      if (old) {
        const total = old.qty + s.qty;
        if (total) {
          old.quality =
            ((old.quality ?? 0) * old.qty + s.quality * s.qty) / total;
          if (old.referencePrice != null && referencePrice != null)
            old.referencePrice =
              (old.referencePrice * old.qty + referencePrice * s.qty) / total;
          else old.referencePrice = null;
        }
        old.qty = total;
      } else
        groups.set(key, {
          sellerItem: sku,
          ref,
          maker,
          name: ref ? model!.name : base.name + "（製品未特定）",
          qty: s.qty,
          quality: s.qty ? s.quality : null,
          referencePrice,
        });
    };
    for (const s of stockSlices(x, ownRef)) add(s);
    // Production route with no stock is still useful as a product prospect.
    if (ownRef && !groups.size)
      add({ ref: ownRef, qty: 0, quality: x.quality ?? x.q });
    rows.push(...groups.values());
  }
  return rows.sort((a, b) => b.qty - a.qty || a.sellerItem - b.sellerItem);
}
