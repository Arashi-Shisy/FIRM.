import type { Manufacturer } from "./companySegments";
import { matchesProduct, type StockFilter } from "./productSelection";
import type { Item } from "./types";
import type { Origin, Ref } from "./lifecycle";

// A physical version snapshot, not a second inventory ledger. An unknown older
// version contains only the observed (or existing aggregate) quality.
export interface Revision {
  version?: number;
  performance?: number;
  quality: number;
  referencePrice?: number;
  efficiency?: number;
}
export interface Batch {
  manufacturer?: Manufacturer;
  qty: number;
  revision: Revision;
}

export interface StockSlice {
  manufacturer?: Manufacturer;
  qty: number;
  quality: number;
  revision?: Revision;
  ref?: Ref;
  original?: Batch | Origin; // transient reference, never persisted in market listings
  kind: "batch" | "origin" | "unknown";
}

const round = (n: number) => Math.round(n * 100) / 100;
export function sameRevision(a?: Revision, b?: Revision) {
  return (
    a?.version === b?.version &&
    a?.performance === b?.performance &&
    a?.quality === b?.quality &&
    a?.referencePrice === b?.referencePrice &&
    a?.efficiency === b?.efficiency
  );
}

// Read real quantities, never infer a version for legacy or unidentified units.
export function stockSlices(p: Item, ownRef?: Ref): StockSlice[] {
  let remaining = p.qty ?? 0;
  const slices: StockSlice[] = [];
  const quality = p.quality ?? p.q;
  if (p.own) {
    for (const lot of p.batches ?? []) {
      const qty = Math.min(remaining, lot.qty);
      if (qty > 0)
        slices.push({
          qty,
          quality: lot.revision.quality,
          revision: lot.revision,
          ref: ownRef,
          original: lot,
          ...(lot.manufacturer ? { manufacturer: lot.manufacturer } : {}),
          kind: "batch",
        });
      remaining -= qty;
    }
  } else {
    for (const lot of p.origins ?? []) {
      const qty = Math.min(remaining, lot.qty);
      if (qty > 0)
        slices.push({
          qty,
          quality: lot.revision?.quality ?? quality,
          revision: lot.revision,
          ref: { company: lot.company, sku: lot.sku },
          original: lot,
          ...(lot.manufacturer ? { manufacturer: lot.manufacturer } : {}),
          kind: "origin",
        });
      remaining -= qty;
    }
  }
  if (remaining > 0) {
    // Known lots plus anonymous stock: reconstruct only the anonymous aggregate
    // quality, not its design version. Round only at the final aggregate.
    const known = slices.reduce((n, s) => n + s.qty * s.quality, 0);
    const residual = ((p.qty ?? 0) * quality - known) / remaining;
    slices.push({
      qty: remaining,
      quality: Number.isFinite(residual) ? Math.max(0, residual) : quality,
      ref: p.own ? ownRef : undefined,
      kind: "unknown",
    });
  }
  return slices;
}

export function sliceRange(
  slices: readonly StockSlice[],
  n: number,
  offset = 0,
) {
  const selected: StockSlice[] = [];
  for (const part of slices) {
    if (offset >= part.qty) {
      offset -= part.qty;
      continue;
    }
    const qty = Math.min(n, part.qty - offset);
    if (qty > 0) selected.push({ ...part, qty });
    n -= qty;
    offset = 0;
    if (n <= 0) break;
  }
  return selected;
}
export function sliceQuality(parts: readonly StockSlice[], fallback: number) {
  const n = parts.reduce((sum, s) => sum + s.qty, 0);
  return n
    ? parts.reduce((sum, s) => sum + s.qty * s.quality, 0) / n
    : fallback;
}

// Freeze unclassified legacy stock as version unknown *before* the design changes.
export function ensureOwnBatches(p: Item) {
  if (!p.own) return;
  const missing = stockSlices(p).find((s) => s.kind === "unknown");
  if (missing)
    (p.batches ??= []).push({
      qty: missing.qty,
      revision: { quality: missing.quality },
    });
}
// Legacy origins know provenance, but not their individual quality. Preserve the
// pre-receipt aggregate estimate instead of relabeling it on later purchases.
export function freezeLegacyOriginQuality(p: Item) {
  if (p.own) return;
  for (const lot of p.origins ?? [])
    if (!lot.revision) lot.revision = { quality: p.quality ?? p.q };
}

export function recordProductionBatch(
  p: Item,
  qty: number,
  quality: number,
  manufacturer?: Manufacturer,
) {
  if (!p.own || qty <= 0) return;
  ensureOwnBatches(p);
  const revision: Revision = {
    version: p.version ?? 1,
    performance: p.q,
    quality,
    referencePrice: p.price,
    efficiency: p.efficiency ?? 1,
  };
  const batches = (p.batches ??= []);
  const last = batches.at(-1);
  if (last && sameRevision(last.revision, revision)) {
    last.qty += qty;
    if (last.manufacturer !== manufacturer) delete last.manufacturer;
  } else
    batches.push({ qty, revision, ...(manufacturer ? { manufacturer } : {}) });
}

export function transferredOrigins(parts: readonly StockSlice[]): Origin[] {
  return parts.flatMap((s) =>
    s.ref
      ? [
          {
            ...s.ref,
            qty: s.qty,
            ...(s.manufacturer ? { manufacturer: s.manufacturer } : {}),
            revision: s.revision ? { ...s.revision } : { quality: s.quality },
          },
        ]
      : [],
  );
}

export function takeStock(
  p: Item,
  n: number,
  source?: Ref | null,
  exact?: StockSlice,
  filter?: StockFilter,
) {
  const slices = stockSlices(p, filter?.ownRef);
  const matches = (s: StockSlice) =>
    exact
      ? exact.original
        ? s.original === exact.original
        : s.kind === "unknown"
      : source == null
        ? source === undefined || s.kind !== "origin"
        : p.own ||
          (s.ref?.company === source.company && s.ref.sku === source.sku);
  const chosen = sliceRange(
    slices.filter(
      (s) => matches(s) && (!filter || matchesProduct(s, filter.selection)),
    ),
    n,
  );
  if (chosen.reduce((sum, s) => sum + s.qty, 0) < n)
    throw Error("対象在庫が不足しています");
  const tracked = !!p.batches?.length || !!p.origins?.some((o) => o.revision);
  const remainder = slices.map((s) => ({ ...s }));
  for (const s of chosen) {
    if (s.original) s.original.qty -= s.qty;
    const r = remainder.find((x) =>
      s.original ? x.original === s.original : x.kind === "unknown",
    )!;
    r.qty -= s.qty;
  }
  if (p.batches) p.batches = p.batches.filter((b) => b.qty > 0);
  if (p.origins) p.origins = p.origins.filter((b) => b.qty > 0);
  if (tracked && (p.qty ?? 0) > n)
    p.quality = round(sliceQuality(remainder, p.quality ?? p.q));
  return chosen;
}

// Compact rows for the product detail / in-stock item. Aggregate identical
// origin+version, while keeping a weighted actual quality and unknown labels.
export function inventoryVersions(p: Item) {
  const rows = new Map<
    string,
    {
      ref?: Ref;
      version?: number;
      performance?: number;
      qty: number;
      quality: number;
    }
  >();
  for (const s of stockSlices(p)) {
    const key = JSON.stringify([
      s.ref?.company,
      s.ref?.sku,
      s.revision?.version,
      s.revision?.performance,
    ]);
    const row = rows.get(key);
    if (row) {
      row.quality =
        (row.quality * row.qty + s.quality * s.qty) / (row.qty + s.qty);
      row.qty += s.qty;
    } else
      rows.set(key, {
        ref: s.ref,
        version: s.revision?.version,
        performance: s.revision?.performance,
        qty: s.qty,
        quality: s.quality,
      });
  }
  return [...rows.values()];
}

// A shelf may hold many production batches of the same version. One offer per
// shop, origin and design prevents duplicate market-choice weights from lots.
export function shelfOffers(slices: readonly StockSlice[]) {
  const groups = new Map<string, StockSlice[]>();
  for (const s of slices) {
    const key = JSON.stringify([
      s.ref?.company,
      s.ref?.sku,
      s.revision?.version,
      s.revision?.performance,
      s.revision?.referencePrice,
      s.revision?.efficiency,
    ]);
    const group = groups.get(key);
    if (group) group.push(s);
    else groups.set(key, [s]);
  }
  return [...groups.values()].map((parts) => ({
    parts,
    ref: parts[0].ref,
    revision: parts[0].revision,
    qty: parts.reduce((n, p) => n + p.qty, 0),
    quality: sliceQuality(parts, parts[0].quality),
  }));
}
