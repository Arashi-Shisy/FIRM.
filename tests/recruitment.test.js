import test from "node:test";
import assert from "node:assert/strict";
import { advance, apply, world, restore } from "../src/engine/index.ts";
import {
  recruitment,
  allocate,
  recruitingRound,
  seeking,
  rollPotential,
} from "../src/engine/recruitment.ts";
function setup(mode, seed = 14) {
  let g = world("採用", seed, "test", { companies: 20 });
  g = apply(g, { type: "hire", id: 0 });
  g = apply(g, { type: "team", role: 4, name: "採用", ids: [0] });
  g.people[0].skills[4] = 98;
  return apply(g, {
    type: "assign",
    index: 0,
    task: recruitment(g, mode, 1, 5, 12, mode === 2 ? 48 : undefined),
  });
}
test("中途の比較・応募条件での採用と二重採用防止", () => {
  const g = setup(0);
  advance(g);
  const c = g.units[0].task.campaign;
  assert.equal(c.cost, 2);
  assert.ok(c.offers.length);
  const id = c.offers[0];
  const hire = { type: "hire", id, campaign: 0 };
  const h = apply(g, hire);
  assert.equal(h.people[id].salary, 12);
  assert.equal(h.economy.profiles[id].job, 1);
  assert.equal(h.units[0].task.campaign.hires.length, 1);
  assert.equal(c.hires.length, 0);
  assert.throws(() => apply(h, hire));
  const legacy = setup(0);
  delete legacy.units[0].task.campaign;
  advance(legacy);
  assert.match(legacy.units[0].status, /調査/);
});
test("在籍者の交渉は4週・途中再開と所属変更", () => {
  const g = setup(2);
  for (let n = 0; n < 3; n++) advance(g);
  assert.ok(!g.people[48].hired);
  const h = restore(JSON.parse(JSON.stringify(g)));
  advance(h);
  advance(g);
  assert.deepEqual(h.units[0].task.campaign, g.units[0].task.campaign);
  assert.equal(h.units[0].task.campaign.cost, 16);
  assert.match(h.units[0].status, /入社|辞退/);
  advance(h);
  assert.equal(h.units[0].task.campaign.cost, 16);
  const changed = setup(2);
  changed.economy.profiles[48].employer = null;
  advance(changed);
  assert.match(changed.units[0].status, /所属変更/);
});
test("年度最初の入社・経歴・ニュースと保存前後の一意性", () => {
  const g = setup(1);
  g.week = 52;
  const before = g.people.length;
  const h = restore(JSON.parse(JSON.stringify(g)));
  advance(g);
  advance(h);
  const e = g.economy;
  assert.equal(g.week, 53);
  assert.equal(e.lastIntake, 53);
  assert.deepEqual(h.economy.graduates, e.graduates);
  assert.ok(e.graduates.total > 0);
  assert.equal(g.people.length, before + e.graduates.total);
  assert.ok(g.news.some((x) => x.key === "graduates:53" && x.week === 53));
  for (let i = before; i < g.people.length; i++) {
    const p = e.profiles[i];
    assert.equal(p.experience, 0);
    assert.equal(p.graduation, 2027);
    assert.match(p.career[0], /2027年度/);
    assert.ok(Math.max(...g.people[i].skills) <= 62);
    assert.ok(seeking(g, i) || g.people[i].hired || p.employer != null);
  }
  recruitingRound(h);
  assert.equal(h.people.length, g.people.length);
  assert.equal(new Set(e.graduates.own).size, e.graduates.own.length);
});

test("天才の抽選は経験能力を上書きしない", () => {
  const g = setup(1);
  const p = g.economy.profiles[0],
    skills = [...g.people[0].skills];
  let count = 0;
  for (let i = 0; i < 100000; i++) {
    delete p.genius;
    rollPotential(g, 0);
    if (p.genius) {
      count++;
      assert.equal(p.growth, 100);
    }
  }
  assert.ok(count > 140 && count < 260);
  assert.deepEqual(g.people[0].skills, skills);
});

test("複数の採用ユニットで同一新卒を重複採用しない", () => {
  const g = setup(1);
  g.week = 53;
  for (let i = 0; i < 6; i++) {
    const task = recruitment(g, 1, i, 10, 16);
    Object.assign(task.campaign, { weeks: 40, ability: 90 });
    g.units.push({ name: "採用" + i, role: 4, ids: [i + 1], task });
  }
  recruitingRound(g);
  const own = g.economy.graduates.own;
  assert.ok(own.length > 0);
  assert.equal(new Set(own).size, own.length);
  for (const id of own) {
    assert.ok(g.people[id].hired);
    assert.equal(g.people[id].salary, 16);
    assert.equal(g.economy.profiles[id].employer, null);
    assert.match(g.economy.profiles[id].career[0], /2027年度 新卒入社/);
  }
});

test("他社の中途採用調査は自社や別企業の評価に混ざらない", () => {
  const g = world("未調査", 42, "test", { companies: 20 });
  const [a, b] = g.economy.firms.map((f) => f.business);
  delete a.known;
  b.known = [1];
  const task = recruitment(g, 0, 1, 2, 10);
  Object.assign(task.campaign, { weeks: 1, ability: 100, offers: [0] });
  a.units.push({ name: "中途", role: 4, ids: [48], task });
  recruitingRound(g);
  assert.ok(a.known.includes(0));
  assert.deepEqual(b.known, [1]);
  assert.equal(g.people.filter((p) => p.known).length, 0);
});

test("新卒配分の端数・旧募集の復元・複数職種の未達", () => {
  const shares = [30, 30, 25, 0, 10, 5];
  assert.deepEqual(allocate(20, shares), [6, 6, 5, 0, 2, 1]);
  assert.deepEqual(allocate(3, shares), [1, 1, 1, 0, 0, 0]);
  const g = setup(1);
  delete g.units[0].task.campaign.shares;
  const old = restore(JSON.parse(JSON.stringify(g)));
  assert.deepEqual(old.units[0].task.campaign.shares, [0, 100, 0, 0, 0, 0, 0]);
  assert.throws(() =>
    recruitment(g, 1, 0, 20, 12, undefined, [1, 2, 3, 4, 5, 6]),
  );
  const h = apply(g, {
    type: "editTask",
    index: 0,
    task: recruitment(g, 1, 0, 100, 30, undefined, shares),
  });
  h.week = 53;
  const c = h.units[0].task.campaign;
  Object.assign(c, { weeks: 40, ability: 100 });
  recruitingRound(h);
  assert.deepEqual(c.shares, [...shares, 0]);
  assert.ok(c.hires.length < 100 && c.placements.filter(Boolean).length > 1);
  assert.equal(c.placements[3], 0);
  assert.equal(
    c.placements.reduce((a, b) => a + b),
    c.hires.length,
  );
  assert.ok(
    c.hires.some(
      (i) => h.economy.profiles[i].job !== h.economy.profiles[i].preference,
    ),
  );
});

test("中途採用は人数で終了せず、応募者を再採用できない。解除で募集を停止", () => {
  let g = setup(0);
  g.units[0].task.campaign.goal = 1;
  advance(g);
  const id = g.units[0].task.campaign.offers[0];
  g = apply(g, { type: "hire", id, campaign: 0 });
  assert.equal(g.units[0].task.campaign.result, undefined);
  assert.equal(g.units[0].task.campaign.openEnded, true);
  assert.throws(() => apply(g, { type: "hire", id, campaign: 0 }));
  const r = restore(JSON.parse(JSON.stringify(g)));
  assert.deepEqual(
    r.units[0].task.campaign,
    JSON.parse(JSON.stringify(g.units[0].task.campaign)),
  );
  const ended = apply(r, { type: "release", index: 0 });
  assert.equal(ended.units[0].task, null);
});
