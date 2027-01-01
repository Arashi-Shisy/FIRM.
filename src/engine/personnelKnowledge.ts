import type { Game, Role } from "./types";
import type { Assignment } from "./careers";
import { observedProductAbility } from "./workSpecialization";

const roles = ["開発", "生産", "営業", "小売", "採用", "広報", "調達"];
const bounded = (n: number) => Math.max(0, Math.min(100, n));

export type AbilityObservation =
  | { kind: "unknown" }
  | { kind: "estimate"; low: number; high: number; value: number }
  | { kind: "observed"; value: number };

/** Interview error is stable for the employer, person and subject. Do not
 * consume the simulation RNG (g.seed evolves every week). The stable initial capital seed
 * is preserved by save/restore (legacy fallback: world ID), and never use the clock or render order. */
function bias(g: Game, company: number, person: number, subject: string) {
  let h = 2166136261;
  for (const char of `${g.economy.capitalSeed ?? g.id}/${company}/${person}/${subject}`)
    h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  h ^= h >>> 16;
  h = Math.imul(h, 0x45d9f3b);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

function estimate(
  truth: number,
  uncertainty: number,
  stableBias: number,
): Extract<AbilityObservation, { kind: "estimate" }> {
  // The rounded estimate is not the exact skill. Bound interview error and
  // always report an interval, including with a highly capable interviewer.
  const value = bounded(
    Math.round((truth + stableBias * uncertainty * 0.55) / 5) * 5,
  );
  const low = bounded(
    Math.min(truth, Math.floor((value - uncertainty) / 5) * 5),
  );
  const high = bounded(
    Math.max(truth, Math.ceil((value + uncertainty) / 5) * 5),
  );
  return { kind: "estimate", low, high, value: Math.round((low + high) / 2) };
}

/** A candidate has a role-specific interview estimate, not an omniscient
 * profile. Both player and NPC selection should use this same projection. */
export function applicantAssessment(
  g: Game,
  company: number,
  person: number,
  role: Role,
  recruiterAbility = 0,
) {
  const uncertainty = 20 - (15 * bounded(recruiterAbility)) / 100;
  return estimate(
    g.people[person].skills[role],
    uncertainty,
    bias(g, company, person, `role-${role}`),
  );
}

export function applicantProductFit(
  g: Game,
  company: number,
  person: number,
  role: Role,
  categories: string[],
  recruiterAbility = 0,
) {
  const assessment = applicantAssessment(
    g,
    company,
    person,
    role,
    recruiterAbility,
  );
  // Public career-based fit uses an interview estimate, never latent aptitude.
  return observedProductAbility(g, person, role, categories, assessment.value);
}

/** Count observed working weeks only at the relevant employer. Concurrent
 * assignments cannot create more observed weeks than their calendar span.
 * This uses existing sparse employment history rather than a company×person map. */
function workWeeks(
  rows: Assignment[],
  company: number,
  matches: (row: Assignment) => boolean,
) {
  const spans = rows
    .filter((r) => r.company === company && r.active > 0 && matches(r))
    .map((r) => ({
      from: r.from,
      to: r.to,
      active: Math.min(r.active, r.to - r.from + 1),
    }))
    .filter((r) => r.active > 0)
    .sort((a, b) => a.from - b.from);
  let total = 0,
    start = 0,
    end = -Infinity,
    active = 0;
  for (const r of spans) {
    if (r.from > end) {
      total += Math.min(active, Math.max(0, end - start + 1));
      start = r.from;
      end = r.to;
      active = r.active;
    } else {
      end = Math.max(end, r.to);
      active += r.active;
    }
  }
  return total + Math.min(active, Math.max(0, end - start + 1));
}

export function observedWorkWeeks(
  g: Game,
  company: number,
  person: number,
  role?: Role,
) {
  return workWeeks(
    g.economy.profiles[person].assignments ?? [],
    company,
    (row) => role === undefined || row.job.split(" / ")[0] === roles[role],
  );
}

export function observedManagementWeeks(
  g: Game,
  company: number,
  person: number,
) {
  return workWeeks(
    g.economy.profiles[person].assignments ?? [],
    company,
    (row) => ["代表取締役", "事業部長", "部署長"].includes(row.job),
  );
}

function employeeObservation(
  g: Game,
  company: number,
  person: number,
  subject: string,
  truth: number,
  weeks: number,
): AbilityObservation {
  if (weeks < 4) return { kind: "unknown" };
  if (weeks >= 13) return { kind: "observed", value: truth };
  return estimate(
    truth,
    18 - (weeks - 4) * 1.5,
    bias(g, company, person, subject),
  );
}

export function employeeRoleObservation(
  g: Game,
  company: number,
  person: number,
  role: Role,
): AbilityObservation {
  return employeeObservation(
    g,
    company,
    person,
    `role-${role}`,
    g.people[person].skills[role],
    observedWorkWeeks(g, company, person, role),
  );
}

export function employeeDiligenceObservation(
  g: Game,
  company: number,
  person: number,
): AbilityObservation {
  return employeeObservation(
    g,
    company,
    person,
    "diligence",
    g.economy.profiles[person].diligence,
    observedWorkWeeks(g, company, person),
  );
}

export function employeeManagementObservation(
  g: Game,
  company: number,
  person: number,
): AbilityObservation {
  return employeeObservation(
    g,
    company,
    person,
    "management",
    g.economy.profiles[person].management,
    observedManagementWeeks(g, company, person),
  );
}

export const viewerCompany = (g: Game) => g.controlledId ?? g.companies.length;

/** Existing HR capacity represents actual interview practice. The selector
 * does not need access to the candidate's hidden attributes. */
export function recruiterAbility(g: Game, company: number) {
  const units =
    company === viewerCompany(g)
      ? g.units
      : (g.economy.firms[company]?.business?.units ?? []);
  let best = 0;
  for (const u of units) {
    if (u.role !== 4 || !u.ids.length) continue;
    const score =
      u.ids.reduce((sum, id) => sum + g.people[id].skills[4], 0) /
      Math.sqrt(u.ids.length);
    best = Math.max(best, score);
  }
  return bounded(best);
}

export function employeeRoleFit(
  g: Game,
  company: number,
  person: number,
  role: Role,
  categories: string[],
) {
  const observation = employeeRoleObservation(g, company, person, role);
  // Unknown capability is estimated from the preference and career, not
  // the owner's privileged knowledge of the actual hidden role score.
  const base =
    observation.kind === "unknown"
      ? g.economy.profiles[person].preference === role
        ? 60
        : 40
      : observation.value;
  return observedProductAbility(g, person, role, categories, base);
}

export function observationLabel(observation: AbilityObservation) {
  if (observation.kind === "unknown") return "—";
  if (observation.kind === "estimate")
    return `${observation.low}〜${observation.high}`;
  return String(observation.value);
}

/** A general directory does not interview every candidate for all seven
 * roles. Only the stated preference is estimated unless a vacancy role
 * has been explicitly selected. Former employees are not observed in real time. */
export function directoryObservation(
  g: Game,
  person: number,
  role: Role,
  hr = recruiterAbility(g, viewerCompany(g)),
): AbilityObservation {
  const company = viewerCompany(g);
  if (g.people[person].hired)
    return employeeRoleObservation(g, company, person, role);
  const p = g.economy.profiles[person];
  if (p.retired || p.founder || p.executive != null || p.preference !== role)
    return { kind: "unknown" };
  return applicantAssessment(g, company, person, role, hr);
}
export function observationValue(observation: AbilityObservation) {
  return observation.kind === "unknown" ? undefined : observation.value;
}
