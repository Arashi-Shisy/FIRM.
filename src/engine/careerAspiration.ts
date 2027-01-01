import type { Game, Role } from "./types";
import {
  employeeManagementObservation,
  employeeRoleFit,
} from "./personnelKnowledge";
export type CareerAspiration =
  "specialist" | "manager" | "challenge" | "stability";
export const aspirationLabels: Record<CareerAspiration, string> = {
  specialist: "専門志向",
  manager: "管理職志向",
  challenge: "挑戦志向",
  stability: "安定志向",
};
/** Stable public preference, independent of latent characteristics and the world RNG.
 * Derive from persistent world seed and person ID; no new record in old saves. */
export function careerAspiration(g: Game, id: number): CareerAspiration {
  let h = 2166136261;
  for (const ch of `${g.economy.capitalSeed ?? g.id}/aspiration/${id}`)
    h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  h ^= h >>> 16;
  h = Math.imul(h, 0x45d9f3b);
  h ^= h >>> 16;
  const n = (h >>> 0) % 100;
  return n < 35
    ? "specialist"
    : n < 55
      ? "manager"
      : n < 80
        ? "challenge"
        : "stability";
}
export function aspirationLabel(g: Game, id: number) {
  return aspirationLabels[careerAspiration(g, id)];
}
/** Public history of actual management; overlapping assignments cannot inflate weeks. */
export function managementHistoryWeeks(g: Game, id: number): number {
  const spans = (g.economy.profiles[id].assignments ?? [])
    .filter(
      (r) =>
        ["代表取締役", "事業部長", "部署長"].includes(r.job) && r.active > 0,
    )
    .sort((a, b) => a.from - b.from);
  let start = 0,
    end = -Infinity,
    active = 0,
    total = 0;
  for (const r of spans) {
    const count = Math.min(r.active, Math.max(0, r.to - r.from + 1));
    if (r.from > end) {
      total += Math.min(active, Math.max(0, end - start + 1));
      start = r.from;
      end = r.to;
      active = count;
    } else {
      end = Math.max(end, r.to);
      active += count;
    }
  }
  return total + Math.min(active, Math.max(0, end - start + 1));
}
/** Management candidates are assessed through observable management work, CV
 * and public aspirations. Untried managers are uncertain, never excluded
 * because of a hidden aptitude or sense score. No economic action yet. */
export function managerCandidateScore(
  g: Game,
  company: number,
  id: number,
  role?: Role,
): number {
  const p = g.economy.profiles[id];
  const obs = employeeManagementObservation(g, company, id);
  const prior = Math.min(52, managementHistoryWeeks(g, id));
  const desire = careerAspiration(g, id);
  const motivation = {
    specialist: -4,
    manager: 12,
    challenge: 4,
    stability: -4,
  }[desire];
  const base = obs.kind === "unknown" ? 50 : obs.value;
  const functional =
    role == null ? 50 : employeeRoleFit(g, company, id, role, []);
  return (
    base +
    prior / 4 +
    functional * 0.25 +
    motivation +
    Math.min(104, p.experience) / 26
  );
}

/** Public working history, including the explicitly generated pre-world CV.
 * No retrospective career is invented for legacy saves. */
export function careerExperienceWeeks(g: Game, id: number) {
  const p = g.economy.profiles[id];
  return (
    p.experience +
    (p.priorCareer ?? []).reduce((n, r) => n + r.effectiveWeeks, 0)
  );
}

/** The applicant's publicly recorded CV, not their hidden management aptitude. */
export function executiveCandidateScore(
  g: Game,
  company: number,
  id: number,
  internal: boolean,
) {
  return (
    managerCandidateScore(g, internal ? company : -1, id) +
    Math.min(520, careerExperienceWeeks(g, id)) / 26 +
    Math.min(260, managementHistoryWeeks(g, id)) / 13
  );
}

/** A small periodic adjustment, in addition to ordinary pay and work fit.
 * Only actual assignments can establish stability, opportunity or frustration. */
export function aspirationAdjustment(
  g: Game,
  id: number,
  working: boolean,
  manager: boolean,
  roleFit: boolean,
): number {
  if (g.week < 1 || g.week % 4 || !working) return 0;
  const p = g.economy.profiles[id];
  const rows = p.assignments ?? [];
  const current = rows.at(-1);
  if (!current || current.to !== g.week || !current.active) return 0;
  const duration = current.to - current.from + 1;
  switch (careerAspiration(g, id)) {
    case "specialist":
      return !manager && roleFit && current.active >= 4 ? 1 : 0;
    case "manager":
      return manager ? 1 : duration >= 52 && current.active >= 39 ? -1 : 0;
    case "challenge": {
      const previous = rows.at(-2);
      return previous &&
        duration <= 13 &&
        previous.active >= 4 &&
        (previous.company !== current.company || previous.job !== current.job)
        ? 1
        : 0;
    }
    case "stability":
      return duration >= 13 &&
        current.active >= 10 &&
        g.people[id].salary >= g.economy.wage
        ? 1
        : 0;
  }
}
