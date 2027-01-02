import { A, playerPost } from "./accounting";
import { addMoney, assertMoney, subtractMoney, transactionAmount } from "./money";
import { economyScale, fieldStaffPayroll, type FieldStaff, type FieldStaffRole } from "./fieldStaff";
import { assertYenCompany } from "./yenTradeExecution";
import type { Company } from "./business";
import type { Unit } from "./types";

export interface YenPayrollUnit {
  unit: number;
  namedCount: number;
  named: number;
  fieldCount: number;
  field: number;
  total: number;
}
export interface YenPayrollSummary {
  namedCount: number;
  named: number;
  fieldCount: number;
  field: number;
  total: number;
  unassignedNamedCount: number;
  unassignedNamed: number;
  units: YenPayrollUnit[];
}

function nonnegative(n: number) {
  if (assertMoney(n)<0) throw Error("給与または人数が不正です");
  return n;
}

/** Same legal-entity roster as companiesForWeek: home hired, other company
 * employer, no duplicate counting even when a named worker has no unit.
 * A UI projection changes hired labels and is not a payroll owner. */
export function yenPayrollSummary(company: Company): YenPayrollSummary {
  assertYenCompany(company);
  const g=company.state, home=g.companies.length;
  if (g.homeView || !Array.isArray(g.people) || !Array.isArray(g.economy.profiles) ||
      g.people.length!==g.economy.profiles.length)
    throw Error("給与の実所属データが不正です");
  const expected = new Set<number>();
  for(let id=0;id<g.people.length;id++){
    const person=g.people[id],profile=g.economy.profiles[id];
    if(!person||!profile)throw Error("給与の実所属データが不正です");
    if(!person.hired && profile.employer!=null &&
        (!Number.isSafeInteger(profile.employer)||profile.employer<0||profile.employer>=home))
      throw Error("給与の法人所属IDが不正です");
    if(person.hired ? company.id===home : company.id!==home && profile.employer===company.id)
      expected.add(id);
  }
  if (!Array.isArray(company.employees) || new Set(company.employees).size!==company.employees.length ||
      company.employees.length!==expected.size || company.employees.some((id)=>!expected.has(id)))
    throw Error("給与対象の実所属または重複が不正です");
  const salaries = new Map<number,number>();
  let named=0;
  for(const id of company.employees) {
    const salary=nonnegative(g.people[id].salary);
    salaries.set(id,salary);
    named=addMoney(named,salary);
  }
  const units: YenPayrollUnit[]=[];
  const seenUnits=new Set<Unit>(), assigned=new Set<number>(), cohorts=new Set<FieldStaff>();
  const fieldCounts: Record<FieldStaffRole,number>={1:0,3:0};
  let field=0,fieldCount=0,assignedNamed=0;
  for(const [index,u] of g.units.entries()){
    if(seenUnits.has(u)||!Array.isArray(u.ids))throw Error("給与ユニットの所属が重複しています");
    seenUnits.add(u);
    let unitNamed=0;
    for(const id of u.ids){
      if(!salaries.has(id)||assigned.has(id))throw Error("給与対象の実ユニット所属または重複が不正です");
      assigned.add(id);
      unitNamed=addMoney(unitNamed,salaries.get(id)!);
    }
    assignedNamed=addMoney(assignedNamed,unitNamed);
    let unitField=0,unitFieldCount=0;
    if(u.fieldStaff){
      const staff=u.fieldStaff;
      if(economyScale(g)!=="expanded-v1" || !g.fieldStaffPool ||
          (u.role!==1&&u.role!==3) || cohorts.has(staff))
        throw Error("集計現場スタッフの母集団または所属が不正です");
      cohorts.add(staff);
      unitFieldCount=nonnegative(staff.count);
      // fieldStaffPayroll validates its cohort, role and native wage. No
      // named people are inferred as aggregate workers, or vice versa.
      unitField=fieldStaffPayroll(u.role,staff);
      if(unitField!==transactionAmount(staff.weeklyWage,unitFieldCount))
        throw Error("集計現場スタッフの給与が不一致です");
      fieldCounts[u.role]=addMoney(fieldCounts[u.role],unitFieldCount);
      fieldCount=addMoney(fieldCount,unitFieldCount);
      field=addMoney(field,unitField);
    }
    units.push({unit:index,namedCount:u.ids.length,named:unitNamed,fieldCount:unitFieldCount,
      field:unitField,total:addMoney(unitNamed,unitField)});
  }
  if(cohorts.size) for(const role of [1,3] as const){
    const pool=g.fieldStaffPool![role];
    if(!pool || nonnegative(pool.available.count)>nonnegative(pool.population) ||
      fieldCounts[role]>subtractMoney(pool.population,pool.available.count))
      throw Error("集計現場スタッフの母集団を超えています");
  }
  // Full global population reconciliation remains auditFieldStaffWorld's
  // root-world responsibility, not a duplicated per-firm payroll loop.
  return {namedCount:salaries.size,named,fieldCount,field,total:addMoney(named,field),
    unassignedNamedCount:salaries.size-assigned.size,unassignedNamed:subtractMoney(named,assignedNamed),units};
}

/** Real payroll uses exactly the same summary as forecast. Do not skip an
 * incurred payroll because cash is short: the normal later insolvency /
 * unpaid-liability decision remains the responsibility of week closing. */
export function payYenPayroll(company: Company) {
  const summary=yenPayrollSummary(company),g=company.state,b=g.book!;
  if(b.failed!=null||b.closed || g.cash!==b.balance[A.Cash] ||
      g.debt!==subtractMoney(-b.balance[A.Loan],nonnegative(b.internalDebt ?? 0)))
    throw Error("給与法人の帳簿残高が不正です");
  if(b.delta[A.Wages]!==0)throw Error("同じ週の給与は既に計上済みです");
  playerPost(g,A.Wages,A.Cash,summary.total);
  return summary;
}
