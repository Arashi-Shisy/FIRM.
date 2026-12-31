/** Same balanced capped allocation as the original three-fund settlement,
 * without recomputing the full capacity array for every investor. O(n log n).
 * Returns undefined on shortage. No balances or holdings are mutated here.
 */
export function allocateStockCapacity(
  capacities: readonly number[],
  qty: number,
): number[] | undefined {
  if (
    !Number.isSafeInteger(qty) ||
    qty < 0 ||
    capacities.some((n) => !Number.isSafeInteger(n) || n < 0)
  )
    return;
  const result = capacities.map(() => 0);
  const sorted = capacities
    .map((n, i) => ({ n, i }))
    .filter((v) => v.n > 0)
    .sort((a, b) => a.n - b.n || a.i - b.i);
  let left = qty,
    remaining = sorted.length;
  for (const { n, i } of sorted) {
    if (!left) break;
    result[i] = Math.min(n, Math.ceil(left / remaining));
    left -= result[i];
    remaining--;
  }
  return left === 0 ? result : undefined;
}
