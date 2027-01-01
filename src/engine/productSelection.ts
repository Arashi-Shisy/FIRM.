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
