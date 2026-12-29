import type { Game, Unit } from "./types";
import { roles, random } from "./catalog";
import {
  managerOf,
  leadership,
  clamp,
  staffCount,
  entrant,
  type Group,
} from "./economy";
function log(g: Game, id: number, event: string) {
  if (g.economy.profiles[id].career.length >= 40)
    g.economy.profiles[id].career.splice(1, 1);
  g.economy.profiles[id].career.push("第" + g.week + "週 " + event);
}
export function syncStaff(u: Unit) {
  if (!u.ids.length) {
    u.task = null;
    u.status = "人員不足";
  } else if (u.status === "人員不足") u.status = "待機中";
}
function detach(g: Game, id: number) {
  for (const u of g.units)
    if (u.ids.includes(id)) {
      u.ids = u.ids.filter((x) => x !== id);
      syncStaff(u);
    }
  const office = managerOf(g, id);
  if (office) office.manager = null;
  g.people[id].unit = null;
}
export function minimum(g: Game, id: number, job: number) {
  const p = g.economy.profiles[id],
    salary = g.people[id].salary;
  const prospects =
    p.employer != null && g.economy.firms[p.employer].history.at(-1)!.profit > 0
      ? 1
      : 0;
  const premium =
    p.employer == null
      ? 0
      : Math.ceil(p.loyalty / 40 + p.satisfaction / 50) + prospects;
  return Math.max(
    1,
    salary +
      premium -
      (job === p.preference ? 1 : 0) -
      Math.floor(g.brand / 40) -
      Number(!!g.economy.listed),
  );
}
export function join(g: Game, id: number, salary: number, job: number) {
  const person = g.people[id],
    p = g.economy.profiles[id];
  if (person.hired || p.retired || p.founder) throw Error("採用対象外です");
  if (!Number.isInteger(salary) || salary < minimum(g, id, job))
    throw Error("提示条件を見直してください");
  p.employer = null;
  p.job = job;
  p.loyalty = 55;
  p.satisfaction = 75;
  person.salary = salary;
  person.hired = true;
  log(g, id, "自社入社・" + roles[job]);
}
export type Action = "評価" | "昇給" | "昇進" | "降格" | "異動";
export function personnel(g: Game, id: number, action: Action, value: number) {
  const p = g.economy.profiles[id],
    person = g.people[id];
  if (!person.hired) throw Error("在籍していません");
  switch (action) {
    case "評価":
      person.known = true;
      break;
    case "昇給":
      person.salary++;
      p.satisfaction = clamp(p.satisfaction + 10);
      break;
    case "昇進":
      p.rank = Math.min(5, p.rank + 1);
      break;
    case "降格":
      p.rank = Math.max(1, p.rank - 1);
      p.satisfaction = clamp(p.satisfaction - 10);
      break;
    case "異動":
      if (g.units[value]?.ids.includes(id)) return;
      detach(g, id);
      if (value >= 0) {
        const u = g.units[value];
        u.ids.push(id);
        syncStaff(u);
        person.unit = u.name;
        p.job = u.role;
      }
      break;
  }
  log(g, id, action + " " + (person.unit || "") + " 等級" + p.rank);
}
export function organize(g: Game, index: number, group: Group) {
  const { name, division, children, manager } = group;
  const groups = g.economy.groups;
  if (
    !name.trim() ||
    groups.some((a, i) => i !== index && a.name === name.trim())
  )
    throw Error("組織名を確認してください");
  if (
    index > groups.length ||
    index < 0 ||
    (groups[index] && groups[index].division !== division) ||
    children.length < 2 ||
    new Set(children).size !== children.length ||
    children.some(
      (id) =>
        (division ? !groups[id] || groups[id].division : !g.units[id]) ||
        groups.some(
          (a, i) =>
            i !== index && a.division === division && a.children.includes(id),
        ),
    )
  )
    throw Error("未所属の組織を2つ以上選択してください");
  if (manager != null) {
    if (
      !g.people[manager]?.hired ||
      groups.some((a, i) => i !== index && a.manager === manager)
    )
      throw Error("管理職を確認してください");
    detach(g, manager);
    log(g, manager, name + " 管理職就任");
  }
  groups[index] = { name: name.trim(), division, children, manager };
}
export function careers(g: Game) {
  const e = g.economy,
    events: string[] = [];
  const vacancy = random(g, e.firms.length);
  const available = e.profiles.flatMap((p, id) =>
    !p.retired && !p.founder && !g.people[id].hired && p.employer == null
      ? [id]
      : [],
  );
  e.wage = clamp(
    4 + Math.round((48 - available.length) / 7) + random(g, 3) - 1,
    3,
    9,
  );
  if (available.length < 40) {
    entrant(g, null);
    e.profiles.at(-1)!.age = 20;
  }
  if (
    available.length &&
    staffCount(g, vacancy) < e.firms[vacancy].plants * 3 + 6
  ) {
    const job = random(g, 6);
    const score = (id: number) =>
      g.people[id].skills[job] +
      (e.profiles[id].preference === job ? 20 : 0) -
      g.people[id].salary * 4;
    const id = available.sort((a, b) => score(b) - score(a))[0];
    const p = e.profiles[id];
    const candidate = g.people[id];
    const offer =
      e.wage +
      Number(e.firms[vacancy].history.at(-1)!.profit > 0) +
      Number(job === p.preference);
    if (offer >= candidate.salary) {
      p.job = job;
      p.employer = vacancy;
      candidate.salary = offer;
      p.satisfaction = 75;
      p.loyalty = 55;
      log(g, id, g.companies[vacancy].name + " 入社");
    }
  }
  for (const [id, p] of e.profiles.entries()) {
    const person = g.people[id];
    if (p.retired || p.founder) continue;
    if (g.week % 52 === 0) {
      p.age++;
      person.skills = person.skills.map((v) =>
        clamp(v + (p.age > 55 ? -1 : p.age < 30 ? 1 : 0)),
      );
    }
    const office = managerOf(g, id);
    const u = person.hired
      ? g.units.find((u) => u.ids.includes(id))
      : undefined;
    const working =
      office ||
      (u?.task && !/不足|なし|解除待ち/.test(u.status || "")) ||
      p.employer != null;
    if (u) p.job = u.role;
    if (!working && !person.hired && p.age < 65) {
      person.salary = clamp(
        person.salary + Math.sign(e.wage - person.salary),
        2,
        10,
      );
      continue;
    }
    const fit = p.preference === p.job;
    const environment =
      person.salary -
      e.wage +
      (fit ? 2 : 0) +
      (working ? 0 : -2) +
      Number(p.rank >= 3);
    p.satisfaction = clamp(p.satisfaction + Math.sign(environment));
    p.loyalty = clamp(p.loyalty + Math.sign(p.satisfaction - 55));
    p.motivation = Math.round((p.satisfaction + p.diligence) / 2);
    if (working) {
      p.experience++;
      if (person.hired && !office && !p.revealed.includes(p.job))
        p.revealed.push(p.job);
      const difficulty = office
        ? office.children.length * 12
        : u?.task?.role === 0
          ? 85
          : 60;
      const aptitude = office ? p.aptitude : p.sense;
      const chance =
        ((p.growth +
          aptitude +
          p.motivation +
          p.diligence +
          50 -
          Math.abs(difficulty - person.skills[p.job])) *
          (u ? leadership(g, u) : 1)) /
        25;
      if (random(g, 100) < chance) {
        if (office) p.management = clamp(p.management + 1);
        else person.skills[p.job] = clamp(person.skills[p.job] + 1);
        p.knowledge = clamp(p.knowledge + 1);
      }
    }
    const retire = p.age >= 65;
    const independent =
      p.experience >= 52 && p.personality === "独立型" && random(g, 500) === 0;
    const quit = p.satisfaction < 35 && random(g, 10) === 0;
    const poach =
      (!person.hired || p.experience >= 13) &&
      g.week % 4 === 0 &&
      p.employer !== vacancy &&
      random(g, 100) < 3 &&
      e.wage +
        2 +
        Number(person.skills[p.job] >= 85) +
        (fit ? 0 : 1) +
        Number(e.firms[vacancy].history.at(-1)!.profit > 0) >
        person.salary + Math.floor((p.loyalty + p.satisfaction) / 50);
    if (!retire && !independent && !quit && !poach) continue;
    const tracked = person.hired || p.former;
    if (person.hired) {
      detach(g, id);
      person.hired = false;
      p.former = true;
    }
    p.employer = null;
    let event = "退職";
    if (retire) {
      p.retired = true;
      event = "引退";
    } else if (independent) {
      p.founder = person.name + "企画";
      event = "独立・" + p.founder;
    } else if (poach) {
      p.employer = vacancy;
      person.salary = e.wage + 2;
      p.satisfaction = 75;
      p.loyalty = 50;
      event = g.companies[vacancy].name + "へ転職";
    }
    log(g, id, event);
    if (tracked) events.push(person.name + "　" + event);
  }
  return events;
}
