import { test } from "node:test";
import assert from "node:assert/strict";
import { world, restore } from "../src/engine/index.ts";
import { entrant, genderFor } from "../src/engine/economy.ts";
import {
  personNamePool,
  legacyPersonName,
  retirementAgeForName,
} from "../src/engine/personNaming.ts";
import {
  familyNames,
  femaleGivenNames,
  maleGivenNames,
} from "../src/engine/personNameDictionary.ts";
import { reviewExecutives } from "../src/engine/executives.ts";
const key = (name) => name.normalize("NFKC").replace(/\s+/g, "");

test("数千人規模の男女別NPC名は自然な氏名で重複せず、同じ種とIDなら再現する", () => {
  assert.ok(familyNames.length >= 300);
  assert.ok(maleGivenNames.length >= 200);
  assert.ok(femaleGivenNames.length >= 200);
  const make = (seed) => {
    const pick = personNamePool();
    return Array.from({ length: 20000 }, (_, id) => {
      const gender = genderFor(id);
      const name = pick(seed, id, gender);
      const [family, given] = name.split(" ");
      assert.ok(familyNames.includes(family));
      assert.ok(
        (gender === "female" ? femaleGivenNames : maleGivenNames).includes(
          given,
        ),
      );
      assert.doesNotMatch(name, /\d/);
      return name;
    });
  };
  const names = make(42);
  assert.equal(new Set(names.map(key)).size, names.length);
  assert.deepEqual(make(42), names);
  assert.notDeepEqual(make(7).slice(0, 50), names.slice(0, 50));
});

test("既存の人物・歴代代表の名前を予約し、重複名を避ける", () => {
  const name = personNamePool()(42, 48, "male");
  const taken = personNamePool([name.replace(" ", "　")]);
  assert.notEqual(key(taken(42, 48, "male")), key(name));
  const g = world("氏名テスト", 17, "fixed", { companies: 6 });
  const all = () => [
    ...g.people.map((p) => p.name),
    ...g.economy.firms
      .filter((f) => f.ceo.person == null)
      .map((f) => f.ceo.name),
  ];
  assert.equal(new Set(all().map(key)).size, all().length);
  const id = g.people.length;
  const candidate = personNamePool()(g.seed, id, genderFor(id));
  g.economy.firms[0].formerExecutives.push({
    name: candidate,
    age: 70,
    strategy: "堅実経営",
    tenure: null,
    retiredWeek: 0,
    reason: "引退",
  });
  const loaded = restore(g); // Rebuild transient pool including stored retired executives.
  const before = loaded.people.map((p) => p.name);
  entrant(loaded, null);
  assert.notEqual(key(loaded.people.at(-1).name), key(candidate));
  assert.deepEqual(
    loaded.people.slice(0, -1).map((p) => p.name),
    before,
  );
});

test("旧セーブの同姓同名・経歴・能力を変更せず、新規参入の名は復元後も同じ", () => {
  const g = world("旧セーブ", 70, "fixed", { companies: 6 });
  for (const [id, p] of g.people.entries()) {
    p.name = legacyPersonName(id);
    delete p.nameVersion;
  }
  const prior = g.people.map((p) => p.name);
  const careers = g.economy.profiles.map((p) => p.career);
  const a = restore(g),
    b = restore(g);
  assert.deepEqual(
    a.people.map((p) => p.name),
    prior,
  );
  assert.deepEqual(
    a.economy.profiles.map((p) => p.career),
    careers,
  );
  for (let i = 0; i < 1000; i++) {
    entrant(a, null);
    entrant(b, null);
  }
  assert.equal(a.seed, b.seed);
  assert.deepEqual(a.people, b.people);
  assert.deepEqual(
    a.people.slice(0, prior.length).map((p) => p.name),
    prior,
  );
  const names = a.people.slice(prior.length).map((p) => key(p.name));
  const old = new Set(prior.map(key));
  assert.equal(new Set(names).size, names.length);
  assert.ok(names.every((n) => !old.has(n)));
  const copy = restore(a);
  entrant(a, null);
  entrant(copy, null);
  assert.equal(a.seed, copy.seed);
  assert.deepEqual(a.people.at(-1), copy.people.at(-1));
});

test("命名変更によって後継者の引退時期が変化しない", () => {
  const g = world("代表", 42, "fixed", { companies: 6 });
  const f = g.economy.firms[0];
  g.week = 52;
  f.ceo.age = f.ceo.retirementAge = 72;
  for (const p of g.economy.profiles) if (p.employer === 0) p.age = 30;
  const id = f.business.units.find((u) => u.ids.length).ids[0];
  Object.assign(g.economy.profiles[id], {
    age: 45,
    experience: 104,
    management: 100,
    knowledge: 95,
  });
  reviewExecutives(g);
  assert.equal(f.ceo.person, id);
  assert.equal(f.ceo.name, g.people[id].name);
  assert.equal(
    f.ceo.retirementAge,
    retirementAgeForName(0, legacyPersonName(id)),
  );
});
