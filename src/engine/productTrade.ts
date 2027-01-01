import { indexFor } from "./indexes";
import { itemAt, publicProduct, saleable, type Ref } from "./lifecycle";
import { stockSlices, type StockSlice } from "./inventoryLots";
import { tradeViews } from "./portfolio";
import type { Game, Item } from "./types";

import {
  categorySelection,
  matchesProduct,
  satisfiesSelection,
  specificSelection,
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

/** A single real seller inventory key. Prefer the most positive eligible stock;
 * own product routes can also quote future production when currently empty.
 */
export function chooseSellerItem(
  state: Game,
  seller: number,
  category: number,
  selection: ProductSelection,
) {
  const name = state.items[category]?.name;
  if (!name) return;
  const ids = new Set<number>();
  for (const u of tradeViews(state.units)) {
    const t = u.task;
    if (t?.role !== 1 && !(t?.role === 2 && !t.buy)) continue;
    const x = state.items[t.item];
    if (
      !x ||
      !saleable(x) ||
      (x.own ? x.category !== name : t.item !== category)
    )
      continue;
    if (
      x.own &&
      !matchesProduct({ ref: { company: seller, sku: t.item } }, selection)
    )
      continue;
    if (!x.own && !selectedQuantity(x, selection)) continue;
    ids.add(t.item);
  }
  return [...ids].sort(
    (a, b) =>
      selectedQuantity(
        state.items[b],
        selection,
        state.items[b].own ? { company: seller, sku: b } : undefined,
      ) -
        selectedQuantity(
          state.items[a],
          selection,
          state.items[a].own ? { company: seller, sku: a } : undefined,
        ) || a - b,
  )[0];
}

// Narrow a broad request only when the other desk or shop specifies an origin.
// A reseller must hold the selected lot. A maker can quote its saleable design.
export function matchRoute(
  seller: Game,
  company: number,
  category: number,
  sku: number | undefined,
  requested: ProductSelection | undefined,
  buy: boolean,
  other: Game,
  filters: ProductSelection[] = [],
) {
  const own = sku != null && seller.items[sku]?.own;
  const exact =
    own && !buy
      ? { kind: "product" as const, ref: { company, sku: sku! } }
      : undefined;
  const constraints = tradeViews(other.units).flatMap((u) => {
    const t = u.task;
    if (
      !u.ids.length ||
      t?.role !== (buy ? 2 : 6) ||
      !specificSelection(t.selection)
    )
      return [];
    return t.item === category ||
      other.items[t.item]?.category === other.items[category].name
      ? [t.selection!]
      : [];
  });
  for (const s of [...constraints, ...filters]) {
    const proposed =
      exact ?? (satisfiesSelection(s, requested) ? requested : s);
    if (
      !proposed ||
      !satisfiesSelection(requested, proposed) ||
      !satisfiesSelection(s, proposed)
    )
      continue;
    const key = buy
      ? chooseSellerItem(seller, company, category, proposed)
      : sku;
    if (key == null) continue;
    const x = seller.items[key];
    if (!x || !saleable(x) || (!x.own && !selectedQuantity(x, proposed)))
      continue;
    return { sku: key, selection: proposed };
  }
  return { sku, selection: requested };
}

export function selectionLabel(g: Game, selection?: ProductSelection) {
  if (!selection || selection.kind === "category") return "品目指定";
  const owner =
    selection.kind === "maker" ? selection.company : selection.ref.company;
  const maker =
    owner === g.companies.length
      ? (g.homeView?.name ?? g.name)
      : (g.companies[owner]?.name ?? "不明");
  if (selection.kind === "maker") return maker + "製";
  return maker + " / " + (itemAt(g, selection.ref)?.name ?? "旧製品");
}

/** Validate a player selection at assignment, not on every week.
 * An unavailable or discontinued product may remain specified; no substitute.
 */
export function validateSelection(
  g: Game,
  item: number,
  selection?: ProductSelection,
) {
  if (selection == null || selection.kind === "category") return;
  const base = g.items[item];
  if (!base || base.mat) throw Error("製品指定できる品目を選択してください");
  const company =
    selection.kind === "maker"
      ? selection.company
      : selection.kind === "product"
        ? selection.ref?.company
        : undefined;
  if (
    company == null ||
    !Number.isInteger(company) ||
    company < 0 ||
    company > g.companies.length
  )
    throw Error("製造元を確認してください");
  if (selection.kind === "product") {
    const model = itemAt(g, selection.ref);
    if (
      !model?.own ||
      model.category !== (base.category ?? base.name) ||
      !publicProduct(model)
    )
      throw Error("品目に一致する公表済み製品を指定してください");
  }
  if (
    base.own &&
    !matchesProduct(
      { ref: { company: g.controlledId ?? g.companies.length, sku: item } },
      selection,
    )
  )
    throw Error("自社製品と指定製品が一致しません");
}

export const selectionKey = (s?: ProductSelection) =>
  !s || s.kind === "category"
    ? ""
    : s.kind === "maker"
      ? "m:" + s.company
      : "p:" + s.ref.company + ":" + s.ref.sku;

export function selectableProducts(
  g: Game,
  category: number,
  buy: boolean,
  current?: ProductSelection,
) {
  const options = new Map<string, ProductSelection>();
  const add = (ref?: Ref) => {
    if (!ref || !publicProduct(itemAt(g, ref))) return;
    const maker = { kind: "maker", company: ref.company } as const;
    const product = { kind: "product", ref } as const;
    options.set(selectionKey(maker), maker);
    options.set(selectionKey(product), product);
  };
  if (buy) {
    for (const seller of indexFor(g).sellers[category] ?? []) {
      if (seller === g.controlledId) continue;
      for (const row of supplierProducts(g, seller, category)) add(row.ref);
    }
  } else if (g.items[category]) {
    for (const row of stockSlices(g.items[category])) add(row.ref);
  }
  if (current && current.kind !== "category")
    options.set(selectionKey(current), current);
  return [...options]
    .map(([key, selection]) => ({
      key,
      selection,
      label: selectionLabel(g, selection),
    }))
    .sort(
      (a, b) =>
        a.selection.kind.localeCompare(b.selection.kind) ||
        a.label.localeCompare(b.label, "ja"),
    );
}

/** Store reservations share the real inventory across stores, not just each
 * store's category count. A maker and a specific SKU are a union, not two lots. */
export function eligibleStoreStock(
  pool: readonly StockSlice[],
  filters?: readonly ProductSelection[],
) {
  return pool.filter(
    (s) =>
      s.qty > 0 &&
      (!filters?.length || filters.some((f) => matchesProduct(s, f))),
  );
}

export function reserveStoreStock(
  pool: StockSlice[],
  count: number,
  filters?: readonly ProductSelection[],
) {
  const parts: StockSlice[] = [];
  for (const s of eligibleStoreStock(pool, filters)) {
    if (count <= 0) break;
    const qty = Math.min(count, s.qty);
    parts.push({ ...s, qty });
    s.qty -= qty; // transient reservation, never the original lot
    count -= qty;
  }
  return parts;
}
