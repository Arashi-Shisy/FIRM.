import type { Company } from "./business";
import { leaveFirm } from "./careers";
import { live } from "./contracts";
import { leaveFieldStaff } from "./fieldStaff";
import { lines, pack } from "./portfolio";
import type { Game } from "./types";

// Called only after both sides have closed the week's deliveries. The
// receivable and payable stay in the books for the next settlement.
export function releaseYenAssignments(
  g: Game,
  all: Company[],
  scope: ReadonlySet<number>,
) {
  const failed = new Set<number>();
  for (const c of all) {
    const id = c.id,
      f = g.economy.firms[id];
    if (!f || f.book.closed || f.book.failed !== g.week) continue;
    if (
      scope.has(id) ||
      g.group?.loans.some((l) => l.from === id || l.to === id)
    )
      throw Error("円破綻法人の支配・経営者・内部貸付の整理は未接続です");
    failed.add(id);
    if (f.ceo.person != null) {
      const p = g.economy.profiles[f.ceo.person];
      if (
        p?.executive !== id ||
        p.employer != null ||
        f.business?.management?.founder !== f.ceo.person
      )
        throw Error("破綻法人の経営者所属が不正です");
      p.career.push(
        "第" + g.week + "週 " + g.companies[id].name + " 倒産に伴い退任",
      );
      delete p.executive;
      (f.formerExecutives ??= []).push({
        ...f.ceo,
        retiredWeek: g.week,
        reason: "倒産",
      });
      delete f.ceo.person;
    }
    for (const i of c.employees) {
      const p = g.economy.profiles[i];
      if (p.employer !== id || p.executive != null || g.people[i].hired)
        throw Error("破綻法人の実所属が不正です");
      leaveFirm(g, i, id);
      p.employer = null;
      g.people[i].unit = null;
      p.career.push(
        "第" + g.week + "週 " + g.companies[id].name + " 倒産に伴い離職",
      );
    }
    for (const u of c.state.units) {
      if (u.fieldStaff?.count) {
        const r = leaveFieldStaff(
          u.role,
          u.fieldStaff,
          g.fieldStaffPool!,
          u.fieldStaff.count,
          g.week,
        );
        u.fieldStaff = r.staff;
        g.fieldStaffPool = r.pool;
      }
      if (u.task) {
        u.vacancy = u.task;
        u.task = null;
      }
    }
  }
  const ended = new Set<number>();
  for (const d of g.economy.contracts) {
    if (live(d) && (failed.has(d.seller) || failed.has(d.buyer))) {
      d.status = "closed";
      d.reason = "当事者の倒産";
      ended.add(d.id);
    } else if (d.status === "expired" && d.end === g.week) ended.add(d.id);
  }
  if (!ended.size) return;
  for (const c of all)
    for (const u of c.state.units) {
      for (const key of ["task", "vacancy"] as const) {
        const rows = lines(u[key]),
          remaining = rows.filter((t) => !ended.has(t.contractId!));
        if (rows.length === remaining.length) continue;
        const t = pack(remaining);
        if (t) u[key] = t;
        else delete u[key];
      }
    }
}
