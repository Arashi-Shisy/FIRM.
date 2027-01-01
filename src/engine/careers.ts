import { recordManagementScale } from "./careerMilestones";
import { changeSalary, reviewNpcPay } from "./salaryReview";
import { aspirationAdjustment } from "./careerAspiration";
import { companyUnitCategories } from "./workSpecialization";
import { applicantProductFit, recruiterAbility } from "./personnelKnowledge";
import { lines } from "./portfolio";
import { publicProduct, preparing } from "./lifecycle";
import { openingsByLoss, recruiting } from "./workforce";
import { isTrade } from "./types";
import { fame } from "./publicity";
import { A } from "./accounting";
import type { Game, Unit } from "./types";
import { roles, random } from "./catalog";
import { managerOf, leadership, clamp, type Group } from "./economy";
export type Assignment = {
  from: number;
  to: number;
  company: number;
  place: string;
  job: string;
  active: number;
  size?: number;
};
export function recordAssignments(g: Game, company: number) {
  const groups = g.economy.groups;
  function record(
    id: number,
    place: string,
    job: string,
    working: boolean,
    size?: number,
  ) {
    const rows = (g.economy.profiles[id].assignments ??= []);
    const last = rows.at(-1);
    if (
      last &&
      last.to === g.week - 1 &&
      last.company === company &&
      last.place === place &&
      last.job === job
    ) {
      last.to = g.week;
      last.active += Number(working);
      if (size != null) {
        recordManagementScale(g, id, g.name, place, last.size ?? 0, size);
        last.size = Math.max(last.size ?? 0, size);
      }
    } else {
      if (size != null) recordManagementScale(g, id, g.name, place, 0, size);
      rows.push({
        from: g.week,
        to: g.week,
        company,
        place,
        job,
        active: Number(working),
        ...(size != null ? { size } : {}),
      });
    }
  }
  const ceo = g.economy.firms[company]?.ceo.person;
  if (ceo != null && g.economy.profiles[ceo]?.executive === company)
    record(ceo, "経営", "代表取締役", true);
  const places = new Map<number, string>();
  for (const [i, a] of groups.entries()) {
    const parent =
      !a.division && groups.find((b) => b.division && b.children.includes(i));
    const name = parent ? parent.name + " / " + a.name : a.name;
    if (!a.division) for (const index of a.children) places.set(index, name);
    if (a.manager == null) continue;
    const teams = a.division
      ? a.children.flatMap((j) => groups[j].children)
      : a.children;
    const size =
      teams.reduce((n, j) => n + g.units[j].ids.length, 0) +
      (a.division
        ? a.children.filter((j) => groups[j].manager != null).length
        : 0);
    record(a.manager, name, a.division ? "事業部長" : "部署長", true, size);
  }
  for (const [i, u] of g.units.entries()) {
    const t = u.task;
    const unfinishedPrivate =
      t?.role === 0 &&
      t.prepareLaunch &&
      (!t.done ||
        !g.items.some((p) => p.own && p.name === t.name && publicProduct(p)));
    const hiddenStock =
      t &&
      (t.role === 3
        ? t.list
        : isTrade(t)
          ? lines(t).map((x) => x.item)
          : t.item != null
            ? [t.item]
            : []
      ).some((i) => preparing(g.items[i]) && !publicProduct(g.items[i]));
    const job =
      roles[u.role] +
      " / " +
      (unfinishedPrivate || hiddenStock ? "未発表製品" : (t?.label ?? "待機"));
    const place = [places.get(i), u.name].filter(Boolean).join(" / ");
    const active =
      !!u.managed ||
      (!!t &&
        !/不足|なし|解除待ち|実施終了|在庫充足|不成立|計画休止|改良限界|対案あり|満了|不一致/.test(
          u.status ?? "",
        ));
    for (const id of u.ids) record(id, place, job, active);
  }
}
function log(g: Game, id: number, event: string) {
  g.economy.profiles[id].career.push("第" + g.week + "週 " + event);
}
export function syncStaff(u: Unit) {
  if (!u.ids.length) {
    if (
      isTrade(u.task) &&
      (u.task.more?.length || lines(u.task).some((t) => t.contractId))
    )
      u.vacancy = u.task;
    u.task = null;
    u.status = "人員不足";
  } else if (isTrade(u.vacancy) && u.vacancy.role === u.role) {
    u.task = u.vacancy;
    delete u.vacancy;
    u.status = u.task.contractId ? "契約対応再開" : "次週から稼働";
  } else if (u.status === "人員不足") u.status = "待機中";
}
export function detach(g: Game, id: number) {
  for (const u of g.units)
    if (u.ids.includes(id)) {
      u.ids = u.ids.filter((x) => x !== id);
      syncStaff(u);
    }
  const office = managerOf(g, id);
  if (office) {
    log(g, id, office.name + " 管理職退任");
    office.manager = null;
  }
  g.people[id].unit = null;
}
export function leaveFirm(g: Game, id: number, employer: number) {
  const b = g.economy.firms[employer].business!;
  for (const u of b.units)
    if (u.ids.includes(id)) {
      u.ids = u.ids.filter((i) => i !== id);
      if (!u.ids.length && u.task && employer !== g.controlledId)
        u.vacancy = u.task;
      syncStaff(u);
    }
  for (const a of b.groups)
    if (a.manager === id) {
      log(g, id, a.name + " 管理職退任");
      if (a.npcRole != null)
        b.management?.events.push({
          week: g.week,
          text: a.name + "の責任者を退任：" + g.people[id].name,
          people: [id],
        });
      a.manager = null;
    }
}
export function minimum(
  g: Game,
  id: number,
  job: number,
  destination: number | null = null,
) {
  const target =
    destination == null ? undefined : g.economy.firms[destination].business;
  const p = g.economy.profiles[id],
    salary = g.people[id].salary;
  const prospects =
    p.employer != null &&
    (g.economy.firms[p.employer].history.at(-1)?.profit ?? 0) > 0
      ? 1
      : 0;
  const premium =
    p.employer == null
      ? 0
      : Math.ceil(p.loyalty / 40 + p.satisfaction / 50) + prospects;
  return Math.max(
    g.industrial ? 5 : 1,
    salary +
      Number(g.people[id].skills[job] >= 85 && g.economy.wage >= salary) +
      premium -
      (job === p.preference ? 1 : 0) -
      Math.floor(fame(target ?? g) / 40) -
      Number(!!(target ? target.listed : g.economy.listed)),
  );
}
export function join(
  g: Game,
  id: number,
  salary: number,
  job: number,
  destination: number | null = null,
) {
  const person = g.people[id],
    p = g.economy.profiles[id];
  if (
    (destination == null ? person.hired : p.employer === destination) ||
    p.retired ||
    p.founder ||
    p.executive != null
  )
    throw Error("採用対象外です");
  if (!Number.isInteger(salary) || salary < minimum(g, id, job, destination))
    throw Error("提示条件を見直してください");
  if (p.employer != null || person.hired)
    log(
      g,
      id,
      (person.hired ? g.name : g.companies[p.employer!].name) + " 退社・転職",
    );
  if (p.employer != null) leaveFirm(g, id, p.employer);
  if (person.hired) {
    detach(g, id);
    p.former = true;
  }
  p.employer = destination;
  p.job = job;
  p.loyalty = 55;
  p.satisfaction = 75;
  person.salary = salary;
  person.hired = destination == null;
  log(
    g,
    id,
    (destination == null ? g.name : g.companies[destination].name) +
      "入社・" +
      roles[job],
  );
}
export type Action = "評価" | "昇給" | "異動";
export function personnel(g: Game, id: number, action: Action, value: number) {
  const p = g.economy.profiles[id],
    person = g.people[id];
  if (!person.hired) throw Error("在籍していません");
  switch (action) {
    case "評価":
      throw Error("能力は実務を通して判明します");
    case "昇給":
      changeSalary(g, id, person.salary + 1);
      return;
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
    default:
      throw Error("人事操作を確認してください");
  }
  log(g, id, [action, person.unit].filter(Boolean).join(" "));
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
    throw Error("配下には未所属の組織を選択してください");
  if (manager != null) {
    if (
      !g.people[manager]?.hired ||
      groups.some((a, i) => i !== index && a.manager === manager)
    )
      throw Error("管理職を確認してください");
    if (groups[index]?.manager !== manager) {
      detach(g, manager);
      log(g, manager, name + " 管理職就任");
    }
  }
  const old = groups[index];
  if (old?.manager != null && old.manager !== manager)
    log(g, old.manager, old.name + " 管理職退任");
  groups[index] = { ...old, name: name.trim(), division, children, manager };
}
export function careers(g: Game) {
  const e = g.economy,
    events: string[] = [];
  const vacancy = random(g, e.firms.length);
  const available = e.profiles.flatMap((p, id) =>
    !p.retired &&
    !p.founder &&
    p.executive == null &&
    !g.people[id].hired &&
    p.employer == null
      ? [id]
      : [],
  );
  const payroll = e.firms.map(() => 0);
  for (const [i, p] of e.profiles.entries())
    if (p.employer != null) payroll[p.employer] += g.people[i].salary;
  const commitments = e.firms.map(() => 0);
  for (const d of e.contracts)
    if (
      d.buyer < e.firms.length &&
      (d.status === "active" || d.status === "pending")
    )
      commitments[d.buyer] += d.price * d.count;
  const employed = e.profiles.reduce(
    (n, p, i) => n + Number(p.employer != null || !!g.people[i].hired),
    0,
  );
  const openings = e.firms.reduce(
    (n, f) =>
      n +
      (f.book.failed == null
        ? f.business!.units.filter(
            (u) => u.vacancy || (u.inbound != null && !u.ids.length),
          ).length
        : 0),
    0,
  );
  const pressure =
    (employed * 0.1 + openings - available.length) /
    Math.max(1, employed * 0.1);
  const target = clamp(
    Math.round((g.industrial ? 8 : 4) + pressure * 3),
    g.industrial ? 6 : 3,
    g.industrial ? 14 : 9,
  );
  if (g.week % 4 === 0) e.wage += Math.sign(target - e.wage);
  if (g.week > 0 && g.week % 13 === 0) {
    const staff = e.firms.map(() => [] as number[]);
    for (const [id, p] of e.profiles.entries())
      if (p.employer != null) staff[p.employer].push(id);
    for (const [company, ids] of staff.entries())
      payroll[company] += reviewNpcPay(
        g,
        company,
        ids,
        payroll[company],
        commitments[company],
      );
  }
  // Rotate first choice across employers. Unfilled jobs compete for the same pool.
  for (let offset = 0; offset < e.firms.length && available.length; offset++) {
    const company = (vacancy + offset) % e.firms.length,
      f = e.firms[company];
    if (
      company === g.controlledId ||
      f.business?.direct ||
      f.book.failed != null
    )
      continue;
    const opening = openingsByLoss(g, company, f.business!.units).find(
      (u) => !recruiting(f.business!.units, u.role),
    );
    if (
      !opening ||
      (g.week % 13 === 0 &&
        f.business!.management?.staffing?.[opening.role].gap) ||
      f.book.balance[A.Cash] +
        f.book.balance[A.Payable] -
        commitments[company] <
        payroll[company] + (e.wage + 2) * 8 ||
      recruiting(f.business!.units, opening.role)
    )
      continue;
    const job = opening.role;
    const categories = companyUnitCategories(g, company, opening);
    const premium =
      f.business!.management?.entry?.reason === "人材不足" ? 1 : 0;
    const hr = recruiterAbility(g, company);
    const score = (id: number) =>
      applicantProductFit(g, company, id, job, categories, hr) +
      (e.profiles[id].preference === job ? 20 : 0) -
      g.people[id].salary * 4;
    // Review a rotating shortlist instead of repeatedly bidding on one unaffordable person.
    const start = (g.week * 31 + company * 17) % available.length;
    let id = -1;
    for (let k = 0; k < Math.min(32, available.length); k++) {
      const j = available[(start + k) % available.length];
      if (
        minimum(g, j, job, company) >
        e.wage +
          Number((f.history.at(-1)?.profit ?? 0) > 0) +
          premium +
          Number(job === e.profiles[j].preference)
      )
        continue;
      if (id < 0 || score(j) > score(id)) id = j;
    }
    if (id < 0) continue;
    const offer =
      e.wage +
      Number((f.history.at(-1)?.profit ?? 0) > 0) +
      premium +
      Number(job === e.profiles[id].preference);
    if (offer >= minimum(g, id, job, company)) {
      join(g, id, offer, job, company);
      available.splice(available.indexOf(id), 1);
      if (f.business!.management?.staffing)
        f.business!.management.events.push({
          week: g.week,
          text: roles[job] + "の欠員を中途採用で補充",
          people: [id],
        });
    }
  }
  const work = new Map<number, { u: Unit; scope: Game }>(),
    offices = new Map<number, Group>();
  function index(scope: Game) {
    for (const u of scope.units)
      for (const id of u.ids) work.set(id, { u, scope });
    for (const group of scope.economy.groups)
      if (group.manager != null) offices.set(group.manager, group);
  }
  index(g);
  for (const f of e.firms)
    if (f.book.failed == null) {
      const b = f.business!;
      index({ ...g, units: b.units, economy: { ...e, groups: b.groups } });
    }

  for (const [id, p] of e.profiles.entries()) {
    const person = g.people[id];
    if (p.employer != null && e.firms[p.employer].book.failed != null) {
      log(
        g,
        id,
        g.companies[p.employer].name +
          (e.firms[p.employer].book.closed
            ? " 自主廃業に伴い離職"
            : " 倒産に伴い離職"),
      );
      leaveFirm(g, id, p.employer);
      p.employer = null;
    }
    if (p.retired || p.founder || p.executive != null) continue;
    if (g.week % 52 === 0) {
      p.age++;
      person.skills = person.skills.map((v) =>
        clamp(v + (p.age > 55 ? -1 : p.age < 30 ? 1 : 0)),
      );
    }
    const office = offices.get(id),
      placement = work.get(id),
      u = placement?.u;
    const working =
      office ||
      !!u?.managed ||
      (u?.task &&
        !/不足|なし|解除待ち|実施終了|在庫充足|不成立/.test(u.status || ""));
    if (u) p.job = u.role;
    if (!working && !person.hired && p.employer == null && p.age < 65) {
      person.salary = clamp(
        person.salary + Math.sign(e.wage - person.salary),
        g.industrial ? 5 : 2,
        g.industrial ? 20 : 10,
      );
      continue;
    }
    if (!working && u && g.week % 13 === 0 && person.skills[p.job] > 60)
      person.skills[p.job]--;
    const fit = p.preference === p.job;
    const environment =
      person.salary - e.wage + (fit ? 2 : 0) + (working ? 0 : -2);
    p.satisfaction = clamp(
      p.satisfaction +
        Math.sign(environment) +
        aspirationAdjustment(g, id, !!working, !!office, fit),
    );
    p.loyalty = clamp(p.loyalty + Math.sign(p.satisfaction - 55));
    p.motivation = Math.round((p.satisfaction + p.diligence) / 2);
    if (working) {
      p.experience++;
      if (!office && (p.job === 2 || p.job === 6))
        (p.tradeWeeks ??= [0, 0])[p.job === 6 ? 1 : 0]++;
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
          (u ? leadership(placement!.scope, u) : 1)) /
        25;
      if (random(g, 100) < chance * (p.genius ? 1.8 : 1)) {
        if (office) p.management = clamp(p.management + 1);
        else person.skills[p.job] = clamp(person.skills[p.job] + 1);
        p.knowledge = clamp(p.knowledge + 1);
      }
    }
    const retire = p.age >= 65;
    const independent =
      p.experience >= 52 && p.personality === "独立型" && random(g, 500) === 0;
    const quit = p.satisfaction < 35 && random(g, 10) === 0;
    if (!retire && !independent && !quit) continue;
    const tracked = person.hired || p.former;
    const formerCompany = person.hired
      ? g.name
      : p.employer != null
        ? g.companies[p.employer].name
        : "";
    if (p.employer != null) leaveFirm(g, id, p.employer);
    if (person.hired) {
      detach(g, id);
      person.hired = false;
      p.former = true;
    }
    p.employer = null;
    let event = "退職";
    if (retire) {
      p.retired = true;
      e.retirees = (e.retirees ?? 0) + 1;
      event = "引退";
    } else if (independent) {
      p.founder = person.name + "企画";
      event = "独立・" + p.founder;
    }
    log(g, id, [formerCompany, event].filter(Boolean).join(" "));
    if (tracked) events.push(person.name + "　" + event);
  }
  return events;
}
