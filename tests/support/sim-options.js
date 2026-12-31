import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { inspect, parseArgs } from "node:util";

export function simulationOptions(suite, args = process.argv.slice(2)) {
  if (!["world", "strategies"].includes(suite)) throw Error("Unknown suite");
  const { values } = parseArgs({
    args,
    options: {
      mode: { type: "string", default: "full" },
      companies: { type: "string" },
      seed: { type: "string" },
      weeks: { type: "string" },
      market: { type: "string" },
      verbose: { type: "boolean", default: false },
      output: { type: "string" },
    },
  });
  const { mode, verbose, output } = values;
  if (!["full", "smoke", "focused"].includes(mode))
    throw Error("--mode must be full, smoke or focused");
  if (
    mode !== "focused" &&
    ["companies", "seed", "weeks", "market"].some((k) => values[k] != null)
  )
    throw Error("Selection options require --mode=focused");
  function integer(key, fallback, min, max) {
    const raw = values[key];
    if (raw == null) return fallback;
    if (
      !/^\d+$/.test(raw) ||
      !Number.isSafeInteger(Number(raw)) ||
      +raw < min ||
      +raw > max
    )
      throw Error("--" + key + " must be an integer in " + min + ".." + max);
    return +raw;
  }
  const world = suite === "world";
  const companies = integer("companies", world ? 500 : 20, 20, 500);
  if (!(world ? [20, 300, 500] : [20, 500]).includes(companies))
    throw Error("Unsupported company count for " + suite);
  if (world && values.market != null)
    throw Error("--market is only for strategies");
  const markets = companies === 500 ? [18, 128] : [5, 6];
  const market = integer("market", markets[0], 0, 149);
  if (!world && !markets.includes(market))
    throw Error("Unsupported market for this company count");
  const seed = integer("seed", 42, 1, 0xffffffff);
  const weeks = integer("weeks", 52, 1, world ? 260 : 52);
  return {
    suite,
    mode,
    verbose,
    output: output ?? join("test-results", suite + "-" + mode + ".json"),
    companies:
      mode === "full"
        ? world
          ? [20, 300, 500]
          : [20, 500]
        : mode === "smoke"
          ? world
            ? [20, 500]
            : [20]
          : [companies],
    seeds: mode === "full" ? [42, 7, 2026] : [seed],
    markets: mode === "full" ? [5, 6] : [market],
    largeMarkets:
      mode === "full" ? [18, 128] : companies === 500 ? [market] : [],
    weeks: mode === "full" ? null : mode === "smoke" ? 13 : weeks,
  };
}

// Write incrementally so a later failed scenario does not discard earlier results.
export function simulationReport(options) {
  const { output, verbose, ...config } = options;
  const report = { config, status: "running", results: [] };
  function save() {
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, JSON.stringify(report, null, 2) + "\n", "utf8");
  }
  function row(value) {
    report.results.push(value);
    save();
    if (verbose) console.log(JSON.stringify(value));
  }
  function finish() {
    report.status = options.mode === "full" ? "passed" : "scoped-passed";
    save();
    console.log(
      options.suite +
        ": " +
        report.status +
        " (" +
        report.results.length +
        " cases), " +
        output,
    );
  }
  function fail(error, context) {
    report.status = "failed";
    report.failure = {
      context,
      message: error.message ?? String(error),
      stack: error.stack,
      // For a deep equality failure avoid dumping an entire world to the console.
      expected: error.expected,
      actual: error.actual,
    };
    save();
    console.error(options.suite + ": failed", JSON.stringify(context));
    console.error(String(error.message ?? error).slice(0, 1500));
    if ("expected" in error || "actual" in error)
      console.error(
        "expected:",
        inspect(error.expected, { depth: 2, maxArrayLength: 8 }).slice(0, 500),
        "actual:",
        inspect(error.actual, { depth: 2, maxArrayLength: 8 }).slice(0, 500),
      );
    console.error("Details: " + output);
    process.exitCode = 1;
  }
  save();
  return { row, finish, fail, results: report.results };
}
