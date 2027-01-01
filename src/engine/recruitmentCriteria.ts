import type { Game, Role } from "./types";
import { productCategory, specializes } from "./productAffinity";
import { observedCareerFamiliarity } from "./workSpecialization";
import { effectiveFamiliarity } from "./familiarity";
export type ExperienceRequirement = "any" | "preferred" | "required";
export type RecruitmentCriteria = {
  category?: string;
  experience: ExperienceRequirement;
};
export const experienceLabels = ["不問", "経験者歓迎", "即戦力必須"] as const;
export const immediateReadiness = 50;
export function recruitmentCategories(g: Game, role: Role) {
  return specializes(role)
    ? [
        ...new Set(
          g.items
            .filter((x) => !x.own && (![0, 3, 5].includes(role) || !x.mat))
            .map(productCategory),
        ),
      ]
    : [];
}
/** A CV estimate, not the applicant's hidden familiarity, base skill or growth. */
export function cvFamiliarity(
  g: Game,
  id: number,
  role: Role,
  category: string,
): number | undefined {
  if (!specializes(role)) return;
  const direct = observedCareerFamiliarity(g, id, role);
  return direct
    ? effectiveFamiliarity({ [role]: direct }, role, category)
    : undefined;
}
export function matchesExperience(
  g: Game,
  id: number,
  role: Role,
  criteria?: RecruitmentCriteria,
) {
  return (
    criteria?.experience !== "required" ||
    (!!criteria.category &&
      (cvFamiliarity(g, id, role, criteria.category) ?? -1) >=
        immediateReadiness)
  );
}
export function experiencePreference(
  g: Game,
  id: number,
  role: Role,
  criteria?: RecruitmentCriteria,
) {
  if (criteria?.experience !== "preferred" || !criteria.category) return 0;
  return (15 * (cvFamiliarity(g, id, role, criteria.category) ?? 0)) / 100;
}
export function applicantQueueCapacity(ability: number) {
  return Math.max(4, Math.min(20, 4 + Math.floor(Math.max(0, ability) / 6)));
}
