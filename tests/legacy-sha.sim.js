import { createHash } from "node:crypto";
import { seedWorld, startWorld } from "../src/engine/catalog.ts";
import { advance } from "../src/engine/index.ts";
import { restore } from "../src/engine/commands.ts";

for (const companies of [20, 500])
  for (const seed of [42, 7, 2026]) {
    const g = startWorld(seedWorld("検証", seed, "test", { companies }));
    const log = (stage, state) =>
      console.log(
        companies,
        seed,
        stage,
        createHash("sha256").update(JSON.stringify(state)).digest("hex"),
      );
    log(0, g);
    for (let week = 1; week <= 13; week++) {
      advance(g);
      if (week === 1 || week === 13) log(week, g);
    }
    const loaded = restore(JSON.parse(JSON.stringify(g)));
    log("restore", loaded);
    advance(loaded);
    log("next", loaded);
  }
