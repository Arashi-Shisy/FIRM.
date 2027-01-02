import { recruitmentFee } from "./activityCosts";
import { requirePlayableMoneyWorld } from "./money";
import { recordRecruitmentMilestone } from "./careerMilestones";
import {
  applicantAssessment,
  applicantProductFit,
  employeeRoleFit,
  viewerCompany,
} from "./personnelKnowledge";
import {
  applicantQueueCapacity,
  matchesExperience,
  experiencePreference,
  recruitmentCategories,
  type RecruitmentCriteria,
} from "./recruitmentCriteria";
import { companyUnitCategories } from "./workSpecialization";
import { seedPriorCareer } from "./careerExperience";
import { openingsByLoss, vacant } from "./workforce";
import { fame, finished } from "./publicity";
import { random, roles } from "./catalog";
import { join, minimum } from "./careers";
import { clamp, entrant } from "./economy";
import { A, playerPost } from "./accounting";
import type { Game, Unit, Task } from "./types";

export const methods = ["中途採用", "新卒採用", "ヘッドハンティング"];
export type Campaign = {
  mode: number;
  job: number;
  shares?: number[];
  placements?: number[];
  goal: number; // NPC internal staffing target or graduate target; not a manual mid-career quota.
  openEnded?: boolean;
  criteria?: RecruitmentCriteria;
  pay: number;
  target?: number;
  source?: number;
  weeks: number;
  cost: number;
  ability: number;
  offers: number[];
  hires: number[];
  result?: string;
};
export const singleRole = (job: number) =>
  roles.map((_, j) => (j === job ? 100 : 0));

// Largest remainders, with stable role order for equal fractions.
export function allocate(goal: number, weights: number[]) {
  const sum = weights.reduce((a, b) => a + b, 0);
  const counts = weights.map((w) => Math.floor((goal * w) / sum));
  const order = weights
    .map((w, j) => ({ j, r: (goal * w) % sum }))
    .sort((a, b) => b.r - a.r);
  const left = goal - counts.reduce((a, b) => a + b, 0);
  for (const { j } of order.slice(0, left)) counts[j]++;
  return counts;
}
export function migratePlans(units: Unit[], manual = false) {
  for (const u of units)
    for (const task of [u.task, u.vacancy]) {
      const c = task?.role === 4 ? task.campaign : undefined;
      if (manual && c?.mode === 0 && !c.result) c.openEnded = true;
      if (c?.mode === 1 && c.shares?.length === 6) c.shares.push(0);
      if (c?.placements?.length === 6) c.placements.push(0);
      if (c?.mode === 1 && !c.shares) {
        c.shares = singleRole(c.job);
        c.placements = allocate(c.hires.length, c.shares);
      }
    }
}
export function recruitment(
  g: Game,
  mode: number,
  job: number,
  goal: number,
  pay: number,
  target?: number,
  shares: number[] = singleRole(job),
  criteria?: RecruitmentCriteria,
  openEnded = false,
): Extract<Task, { role: 4 }> {
  if (
    !methods[mode] ||
    !roles[job] ||
    ![mode, job, goal, pay].every(Number.isInteger) ||
    goal < 1 ||
    goal > 100 ||
    pay < (g.industrial ? 5 : 1) ||
    pay > 100
  )
    throw Error("職種・人数・提示年収を確認してください");
  if (
    criteria != null &&
    (mode !== 0 ||
      !["any", "preferred", "required"].includes(criteria.experience) ||
      (criteria.category != null &&
        !recruitmentCategories(g, job as import("./types").Role).includes(
          criteria.category,
        )) ||
      (criteria.experience !== "any" && !criteria.category))
  )
    throw Error("経験品目・経験条件を確認してください");
  if (shares.length === 6) shares = [...shares, 0];
  if (
    mode === 1 &&
    (shares.length !== roles.length ||
      !shares.every((w) => Number.isInteger(w) && w >= 0) ||
      shares.reduce((a, b) => a + b, 0) !== 100)
  )
    throw Error("配属予定割合は合計100%にしてください");
  const p = target == null ? undefined : g.economy.profiles[target];
  if (
    mode === 2 &&
    (!p ||
      p.retired ||
      p.founder ||
      p.executive != null ||
      (!g.people[target!].hired && p.employer == null))
  )
    throw Error("在籍中の人材を指名してください");
  return {
    role: 4,
    label:
      mode === 1
        ? methods[1] + "・目標" + goal + "名"
        : methods[mode] + "・" + roles[job],
    campaign: {
      mode,
      job,
      ...(mode === 1
        ? { shares: [...shares], placements: roles.map(() => 0) }
        : {}),
      goal: mode === 2 ? 1 : goal,
      ...(mode === 0 && openEnded ? { openEnded: true } : {}),
      ...(mode === 0 && criteria ? { criteria: { ...criteria } } : {}),
      pay,
      target,
      source: p?.employer ?? undefined,
      weeks: 0,
      cost: 0,
      ability: 0,
      offers: [],
      hires: [],
    },
  };
}
export function progress(g: Game, c: Campaign, s: number) {
  requirePlayableMoneyWorld(g);
  if (c.result) return summary(c);
  const fee = recruitmentFee(c.mode, g.moneyUnit);
  if (g.cash < fee) return "活動費不足";
  playerPost(g, A.Admin, A.Cash, fee);
  c.cost += fee;
  c.ability = (c.ability * c.weeks + s) / (c.weeks + 1);
  c.weeks++;
  return summary(c);
}
export function summary(c: Campaign) {
  return (
    (c.result ??
      (c.mode === 2
        ? "交渉 " + c.weeks + " / 4週"
        : c.weeks +
          "週・採用 " +
          c.hires.length +
          (c.mode === 0 && c.openEnded ? "" : "/" + c.goal) +
          "名" +
          (c.mode === 0 ? "・応募 " + c.offers.length + "名" : ""))) +
    "・累計 " +
    c.cost +
    "万円"
  );
}
export function seeking(g: Game, i: number) {
  const p = g.economy.profiles[i];
  return (
    !!p &&
    !p.retired &&
    !p.founder &&
    p.executive == null &&
    !g.people[i].hired &&
    p.employer == null
  );
}
type Bid = { c: Campaign; id: number | null; score: number; u: Unit };
function resolve(
  g: Game,
  { c, id, score, u }: Bid,
  pool: number[],
  moved: Set<number>,
) {
  const e = g.economy;
  if (c.mode === 2) {
    const i = c.target!,
      p = e.profiles[i];
    if (
      moved.has(i) ||
      p.retired ||
      p.founder ||
      p.executive != null ||
      (c.source == null ? !g.people[i].hired : p.employer !== c.source)
    )
      c.result = "交渉終了・所属変更";
    else if (c.weeks >= 4) {
      const floor = minimum(g, i, c.job, id);
      const chance = clamp(
        35 +
          score * 0.38 +
          (c.pay - floor) * 7 -
          (p.loyalty + p.satisfaction) * 0.23,
        5,
        95,
      );
      if (c.pay >= floor && random(g, 100) < chance) {
        join(g, i, c.pay, c.job, id);
        moved.add(i);
        c.hires.push(i);
        c.result = g.people[i].name + " 入社";
        recordRecruitmentMilestone(
          g,
          u,
          c,
          id == null ? g.name : g.companies[id].name,
        );
      } else c.result = g.people[i].name + " 辞退";
    }
  } else {
    c.offers = c.offers.filter(
      (i) =>
        seeking(g, i) &&
        c.pay >= minimum(g, i, c.job, id) &&
        matchesExperience(g, i, c.job as import("./types").Role, c.criteria),
    );
    const count = c.openEnded
      ? applicantQueueCapacity(c.ability)
      : Math.min(20, c.goal * 2 + 2);
    // A targeted manual job posting reaches the relevant CVs instead of blindly
    // drawing from all 150 markets. Keep the weekly recruiter search budget.
    const role = c.job as import("./types").Role;
    const targetPool =
      c.openEnded && c.criteria?.category && c.criteria.experience !== "any"
        ? pool.filter((i) =>
            c.criteria!.experience === "required"
              ? matchesExperience(g, i, role, c.criteria)
              : experiencePreference(g, i, role, c.criteria) > 0,
          )
        : undefined;
    const searchPool =
      c.criteria?.experience === "required" && targetPool ? targetPool : pool;
    for (
      let n = 0;
      n < Math.min(searchPool.length, 6 + Math.floor(score / 4)) &&
      c.offers.length < count;
      n++
    ) {
      const candidates =
        c.criteria?.experience === "preferred" &&
        targetPool?.length &&
        n % 2 === 0
          ? targetPool
          : searchPool;
      const i = candidates[random(g, candidates.length)],
        p = e.profiles[i];
      if (
        !seeking(g, i) ||
        c.offers.includes(i) ||
        c.pay < minimum(g, i, c.job, id) ||
        !matchesExperience(g, i, c.job as import("./types").Role, c.criteria)
      )
        continue;
      if (p.preference !== c.job && g.people[i].skills[c.job] < 65) continue;
      if (
        random(g, 100) >
        score * 0.5 +
          20 +
          6 * (c.pay - e.wage) +
          experiencePreference(
            g,
            i,
            c.job as import("./types").Role,
            c.criteria,
          )
      )
        continue;
      c.offers.push(i);
    }
    const records =
      id == null ? undefined : (e.firms[id].business!.known ??= []);
    for (const i of c.offers) {
      if (
        (records ? records.includes(i) : g.people[i].known) ||
        random(g, 100) >= Math.max(10, c.ability)
      )
        continue;
      if (records) records.push(i);
      else g.people[i].known = true;
    }
    if (
      id != null &&
      id !== g.controlledId &&
      !e.firms[id].business?.direct &&
      c.offers.length
    ) {
      const opening = openingsByLoss(g, id, e.firms[id].business!.units).find(
        (v) => v.role === c.job,
      );
      const categories = opening ? companyUnitCategories(g, id, opening) : [];
      const rating = (i: number) =>
        applicantProductFit(
          g,
          id,
          i,
          c.job as import("./types").Role,
          categories,
          c.ability,
        );
      const i = c.offers.sort((a, b) => rating(b) - rating(a))[0];
      join(g, i, c.pay, c.job, id);
      c.hires.push(i);
      c.offers.shift();
      if (c.hires.length >= c.goal) {
        c.result = "採用完了 " + c.hires.length + "名";
        recordRecruitmentMilestone(g, u, c, g.companies[id].name);
      }
    }
  }
  u.status = summary(c);
}
function intake(g: Game, bids: Bid[], employed: number) {
  const e = g.economy;
  if (g.week % 52 !== 1 || g.week <= 1 || (e.lastIntake ?? 0) >= g.week) return;
  e.lastIntake = g.week;

  const total = Math.max(
    1,
    Math.round(
      employed * 0.03 * (0.7 + (0.3 * e.demand) / 100) +
        Math.min(employed * 0.01, (e.retirees ?? 0) * 0.25),
    ),
  );
  e.retirees = 0;
  const batch = (e.graduates = {
    week: g.week,
    total,
    hired: 0,
    own: [] as number[],
  });
  const cohort: number[] = [];
  for (let n = 0; n < total; n++) {
    entrant(g, null);
    const i = g.people.length - 1,
      p = e.profiles[i],
      person = g.people[i];
    p.age = 22;
    p.experience = 0;
    p.graduation = 2026 + Math.floor(g.week / 52);
    seedPriorCareer(g, i);
    p.knowledge = 20 + random(g, 31);
    p.management = 15 + random(g, 36);
    person.skills = person.skills.map(
      (s, j) => Math.round(s * 0.52) + (j === p.preference ? 10 : 0),
    );
    person.salary = Math.max(g.industrial ? 5 : 2, e.wage - 3 + random(g, 3));
    p.career = [2026 + Math.floor(g.week / 52) + "年度 新卒・求職中"];
    cohort.push(i);
  }
  const ranked = roles.map((_, job) => {
    const quality = (i: number) =>
      applicantAssessment(g, -1, i, job as import("./types").Role, 35).value +
      (e.profiles[i].preference === job ? 12 : 0);
    return [...cohort].sort((a, b) => quality(b) - quality(a));
  });
  const taken = new Set<number>();
  const slots = bids
    .flatMap((b) =>
      allocate(b.c.goal, b.c.shares ?? singleRole(b.c.job)).flatMap(
        (count, job) =>
          Array.from({ length: count }, () => ({
            b,
            job,
            rank: b.score + random(g, 65),
          })),
      ),
    )
    .sort((a, b) => b.rank - a.rank);
  for (const {
    b: { c, id, score },
    job,
  } of slots) {
    if (taken.size === total) break;
    if (random(g, 100) >= clamp(score * 0.78, 3, 98)) continue;
    // A shared, coarse exam shortlist keeps cohort selection bounded. The
    // employer interviews the first affordable 16 candidates independently.
    const shortlist: number[] = [];
    for (const candidate of ranked[job]) {
      if (!taken.has(candidate) && minimum(g, candidate, job, id) <= c.pay)
        shortlist.push(candidate);
      if (shortlist.length === 16) break;
    }
    const company = id ?? viewerCompany(g);
    const quality = (person: number) =>
      applicantAssessment(
        g,
        company,
        person,
        job as import("./types").Role,
        c.ability,
      ).value + (e.profiles[person].preference === job ? 12 : 0);
    const i = shortlist.reduce<number | undefined>(
      (best, person) =>
        best == null || quality(person) > quality(best) ? person : best,
      undefined,
    );
    if (i == null) continue;
    taken.add(i);
    join(g, i, c.pay, job, id);
    (c.placements ??= roles.map(() => 0))[job]++;
    e.profiles[i].career[0] = 2026 + Math.floor(g.week / 52) + "年度 新卒入社";
    c.hires.push(i);
    batch.hired++;
    if (id == null) batch.own.push(i);
  }
  // Latent potential is independent of the bid and initial assessment.
  for (let i = g.people.length - total; i < g.people.length; i++) {
    rollPotential(g, i);
  }
  for (const { c, u, id } of bids) {
    c.result = "新卒入社 " + c.hires.length + "/" + c.goal + "名";
    recordRecruitmentMilestone(
      g,
      u,
      c,
      id == null ? g.name : g.companies[id].name,
    );
    u.status = summary(c);
  }
}
export function rollPotential(g: Game, i: number) {
  const p = g.economy.profiles[i];
  if (random(g, 500) === 0) {
    p.genius = true;
    p.growth = 100;
  }
}
const department = (u: Unit) =>
  u.role === 4 && (u.name === "採用戦略室" || u.name === "緊急中途採用");
export function hiringGoal(
  gap: number,
  ability: number,
  cash: number,
  pay: number,
  reserve: number,
) {
  return Math.max(
    0,
    Math.min(
      gap,
      1 + Math.floor(ability / 30),
      Math.floor(cash / (Math.max(1, pay) * reserve)),
    ),
  );
}
export function recruitingRound(g: Game) {
  const e = g.economy,
    pool: number[] = [],
    staff: number[][] = e.firms.map(() => []),
    workers: number[] = [];
  for (const [i, p] of e.profiles.entries()) {
    if (seeking(g, i)) pool.push(i);
    else if (p.employer != null || g.people[i].hired) {
      if (p.executive == null) workers.push(i);
      if (p.employer != null) staff[p.employer].push(i);
    }
  }
  // Only exceptional shortages bring in mid-career newcomers between cohorts.
  if (
    g.week % 52 !== 1 &&
    pool.length < workers.length * 0.04 &&
    random(g, 4) === 0
  ) {
    entrant(g, null);
    seedPriorCareer(g, g.people.length - 1);
    pool.push(g.people.length - 1);
  }
  const grads: Bid[] = [],
    active: Bid[] = [];
  function collect(
    units: Unit[],
    id: number | null,
    recognition: number,
    profit: number,
    history: { sales: number }[],
  ) {
    for (const u of units) {
      const c = u.task?.role === 4 ? u.task.campaign : undefined;
      if (!c || c.result || !u.ids.length || !c.weeks) continue;
      if (u.status === "活動費不足" && !(c.mode === 1 && g.week % 52 === 1))
        continue;
      if (
        id != null &&
        id !== g.controlledId &&
        !e.firms[id].business?.direct &&
        department(u) &&
        c.mode !== 1 &&
        !units.some((v) => v.role === c.job && vacant(v))
      ) {
        c.result = "配置済みのため募集終了";
        continue;
      }
      if (
        id != null &&
        id !== g.controlledId &&
        !e.firms[id].business?.direct &&
        department(u)
      ) {
        if (c.mode === 0)
          c.goal = Math.min(
            c.goal,
            c.hires.length +
              units.filter((v) => v.role === c.job && vacant(v)).length,
          );
        const balance = e.firms[id].book.balance;
        const wageBill = staff[id].reduce(
          (sum, j) => sum + g.people[j].salary,
          0,
        );
        if (
          balance[A.Cash] + balance[A.Payable] <
          wageBill + c.goal * c.pay * 8
        ) {
          c.result = "資金不足で募集終了";
          continue;
        }
        if (c.mode === 1 && g.week % 52 === 1 && c.shares) {
          const openings = allocate(c.goal, c.shares).map((n, r) =>
            Math.min(n, units.filter((v) => v.role === r && vacant(v)).length),
          );
          c.goal = openings.reduce((a, b) => a + b, 0);
          if (!c.goal) {
            c.result = "配置済みのため募集終了";
            continue;
          }
          c.shares = allocate(100, openings);
        }
      }
      const recent = history.slice(-4).reduce((n, h) => n + h.sales, 0);
      const prior = history.slice(-8, -4).reduce((n, h) => n + h.sales, 0);
      const growth =
        history.length >= 8
          ? clamp((10 * (recent - prior)) / Math.max(1, prior), -10, 10)
          : 0;
      const score =
        c.ability * 0.55 +
        recognition * 0.3 +
        (c.pay - e.wage) * 6 +
        (profit > 0 ? 10 : 0) +
        Math.min(40, c.weeks) +
        (c.mode === 2 ? growth : 0);
      (c.mode === 1 ? grads : active).push({ c, id, score, u });
    }
  }
  if (g.book?.failed == null)
    collect(g.units, null, fame(g), g.history.at(-1)?.net ?? 0, g.history);
  for (const [i, f] of e.firms.entries())
    if (f.book.failed == null)
      collect(
        f.business!.units,
        i,
        fame(f.business!),
        f.history.at(-1)?.profit ?? 0,
        f.history,
      );
  const moved = new Set<number>();
  for (const b of active.sort((a, b) => b.score - a.score)) {
    if (b.u.task?.role === 4 && b.u.task.campaign === b.c)
      resolve(g, b, pool, moved);
  }
  intake(
    g,
    grads.filter((b) => b.u.task?.role === 4 && b.u.task.campaign === b.c),
    workers.length,
  );
  for (const [i, f] of e.firms.entries()) {
    if (f.book.failed != null || i === g.controlledId || f.business?.direct)
      continue;
    const b = f.business!,
      units = b.units;
    const departments = units.filter(department);
    for (const hr of departments) {
      if (
        hr?.task?.role === 4 &&
        hr.task.campaign &&
        (hr.task.campaign.result ||
          (hr.task.campaign.mode === 0 && hr.task.campaign.weeks >= 13))
      ) {
        const a = hr.task.campaign;
        if (b.management?.staffing) {
          b.management.failures = a.hires.length
            ? 0
            : (b.management.failures ?? 0) + 1;
          b.management.events.push({
            week: g.week,
            text:
              methods[a.mode] +
              "・" +
              (a.result ?? "募集期間終了") +
              "（" +
              a.hires.length +
              "名）",
          });
        }
        hr.ids = [];
        hr.task = null;
        hr.status = "待機中";
      }
    }
    const graduate = departments.some(
      (u) => u.task?.role === 4 && u.task.campaign?.mode === 1,
    );
    if (
      departments.some(
        (u) => u.vacancy || (u.task?.role === 4 && u.task.campaign?.mode !== 1),
      )
    )
      continue;
    let hr = departments.find((u) => !u.task && !u.vacancy);
    if (
      !b.management?.staffing ||
      (g.week % 13 !== 1 && !(g.week % 4 === 1 && units.some(vacant)))
    )
      continue;
    const plan = b.management.staffing;
    const weights = plan.map((p, r) =>
      Math.min(
        p.graduates,
        units.filter((u) => u.role === r && vacant(u)).length +
          units
            .filter((u) => u.role === r)
            .flatMap((u) => u.ids)
            .filter((j) => e.profiles[j].age === 64).length,
      ),
    );
    const gradsNeeded =
      !graduate && g.week % 52 >= 27 ? weights.reduce((a, b) => a + b, 0) : 0;
    const style = f.ceo.strategy,
      growth = style === "成長投資",
      tech = style === "技術重視";
    const shortage = openingsByLoss(g, i, units).find(
      (u) =>
        u.role !== 4 &&
        !units.some(
          (v) =>
            v.task?.role === 4 &&
            v.task.campaign?.mode !== 1 &&
            v.task.campaign?.job === u.role &&
            !v.task.campaign.result,
        ),
    );
    if (!shortage && !gradsNeeded) continue;
    const payroll = staff[i].reduce((s, j) => s + g.people[j].salary, 0);
    const commitments = e.contracts.reduce(
      (s, d) =>
        s +
        (d.buyer === i && (d.status === "pending" || d.status === "active")
          ? d.price * d.count
          : 0),
      0,
    );
    const reserve = style === "堅実経営" ? 26 : 10;
    if (
      f.book.balance[A.Cash] + f.book.balance[A.Payable] - commitments <
      (payroll + (1 + Math.max(1, gradsNeeded)) * (e.wage + 2) + 4) * reserve
    )
      continue;
    const busy = new Set(units.flatMap((u) => u.ids));
    for (const a of b.groups) if (a.manager != null) busy.add(a.manager);
    const free = staff[i].filter(
      (j) =>
        !busy.has(j) &&
        e.profiles[j].employer === i &&
        e.profiles[j].executive == null,
    );
    if (shortage && free.length) continue;
    const donor = units.find((u) => u.ids.length > 1 && u.role !== 0);
    let recruiter =
      free.sort(
        (a, b) =>
          employeeRoleFit(g, i, b, 4, []) - employeeRoleFit(g, i, a, 4, []),
      )[0] ?? donor?.ids.pop();
    // Growing firms may fill a dedicated HR post from the same public job board.
    if (
      recruiter == null &&
      g.industrial &&
      (gradsNeeded || shortage) &&
      pool.length
    ) {
      const offset = random(g, pool.length);
      for (let n = 0; n < Math.min(pool.length, 25); n++) {
        const j = pool[(offset + n) % pool.length];
        if (
          !seeking(g, j) ||
          e.profiles[j].preference !== 4 ||
          minimum(g, j, 4, i) > e.wage
        )
          continue;
        join(g, j, e.wage, 4, i);
        recruiter = j;
        break;
      }
    }
    if (recruiter == null && shortage) {
      const spare = units.find(
        (u) =>
          u.ids.length &&
          ((u.task?.role === 0 && u.task.done && !b.management?.project) ||
            (u.task?.role === 5 && finished(u.task))),
      );
      if (spare) {
        recruiter = spare.ids.pop()!;
        if (!spare.ids.length) spare.task = null;
      }
    }
    if (recruiter == null) continue;
    if (!hr) {
      hr = { role: 4, name: graduate ? "緊急中途採用" : "採用戦略室", ids: [] };
      units.push(hr);
    }
    hr.ids = [recruiter];
    delete hr.vacancy;
    const job = gradsNeeded
      ? weights.indexOf(Math.max(...weights))
      : shortage!.role;
    let mode = gradsNeeded ? 1 : 0;
    let target: number | undefined;
    if (
      !gradsNeeded &&
      (tech || growth || (b.management.failures ?? 0) > 0) &&
      workers.length &&
      random(g, 100) < 35
    ) {
      const categories = shortage ? companyUnitCategories(g, i, shortage) : [];
      let best = -Infinity;
      for (let n = 0; n < 30; n++) {
        const j = workers[random(g, workers.length)];
        if (
          e.profiles[j].employer !== i &&
          applicantAssessment(
            g,
            i,
            j,
            job as import("./types").Role,
            g.people[recruiter].skills[4],
          ).value >= 85 &&
          !moved.has(j)
        ) {
          const score = applicantProductFit(
            g,
            i,
            j,
            job as import("./types").Role,
            categories,
            g.people[recruiter].skills[4],
          );
          if (score > best) {
            best = score;
            target = j;
            mode = 2;
          }
          if (!categories.length || score >= 95) break;
        }
      }
    }
    const pay =
      target != null
        ? minimum(g, target, job, i) + 1
        : e.wage +
          Number(growth || tech) +
          Math.min(2, b.management.failures ?? 0) -
          Number(mode === 1);
    const budget =
      f.book.balance[A.Cash] +
      f.book.balance[A.Payable] -
      commitments -
      (payroll + 4 + (staff[i].includes(recruiter) ? 0 : e.wage)) * reserve;
    const goal =
      mode === 1
        ? Math.min(100, gradsNeeded)
        : hiringGoal(
            mode === 2
              ? 1
              : units.filter((u) => vacant(u) && u.role === job).length,
            g.people[recruiter].skills[4],
            budget,
            pay,
            reserve,
          );
    if (!goal) {
      hr.ids = [];
      continue;
    }
    const wanted =
      shortage && mode === 0 ? companyUnitCategories(g, i, shortage) : [];
    hr.task = recruitment(
      g,
      mode,
      job,
      goal,
      Math.min(100, pay),
      target,
      mode === 1 ? allocate(100, weights) : undefined,
      mode === 0 &&
        wanted.length === 1 &&
        recruitmentCategories(g, job as import("./types").Role).includes(
          wanted[0],
        )
        ? { category: wanted[0], experience: "preferred" }
        : undefined,
    );
    const teams = units.filter((u) => department(u) && u.task).length;
    plan[4] = { units: teams, people: teams, gap: 0, graduates: 0 };
    b.management.events.push({
      week: g.week,
      text:
        hr.task.label +
        "を開始。" +
        (mode === 1 ? "翌年度の不足見込み" : "配置後も欠員が継続") +
        "、週給" +
        pay +
        "万円",
    });
    hr.status = "次週から稼働";
  }
}
