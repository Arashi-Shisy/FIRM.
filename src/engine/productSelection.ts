import type { Ref } from "./lifecycle";

/** Selection within one market/category. A supplier is not necessarily the maker. */
export type ProductSelection =
  | { kind: "category" }
  | { kind: "maker"; company: number }
  | { kind: "product"; ref: Ref };

export const categorySelection = { kind: "category" } as const;

export function matchesProduct(
  slice: { ref?: Ref },
  selection: ProductSelection = categorySelection,
) {
  if (selection.kind === "category") return true;
  if (!slice.ref) return false; // Unknown provenance is not a particular brand.
  if (selection.kind === "maker")
    return slice.ref.company === selection.company;
  return (
    slice.ref.company === selection.ref.company &&
    slice.ref.sku === selection.ref.sku
  );
}

/** Optional constraint for a real inventory withdrawal. */
export interface StockFilter {
  selection: ProductSelection;
  ownRef?: Ref;
}

/** Whether the proposed origin is narrow enough to honor the other desk's constraint. */
export function satisfiesSelection(
  required?: ProductSelection,
  proposed?: ProductSelection,
) {
  if (!required || required.kind === "category") return true;
  if (!proposed || proposed.kind === "category") return false;
  if (required.kind === "maker")
    return (
      required.company ===
      (proposed.kind === "maker" ? proposed.company : proposed.ref.company)
    );
  return (
    proposed.kind === "product" &&
    proposed.ref.company === required.ref.company &&
    proposed.ref.sku === required.ref.sku
  );
}

export function specificSelection(selection?: ProductSelection) {
  return selection && selection.kind !== "category" ? selection : undefined;
}

/** Return a remapped copy; never accidentally remap shared Ref objects twice. */
export function remapSelection(
  selection: ProductSelection | undefined,
  company: (id: number) => number,
  ref: (r: Ref) => void,
): ProductSelection | undefined {
  if (!selection || selection.kind === "category") return selection;
  if (selection.kind === "maker")
    return { ...selection, company: company(selection.company) };
  const next = { ...selection.ref };
  ref(next);
  return { kind: "product", ref: next };
}

/** Optional OR filters for each local store inventory key. Empty means category-wide. */
export type StoreSelections = Record<number, ProductSelection[]>;

export function remapStoreSelections(
  selections: StoreSelections | undefined,
  company: (id: number) => number,
  ref: (r: Ref) => void,
): StoreSelections | undefined {
  if (!selections) return;
  return Object.fromEntries(
    Object.entries(selections).map(([item, filters]) => [
      item,
      filters.map((s) => remapSelection(s, company, ref)!),
    ]),
  );
}
