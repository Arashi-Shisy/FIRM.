import {
  familyNames,
  femaleGivenNames,
  maleGivenNames,
} from "./personNameDictionary";
import type { Game, Person } from "./types";

type Gender = Person["gender"];
const key = (name: string) => name.normalize("NFKC").replace(/\s+/g, "");
function hash(n: number) {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return (n ^ (n >>> 16)) >>> 0;
}

// Names are labels, not identities. The used set is transient; rebuilding it
// after loading a save gives the same next name without consuming game RNG.
export function personNamePool(existing: Iterable<string> = []) {
  const used = new Set(Array.from(existing, key));
  return (seed: number, id: number, gender: Gender) => {
    const given = gender === "female" ? femaleGivenNames : maleGivenNames;
    const size = familyNames.length * given.length;
    const salt = hash(seed ^ Math.imul(id + 1, 0x9e3779b1));
    const start = salt % size;
    const at = (index: number) =>
      familyNames[index % familyNames.length] +
      " " +
      given[Math.floor(index / familyNames.length)];
    for (let offset = 0; offset < size; offset++) {
      const candidate = at((start + offset) % size);
      if (used.has(key(candidate))) continue;
      used.add(key(candidate));
      return candidate;
    }
    // Only after exhausting the full natural-name pool allow a real namesake;
    // never fail a long-running game or invent a numeric suffix.
    return at(start);
  };
}

const pools = new WeakMap<Person[], ReturnType<typeof personNamePool>>();
export function entrantName(g: Game, id: number, gender: Gender) {
  let pool = pools.get(g.people);
  if (!pool) {
    pool = personNamePool([
      ...g.people.map((p) => p.name),
      ...g.economy.firms.flatMap((f) => [
        f.ceo.name,
        ...(f.formerExecutives ?? []).map((c) => c.name),
      ]),
    ]);
    pools.set(g.people, pool);
  }
  return pool(g.seed, id, gender);
}

// The previous build used a name hash for retirement ages. Reproduce the old
// input for newly named people so renaming does not change their career timing.
export function legacyPersonName(id: number) {
  if (id < 48)
    return (
      "佐藤 鈴木 高橋 吉田 清水 林 山本 森".split(" ")[id % 8] +
      " " +
      "葵 智也 玲奈 陽太 凛 結衣".split(" ")[Math.floor(id / 8)]
    );
  return (
    "三浦 上田 北村 前田 石井 中野 後藤 井上 野村 柴田 竹内 橋本 原田".split(
      " ",
    )[id % 13] +
    " " +
    "美月 樹 大輔 明日香 琴音 隼人 直樹 遥 真理 翔 悠 光 涼 里奈".split(" ")[
      Math.floor(id / 13) % 14
    ]
  );
}
export function retirementAgeForName(company: number, name: string) {
  let value = company;
  for (const c of name) value = Math.imul(value ^ c.charCodeAt(0), 31) >>> 0;
  return 65 + (value % 8);
}
export function executiveNameGender(seed: number, id: number): Gender {
  return hash(seed ^ Math.imul(id + 1, 0x85ebca6b)) % 2 ? "female" : "male";
}
