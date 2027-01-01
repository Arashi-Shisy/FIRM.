import assert from "node:assert/strict";

/** A fixed strategy is not guaranteed to win in every natural market.
 * Every scenario must actually trade; each market must be viable in a
 * majority of independent worlds and show attainable scale among viable ones.
 * The exact 16-unit controlled contract test is independent of this gate. */
export function checkNaturalMarketStrategies(rows, seeds, markets) {
  assert.equal(rows.length, seeds.length * markets.length, "全市場・全seedを実行");
  for (const market of markets) {
    const outcomes = seeds.map((seed) => {
      const matches = rows.filter((r) => r.market === market && r.seed === seed);
      assert.equal(matches.length, 1, `市場${market} seed${seed} の結果が1件`);
      const row = matches[0];
      assert.ok(row.quantity > 0, `市場${market} seed${seed} の実売`);
      assert.ok(
        row.contracts.some((d) => d.count > 0 && d.delivered > 0),
        `市場${market} seed${seed} の実契約・納入`,
      );
      return row;
    });
    const viable = outcomes.filter((r) => r.survived && r.net > 0);
    assert.ok(
      viable.length > seeds.length / 2,
      `市場${market} で過半数のseedが黒字存続`,
    );
    assert.ok(
      viable.some((r) => r.peak >= 16),
      `市場${market} で黒字存続し週販16個に到達するseedが存在`,
    );
  }
}
