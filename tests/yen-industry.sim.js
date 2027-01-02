// Optimistic capacity screen. No sales desk, borrowing, depreciation,
// tax, procurement or demand constraint. Actual cash needs are higher.
import { seedYenCatalog } from "../src/engine/yenCatalog.ts";
import { field, materials } from "../src/engine/catalog.ts";
import { facility, packageFor, retail } from "../src/engine/facilities.ts";
import { productionCoefficient } from "../src/engine/productionCoefficients.ts";
import { retailCoefficient } from "../src/engine/retailCoefficients.ts";
import {
  sumMoney,
  addMoney,
  transactionAmount,
  mulDivMoney,
} from "../src/engine/money.ts";
const items = seedYenCatalog({ seed: 42 });
for (const large of [false, true]) {
  const stats = new Map();
  for (const p of items) {
    const line = packageFor(facility(p), large, "JPY"),
      shop = packageFor(retail, large, "JPY");
    const inputs = sumMoney(
      materials(p).map((r) => transactionAmount(items[r.id].price, r.count)),
    );
    const fixed = addMoney(60000 + line.fee, p.mat ? 0 : 60000 + shop.fee);
    const margin = p.price - inputs - p.yenProcessing;
    const capacity = Math.floor(
      Math.min(
        line.capacity * productionCoefficient(p),
        p.mat ? Infinity : shop.capacity * retailCoefficient(p),
      ),
    );
    const breakEven = mulDivMoney(fixed, 1, margin, "ceil");
    const industry = field(p),
      key = stats.get(industry) ?? {
        industry,
        points: line.capacity,
        total: 0,
        insufficient: 0,
        worst: "",
        ratio: 0,
      };
    key.total++;
    if (capacity < breakEven) key.insufficient++;
    if (breakEven / capacity > key.ratio) {
      key.ratio = breakEven / capacity;
      key.worst = p.name;
    }
    stats.set(industry, key);
    if (process.argv.includes("--items"))
      console.log(
        JSON.stringify({ name: p.name, capacity, margin, fixed, breakEven }),
      );
  }
  console.table([...stats.values()]);
}
