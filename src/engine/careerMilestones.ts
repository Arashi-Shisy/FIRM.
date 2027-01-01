import type { Game, Unit } from "./types";
import type { Campaign } from "./recruitment";
import type { WorkObservation } from "./personnelReview";

export const achievementTag = "［功績］";
export const isCareerAchievement = (line: string) =>
  line.includes(achievementTag);
export function careerAchievements(p: { career: string[]; achievements?: string[] }) {
  return [...new Set([...(p.achievements ?? []), ...p.career.filter(isCareerAchievement)])];
}

/** Persist a factual career event, not a hidden stat, reward or individual's
 * sole claim to a team's results. Keep the factual achievement list separate
 * so existing employment and development history retains its meaning and order.
 * Old saves have no added achievements until an event actually occurs. */
export function recordCareerFact(
  g: Game,
  ids: readonly number[],
  company: string,
  text: string,
  week = g.week,
  immutable = false,
) {
  if (week < 1 || !Number.isSafeInteger(week)) return;
  const line = `第${week}週 ${achievementTag}${company} ${text}`;
  const unique = [...new Set(ids)].filter((id) => {
    const p = g.economy.profiles[id];
    return p && !(p.achievements ?? []).includes(line) && !p.career.includes(line);
  });
  if (!unique.length) return;
  if (immutable) g.economy.profiles = g.economy.profiles.slice();
  for (const id of unique) {
    const p = g.economy.profiles[id];
    if (immutable)
      g.economy.profiles[id] = { ...p, achievements: [...(p.achievements ?? []), line] };
    else (p.achievements ??= []).push(line);
  }
}

/** The assignment history is the recorded role/tenure, and C3 evidence
 * confirms an actual completed operation in the milestone week. Do not emit
 * for legacy histories on load, mere membership, or an unpublicized model. */
export function recordAssignmentMilestone(
  g: Game,
  company: number,
  id: number,
  week: number,
  observation: WorkObservation,
) {
  if (!["met", "exceeded"].includes(observation.outcome)) return;
  const row = g.economy.profiles[id]?.assignments?.at(-1);
  if (
    !row ||
    row.company !== company ||
    row.to !== week ||
    ![52, 156, 260].includes(row.active) ||
    row.job.includes("未発表製品")
  )
    return;
  recordCareerFact(
    g,
    [id],
    g.name,
    `${row.place}「${row.job}」実働${row.active}週`,
    week,
  );
}

/** Headcount is the actual scope of the role, not personal revenue. */
export function recordManagementScale(
  g: Game,
  id: number,
  company: string,
  place: string,
  previous: number,
  current: number,
) {
  for (const n of [10, 30, 100, 300])
    if (previous < n && current >= n)
      recordCareerFact(
        g,
        [id],
        company,
        `${place}の管理担当、${n}名規模に到達（配下の実在籍人員）`,
      );
}

/** Record visible milestones only when real hires have joined a campaign.
 * The open-ended campaign is not a quota; the team present at the milestone
 * does not get credit for individually recruiting all previous members. */
export function recordRecruitmentMilestone(
  g: Game,
  u: Unit,
  c: Campaign,
  company: string,
  immutable = false,
) {
  const n = c.hires.length;
  if (!n || !u.ids.length) return;
  if (c.mode === 1 && c.goal > 0 && n >= c.goal)
    recordCareerFact(
      g,
      u.ids,
      company,
      `新卒採用 ${n}/${c.goal}名達成（採用チーム）`,
      g.week,
      immutable,
    );
  else if (c.mode === 2)
    recordCareerFact(
      g,
      u.ids,
      company,
      "ヘッドハンティング成立・実入社（採用チーム）",
      g.week,
      immutable,
    );
  else if (
    c.mode === 0 &&
    (c.openEnded ? [5, 10, 25, 50, 100].includes(n) : c.goal > 0 && n >= c.goal)
  )
    recordCareerFact(
      g,
      u.ids,
      company,
      `中途採用実入社 累計${n}名に到達（到達時の採用担当）`,
      g.week,
      immutable,
    );
}
