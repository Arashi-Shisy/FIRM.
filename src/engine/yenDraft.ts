import type { Item } from "./types";

// Only mutable physical lot and weekly fields are cloned; no history/world copy.
export function cloneYenInventoryItem(item: Item): Item {
  return {
    ...item,
    ...(item.batches ? { batches: item.batches.map((lot) => ({
      ...lot, revision: { ...lot.revision },
    })) } : {}),
    ...(item.origins ? { origins: item.origins.map((lot) => ({
      ...lot, ...(lot.revision ? { revision: { ...lot.revision } } : {}),
    })) } : {}),
    ...(item.weekly ? { weekly: { ...item.weekly } } : {}),
  };
}
