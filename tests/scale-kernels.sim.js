import { allocateRetail } from "../src/engine/retailCoefficients.ts";
import { planExpansion } from "../src/engine/growth.ts";
import { performance } from "node:perf_hooks";
const lines = Array.from({ length: 12 }, (_, i) => ({
  key: String(i),
  item: {
    name: ["スマートフォン", "スーパーカー", "モニター", "デスクトップPC"][
      i % 4
    ],
  },
}));
const plan = {
  requested: 1e6,
  staffCapacity: 8,
  existingTeams: 1e6,
  wage: 300,
  reserve: 10,
  spare: 1000,
  unitMargin: 300,
  unitCost: 300,
};
function measure(name, n, run) {
  run();
  const start = performance.now();
  let output;
  for (let i = 0; i < n; i++) output = run();
  console.log(name, n, ((performance.now() - start) / n).toFixed(5), output);
}
measure("retail-8", 1000, () => allocateRetail(8, lines).usedPoints);
measure("retail-100000", 3, () => allocateRetail(100000, lines).usedPoints);
measure("expansion", 10000, () => planExpansion(plan)?.quantity ?? 0);
