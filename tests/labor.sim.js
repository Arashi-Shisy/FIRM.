import { world, advance } from "../src/engine/index.ts";
import { seeking } from "../src/engine/recruitment.ts";
import assert from "node:assert/strict";
for (const seed of [42, 7]) {
  const g = world("人材", seed);
  const e = g.economy;
  let last = performance.now();
  const modes = new Set();
  for (let t = 0; t <= 156; t++) {
    if (t) advance(g);
    for (const f of e.firms)
      for (const u of f.business.units)
        if (u.task?.campaign) modes.add(u.task.campaign.mode);
    if (t % 52 === 0) {
      let employed = 0,
        available = 0,
        open = 0;
      g.people.forEach((p, i) => {
        if (seeking(g, i)) available++;
        if (p.hired || e.profiles[i].employer != null) employed++;
      });
      for (const f of e.firms)
        if (f.book.failed == null)
          open += f.business.units.filter((u) => u.vacancy).length;
      console.log({
        seed,
        t,
        employed,
        available,
        open,
        wage: e.wage,
        grads: e.graduates?.total,
        joined: e.graduates?.hired,
        ms: t ? Math.round((performance.now() - last) / 52) : 0,
        modes: [...modes],
      });
      if (!t) assert.ok(Math.abs(available / employed - 0.1) < 0.01);
      if (t) {
        assert.equal(e.lastIntake, g.week);
        assert.ok(
          e.graduates.hired > 0 && e.graduates.hired <= e.graduates.total,
        );
        const assigned = new Set();
        for (const [company, f] of e.firms.entries()) {
          for (const u of f.business.units)
            for (const id of u.ids) {
              assert.equal(e.profiles[id].employer, company);
              assert.ok(!assigned.has(id));
              assigned.add(id);
            }
        }
      }
      last = performance.now();
    }
  }
  assert.equal(modes.size, 3);
}
