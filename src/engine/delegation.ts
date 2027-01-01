import type { Game } from "./types";
import type { Group } from "./economy";
import { cashPlan } from "./accounting";
import { directView } from "./groupControl";
import { orgForecast, orgUnits } from "./orgManagement";
import { policies } from "./management";
import { candidates, type Operation } from "./orgDecisions";

export interface Policy {
  mode: "manual" | "inherit" | "proposal" | "auto";
  staffing?: boolean;
  spend?: number;
  hires?: number;
  pay?: number;
  equipment?: number;
}
export interface Decision {
  investment?: number;
  hired?: number;
  week: number;
  manager: number;
  change: string;
  reason: string;
  effect: string;
  cost: number;
  result: string;
}
export interface Proposal extends Decision {
  expires: number;
  key: string;
}
export type DelegationCommand =
  | { type: "delegation"; index: number; policy: Policy; exclude?: number[] }
  | { type: "orgReview"; index: number; key: string; approve: boolean };

export const modes = {
  manual: "手動",
  inherit: "上位を継承",
  proposal: "提案",
  auto: "自律",
};
export function parentIndex(g: Game, i: number) {
  return g.economy.groups.findIndex(
    (a) => a.division && a.children.includes(i),
  );
}
export function policyOf(g: Game, i: number): Policy {
  const groups = g.economy.groups,
    p = groups[i]?.delegation;
  return (
    (p?.mode === "inherit" ? groups[parentIndex(g, i)]?.delegation : p) ?? {
      mode: "manual",
    }
  );
}
function managerReady(g: Game, a: Group) {
  return (
    a?.manager != null &&
    g.people[a.manager]?.hired &&
    !g.people[a.manager].unit &&
    g.economy.profiles[a.manager].executive == null
  );
}
export function enabled(g: Game, i: number) {
  const a = g.economy.groups[i];
  return (
    !!a &&
    policyOf(g, i).mode !== "manual" &&
    managerReady(g, a) &&
    (a.delegation?.mode !== "inherit" ||
      managerReady(g, g.economy.groups[parentIndex(g, i)]))
  );
}
export function status(g: Game, i: number) {
  const p = policyOf(g, i);
  return (
    modes[p.mode] + (p.mode !== "manual" && !enabled(g, i) ? "（停止）" : "")
  );
}
function chart(s: Game) {
  const id = s.controlledId ?? s.companies.length;
  return id === s.companies.length ? s : directView(s, id);
}
// Replace only the chart and unit shells. Decisions never store executable commands.
function update(s: Game, i: number, patch: Partial<Group>, exclude?: number[]) {
  const v = chart(s),
    groups = v.economy.groups.slice();
  groups[i] = { ...groups[i], ...patch };
  const units = exclude
    ? v.units.map((u, j) =>
        groups[i].children.includes(j)
          ? { ...u, manual: exclude.includes(j) }
          : u,
      )
    : v.units;
  const economy = { ...s.economy };
  if (v === s) {
    economy.groups = groups;
    return { ...s, units, economy };
  }
  const id = v.controlledId!,
    f = economy.firms[id];
  economy.firms = economy.firms.slice();
  economy.firms[id] = { ...f, business: { ...f.business!, groups, units } };
  return { ...s, economy };
}
type Execute = (s: Game, c: Operation) => Game;
function expense(g: Game) {
  const p = cashPlan(g);
  const out =
    p.wages +
    p.maintenance +
    p.interest +
    p.activities +
    p.operating +
    p.spotOut +
    p.spotCreditOut;
  const reserve =
    (p.wages + p.maintenance + p.interest) * policies.販路重視.reserve;
  return {
    out,
    room: p.forecast - p.contractIn - p.creditOut - p.spotCreditOut - reserve,
  };
}
function choose(s: Game, i: number, execute: Execute) {
  const g = chart(s),
    a = g.economy.groups[i];
  if (!enabled(g, i) || g.book?.failed != null) return;
  const policy = policyOf(g, i),
    parent = parentIndex(g, i),
    before = expense(g);
  for (const option of candidates(g, i)) {
    const scope = [
      ...new Set([
        i,
        ...(parent < 0 ? [] : [parent]),
        ...(option.departments ?? []),
      ]),
    ];
    let draft = s;
    try {
      for (const c of option.commands) draft = execute(draft, c);
    } catch (error) {
      if (!(error instanceof Error) || error.constructor !== Error) throw error;
      continue;
    }
    const after = chart(draft),
      next = expense(after);
    const investment = g.cash - after.cash,
      cost = Math.max(0, next.out - before.out) + investment;
    if (cost > 0 && next.room < 0) continue;
    if (
      scope.some((j) => {
        const budget = g.economy.groups[j].plan?.budget;
        if (budget == null) return false;
        const prior = orgForecast(g, j),
          now = orgForecast(after, j);
        return (
          now.wages + now.activity > budget &&
          now.wages + now.activity >= prior.wages + prior.activity
        );
      })
    )
      continue;
    const shared =
      a.delegation?.mode === "inherit"
        ? g.economy.groups[parent].children
        : [i];
    const used = shared
      .flatMap((j) =>
        j === i || g.economy.groups[j].delegation?.mode === "inherit"
          ? (g.economy.groups[j].decisions ?? [])
          : [],
      )
      .filter((d) => d.week === g.week && d.result === "自律");
    const spent = used.reduce((s, d) => s + d.cost - (d.investment ?? 0), 0),
      equipment = used.reduce((s, d) => s + (d.investment ?? 0), 0);
    const auto =
      policy.mode === "auto" &&
      !option.approval &&
      spent + cost - investment <= (policy.spend ?? 0) &&
      (!option.staff || policy.staffing) &&
      (!option.equipment ||
        ((policy.equipment ?? 0) > 0 &&
          equipment + investment <= policy.equipment!)) &&
      (!option.hire ||
        (used.filter((d) => d.hired).length < (policy.hires ?? 0) &&
          option.hire.goal <= (policy.hires ?? 0) &&
          option.hire.pay <= (policy.pay ?? 0)));
    const key = JSON.stringify([
      g.week,
      i,
      scope.map((j) => {
        const b = g.economy.groups[j];
        return [b.name, b.manager, b.children, b.plan, b.delegation];
      }),
      orgUnits(g, i).map((j) => [
        j,
        g.units[j].name,
        g.units[j].ids,
        !!g.units[j].manual,
        g.units[j].facilityLine,
      ]),
      option.commands,
      cost,
    ]);
    const proposal: Proposal = {
      week: g.week,
      expires: g.week,
      manager: a.manager!,
      key,
      investment,
      hired: option.hire ? 1 : 0,
      change: option.change,
      reason: option.reason,
      effect: option.effect,
      cost,
      result: auto ? "自律" : "承認待ち",
    };
    return { draft, proposal, auto, departments: option.departments };
  }
}
function finish(s: Game, i: number, p: Proposal, result: string) {
  const { key, expires, ...entry } = p,
    a = chart(s).economy.groups[i];
  return update(s, i, {
    proposal: undefined,
    decisions: [{ ...entry, result }, ...(a.decisions ?? [])].slice(0, 12),
  });
}
export function delegationCommand(
  s: Game,
  c: DelegationCommand,
  execute: Execute,
) {
  const i = c.index,
    g = chart(s),
    a = g.economy.groups[i];
  if (!Number.isInteger(i) || !a || g.book?.failed != null)
    throw Error("対象組織を確認してください");
  if (c.type === "delegation") {
    const p = c.policy;
    if (
      !p ||
      typeof p.mode !== "string" ||
      !Object.hasOwn(modes, p.mode) ||
      (a.division && p.mode === "inherit") ||
      (p.staffing != null && typeof p.staffing !== "boolean") ||
      [p.hires, p.pay, p.spend, p.equipment].some(
        (x, j) =>
          x != null &&
          (!Number.isSafeInteger(x) || x < 0 || x > (j < 2 ? 100 : 1e9)),
      ) ||
      c.exclude?.some((j) => a.division || !a.children.includes(j))
    )
      throw Error("委任範囲・上限を確認してください");
    const next = update(
      s,
      i,
      { delegation: structuredClone(p), proposal: undefined },
      a.division ? undefined : c.exclude,
    );
    const refreshed = invalidateProposals(g, chart(next));
    if (g === s) return refreshed;
    const id = g.controlledId!,
      b = next.economy.firms[id].business!;
    b.groups = refreshed.economy.groups;
    return next;
  }
  const p = a.proposal;
  if (
    typeof c.approve !== "boolean" ||
    !p ||
    p.key !== c.key ||
    p.expires !== g.week
  )
    throw Error("提案が失効しました");
  if (!c.approve) return finish(s, i, p, "却下");
  const r = choose(s, i, execute);
  if (!r || r.proposal.key !== p.key)
    throw Error("所属・権限・資金または業務が変わり提案が失効しました");
  return finish(r.draft, i, r.proposal, "承認");
}
// Discard changes that reference a replaced chart, a moved person or an edited assignment.
export function invalidateProposals(g: Game, next: Game) {
  if (!g.economy.groups.some((a) => a.proposal)) return next;
  const snapshot = (s: Game, i: number) => {
    const a = s.economy.groups[i],
      parent = parentIndex(s, i);
    const scope = [
      i,
      ...(a.division ? a.children : parent < 0 ? [] : [parent]),
    ];
    return JSON.stringify([
      scope.map((j) => {
        const b = s.economy.groups[j];
        return [j, b.name, b.manager, b.children, b.delegation, b.plan];
      }),
      orgUnits(s, i).map((j) => {
        const u = s.units[j];
        return [j, u.name, u.ids, u.manual, u.task, u.vacancy, u.facilityLine];
      }),
    ]);
  };
  const groups = next.economy.groups.map((a, i) =>
    a.proposal &&
    g.economy.groups[i]?.proposal &&
    snapshot(g, i) !== snapshot(next, i)
      ? { ...a, proposal: undefined }
      : a,
  );
  return { ...next, economy: { ...next.economy, groups } };
}
export function delegateWeek(g: Game, execute: Execute) {
  const home = g.companies.length;
  const companies = [
    home,
    ...g.economy.firms.flatMap((f, i) =>
      f.business?.direct && f.business.groups.length ? [i] : [],
    ),
  ];
  for (const id of companies) {
    const groups =
      id === home ? g.economy.groups : g.economy.firms[id].business!.groups;
    if (!groups.some((a) => a.proposal || a.delegation)) continue;
    let s = id === home ? g : { ...g, controlledId: id };
    const order = groups
      .map((_, i) => i)
      .sort((a, b) => Number(groups[b].division) - Number(groups[a].division));
    const reserved = new Set<number>();
    for (const i of order) {
      const p = groups[i].proposal;
      if (p) s = finish(s, i, p, "期限切れ");
      if (reserved.has(i)) continue;
      const r = choose(s, i, execute);
      if (r && groups[i].division)
        for (const j of r.departments ?? []) reserved.add(j);
      if (r)
        s = r.auto
          ? finish(r.draft, i, r.proposal, "自律")
          : update(s, i, { proposal: r.proposal });
    }
    if (id === home) Object.assign(g, s);
    else {
      g.economy = s.economy;
      g.people = s.people;
    }
  }
}
