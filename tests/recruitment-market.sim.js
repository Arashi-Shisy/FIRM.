/** Diagnostic only: availability is not a guarantee of actual applications. */
import { world } from "../src/engine/index.ts";
import { seeking } from "../src/engine/recruitment.ts";
import {
  recruitmentCategories,
  matchesExperience,
} from "../src/engine/recruitmentCriteria.ts";
for (const seed of [42, 7, 2026]) {
  const g = world("求人市場", seed, "recruitment-market", { companies: 500 });
  const pool = g.people.flatMap((_, i) => (seeking(g, i) ? [i] : []));
  const roles = [0, 1, 2, 3, 5, 6];
  const byRole = roles.map((role) => {
    const rows = recruitmentCategories(g, role).map((category) => ({
      category,
      n: pool.filter((i) =>
        matchesExperience(g, i, role, { category, experience: "required" }),
      ).length,
    }));
    const sizes = rows.map((row) => row.n).sort((a, b) => a - b);
    return {
      role,
      markets: rows.length,
      zero: sizes.filter((n) => n === 0).length,
      median: sizes[Math.floor(sizes.length / 2)],
      max: sizes.at(-1),
      smartphone: rows.find((x) => x.category === "スマートフォン")?.n,
      zeros: rows.filter((row) => !row.n).map((row) => row.category),
    };
  });
  console.log(
    JSON.stringify({ seed, week: g.week, pool: pool.length, byRole }),
  );
}
