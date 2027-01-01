import { managerCandidateScore } from "./careerAspiration";
import { employeeRoleFit } from "./personnelKnowledge";
import type { Role } from "./types";
import type { Company } from "./business";
import { roles } from "./catalog";
import { limit, type Group } from "./economy";
import { availableCash, vacant } from "./workforce";

// Only rebuild policy-created branches. An inherited human chart is preserved.
export function reviewOrganization(
  c: Company,
  tight: boolean,
  profit: number,
  reserve: number,
  record: (s: string) => void,
) {
  const g = c.state,
    old = g.economy.groups,
    m = g.economy.firms[c.id].business!.management!;
  if (old.some((a) => a.npcRole == null) || (m.observations?.length ?? 0) < 8)
    return;
  const live = g.units.flatMap((u, i) =>
    u.task || u.inbound != null || u.vacancy ? [i] : [],
  );
  const distressed =
    tight ||
    live.length < 7 ||
    c.employees.length < 7 ||
    g.units.filter(vacant).length >= 3 ||
    (profit < 0 &&
      g.economy.firms[c.id].history
        .slice(-26, -13)
        .reduce((s, h) => s + h.profit, 0) < 0);
  if (distressed) {
    if (old.length) {
      record(
        "管理組織を統合。現場への再配置を優先し" + old.length + "職を解除",
      );
      old.length = 0;
    }
    return;
  }
  const expand =
    profit > 0 &&
    live.length >= 10 &&
    !g.units.some(vacant) &&
    availableCash(c, reserve) > 0;
  if (!old.length && !expand) return;
  const next: Group[] = [],
    taken = new Set(old.map((a) => a.manager));
  const owners = new Map(
    g.units.flatMap((u) => u.ids.map((i) => [i, u] as const)),
  );
  function branch(role: number, children: number[], name: string) {
    const prior = old.find((a) => a.npcRole === role);
    if (children.length < (prior ? 2 : role < 0 ? 2 : 3) || (!prior && !expand))
      return;
    let manager = prior?.manager ?? null;
    if (
      manager != null &&
      (!c.employees.includes(manager) ||
        g.economy.profiles[manager].executive != null)
    )
      manager = null;
    if (manager == null && expand) {
      let best = -Infinity;
      for (const i of c.employees) {
        const p = g.economy.profiles[i],
          person = g.people[i],
          team = owners.get(i);
        const replaceable =
          prior &&
          team?.role === role &&
          team?.inbound != null &&
          !team.task &&
          availableCash(c, reserve) > g.economy.wage * reserve;
        if (
          taken.has(i) ||
          p.executive != null ||
          p.retired ||
          person.salary * 13 > profit ||
          (team && ((!replaceable && team.ids.length < 2) || team.role === 0))
        )
          continue;
        const score =
          managerCandidateScore(
            g,
            c.id,
            i,
            role < 0 ? undefined : (role as Role),
          ) -
          person.salary -
          (team ? employeeRoleFit(g, c.id, i, team.role, []) * 0.5 : 0);
        if (score > best) {
          best = score;
          manager = i;
        }
      }
      if (manager != null) {
        taken.add(manager);
        const team = owners.get(manager);
        // A vacated inbound desk is an ordinary opening for staffPlan and recruitingRound.
        if (team) team.ids = team.ids.filter((i) => i !== manager);
        record(
          name +
            (prior ? "の後任に" : "を新設。責任者に") +
            g.people[manager].name +
            "を登用",
        );
      }
    }
    if (manager == null && !prior) return;
    const size =
      manager == null
        ? prior!.children.length
        : limit(g.economy.profiles[manager]);
    next.push({
      ...prior,
      name,
      division: role < 0,
      npcRole: role,
      manager,
      children: children.slice(0, size),
    });
  }
  for (const role of [1, 6, 2, 3] as const)
    branch(
      role,
      live.filter((i) => g.units[i].role === role),
      roles[role] + "部",
    );
  if (
    c.output.size >= 2 ||
    new Set(
      live.flatMap((i) =>
        g.units[i].task?.role === 3 ? g.units[i].task.list : [],
      ),
    ).size >= 2
  )
    branch(
      -1,
      next.map((_, i) => i),
      "事業統括部",
    );
  for (const a of old)
    if (!next.some((n) => n.npcRole === a.npcRole))
      record(a.name + "を本社に統合");
  old.splice(0, old.length, ...next);
}
