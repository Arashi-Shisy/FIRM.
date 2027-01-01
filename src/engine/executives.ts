import {
  careerExperienceWeeks,
  executiveCandidateScore,
} from "./careerAspiration";
import { seedPriorCareer } from "./careerExperience";
import { legacyPersonName, retirementAgeForName } from "./personNaming";
import type { Game } from "./types";
import { entrant } from "./economy";
import { field } from "./catalog";
import { join, leaveFirm, minimum } from "./careers";

export interface ExecutiveTenure {
  from: number;
  to: number;
  peak: number;
}
export interface Executive {
  name: string;
  age: number;
  strategy: string;
  tenure: ExecutiveTenure | null;
  person?: number;
  retirementAge?: number;
}
export interface FormerExecutive extends Executive {
  retiredWeek: number;
  reason: string;
}

// No new RNG draws at load time, and no guessed careers for the original CEOs.
export function restoreExecutives(g: Game) {
  for (const [i, f] of g.economy.firms.entries()) {
    f.formerExecutives ??= [];
    const founder = f.business?.management?.founder;
    if (
      f.ceo.person == null &&
      !f.formerExecutives.length &&
      founder != null &&
      g.people[founder]?.name === f.ceo.name
    )
      f.ceo.person = founder;
    const id = f.ceo.person;
    if (id == null || f.book.failed != null || !g.economy.profiles[id])
      continue;
    const p = g.economy.profiles[id];
    p.executive = i;
    p.age = f.ceo.age;
  }
}

function retirementAge(g: Game, company: number, ceo: Executive) {
  const id = ceo.person;
  const name =
    id != null && g.people[id]?.nameVersion === 2
      ? legacyPersonName(id)
      : ceo.name;
  return retirementAgeForName(company, name);
}

function suitable(g: Game, id: number) {
  const p = g.economy.profiles[id];
  return (
    !p.retired &&
    !p.founder &&
    p.executive == null &&
    !g.people[id].hired &&
    p.age >= 35 &&
    p.age <= 60 &&
    careerExperienceWeeks(g, id) >= 52
  );
}

function strategyFor(g: Game, company: number, id: number) {
  const f = g.economy.firms[company],
    p = g.economy.profiles[id];
  if (f.history.slice(-13).reduce((n, h) => n + h.profit, 0) < 0)
    return "堅実経営";
  if (p.personality === "独立型" && p.management >= 75) return "成長投資";
  return (
    [
      "技術重視",
      "価格競争",
      "販路重視",
      "販路重視",
      "堅実経営",
      "販路重視",
      "価格競争",
    ][p.preference] ?? "堅実経営"
  );
}

/** Called after annual employee aging, before incrementing the game week. */
export function reviewExecutives(g: Game) {
  const e = g.economy,
    week = g.week;
  // A CEO of a failed company is no longer an active executive.
  for (const [i, f] of e.firms.entries()) {
    if (f.book.failed == null || f.ceo.person == null) continue;
    const p = e.profiles[f.ceo.person];
    if (p?.executive !== i) continue;
    delete p.executive;
    if (p.employer === i) {
      leaveFirm(g, f.ceo.person, i);
      p.employer = null;
    }
    if (p.age >= 65 && !p.retired) {
      p.retired = true;
      e.retirees = (e.retirees ?? 0) + 1;
    }
    p.career.push(
      "第" +
        week +
        "週 " +
        g.companies[i].name +
        (f.book.closed ? " 自主廃業により代表退任" : " 倒産により代表退任"),
    );
  }
  if (week < 1 || week % 52) return;
  const staff = e.firms.map(() => [] as number[]);
  const pool: number[] = [];
  for (const [id, p] of e.profiles.entries()) {
    if (p.employer != null) staff[p.employer].push(id);
    else if (suitable(g, id)) pool.push(id);
  }
  const rank = (id: number) => executiveCandidateScore(g, -1, id, false);
  const externalScores = new Map(pool.map((id) => [id, rank(id)]));
  pool.sort((a, b) => externalScores.get(b)! - externalScores.get(a)! || a - b);
  for (const [i, f] of e.firms.entries()) {
    if (i === g.controlledId || f.book.failed != null) continue;
    const old = f.ceo;
    old.age++;
    if (old.person != null && e.profiles[old.person]?.executive === i)
      e.profiles[old.person].age = old.age;
    old.retirementAge ??= retirementAge(g, i, old);
    if (old.age < old.retirementAge) continue;

    const b = f.business!;
    const managers = new Set(
      b.groups.flatMap((a) => (a.manager == null ? [] : [a.manager])),
    );
    const eligible = staff[i].filter((id) => suitable(g, id));
    const score = (id: number) =>
      executiveCandidateScore(g, i, id, true) + (managers.has(id) ? 30 : 0);
    eligible.sort((a, b) => score(b) - score(a) || a - b);
    let id = eligible[0];
    let source = "社内昇格";
    if (id == null) {
      source = "社外招へい";
      const index = pool.findIndex(
        (id) => suitable(g, id) && e.profiles[id].employer == null,
      );
      if (index >= 0) {
        id = pool.splice(index, 1)[0];
        const p = e.profiles[id];
        join(
          g,
          id,
          Math.max(minimum(g, id, p.preference, i), e.wage + 2),
          p.preference,
          i,
        );
      } else {
        // External executive beyond the simulated labor pool; a real person
        // with a real salary, never an extra worker assigned to a unit.
        entrant(g, i);
        id = g.people.length - 1;
        const p = e.profiles[id];
        p.age = Math.max(40, p.age);
        p.management = Math.max(60, p.management);
        seedPriorCareer(g, id);
        g.people[id].salary = Math.max(g.people[id].salary, e.wage + 2);
      }
    } else {
      // Preserve the employee and career, but vacate their operational post.
      leaveFirm(g, id, i);
      g.people[id].unit = null;
    }
    const person = e.profiles[id];
    person.executive = i;
    person.career.push(
      "第" +
        (week + 1) +
        "週 " +
        g.companies[i].name +
        " 代表就任（" +
        source +
        "）",
    );
    if (old.person != null) {
      const prev = e.profiles[old.person];
      if (prev?.executive === i) {
        delete prev.executive;
        if (prev.employer === i) {
          leaveFirm(g, old.person, i);
          prev.employer = null;
        }
        if (!prev.retired) {
          prev.retired = true;
          e.retirees = (e.retirees ?? 0) + 1;
        }
        prev.career.push(
          "第" + week + "週 " + g.companies[i].name + " 代表退任・引退",
        );
      }
    }
    (f.formerExecutives ??= []).push({
      ...old,
      tenure: old.tenure && { ...old.tenure },
      retiredWeek: week,
      reason: "年齢による引退",
    });
    const next = {
      name: g.people[id].name,
      age: person.age,
      strategy: strategyFor(g, i, id),
      person: id,
      tenure: {
        from: week + 1,
        to: week + 1,
        peak:
          staff[i].length +
          Number(source === "社外招へい") -
          Number(old.person != null && staff[i].includes(old.person)),
      },
    };
    f.ceo = { ...next, retirementAge: retirementAge(g, i, next) };
    const m = (b.management ??= {
      specialty: f.products[0] == null ? "新興" : field(g.items[f.products[0]]),
      events: [],
    });
    m.events.push({
      week,
      text:
        "代表交代、" +
        old.name +
        "が引退し" +
        next.name +
        "が就任（" +
        source +
        "）。新体制は" +
        next.strategy,
      people: [old.person, id].filter((x): x is number => x != null),
    });
  }
}
