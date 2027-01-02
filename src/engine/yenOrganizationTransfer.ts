import type {Game,Unit} from "./types";
import type {Group} from "./economy";
import type {ReorganizationDraft} from "./reorganization";
import type {Allocation} from "./restructure";
import {auditYenGroupBasis} from "./yenGroupBasis";
import {establishYenCashSubsidiary} from "./yenEstablish";
import {auditFieldStaffWorld,economyScale} from "./fieldStaff";
import {assertMoney} from "./money";
import {syncStaff} from "./careers";

function check(ok:unknown,text:string):asserts ok{if(!ok)throw Error(text)}
type Org={units:Unit[];groups:Group[]};
function org(g:Game,id:number):Org{
  if(id===g.companies.length)return {units:g.units,groups:g.economy.groups};
  const b=g.economy.firms[id]?.business;
  check(b,"円組織移管の実法人が不正です");
  return b;
}
function assigned(g:Game,id:number,parent:number){
  const p=g.economy.profiles[id],person=g.people[id];
  return p&&person&&!p.retired&&p.executive==null&&
    (parent===g.companies.length?person.hired&&p.employer==null:!person.hired&&p.employer===parent);
}
function verifyFieldWorld(g:Game){
  // Canonical root arrays are unchanged by the current interactive company id.
  return auditFieldStaffWorld({...g,controlledId:g.companies.length});
}
function planOrganization(g:Game,d:ReorganizationDraft,operating:boolean){
  const {a,scope}=auditYenGroupBasis(g),home=g.companies.length,parent=d.source;
  check(d.kind==="establish"&&Number.isSafeInteger(parent)&&(parent===home||scope.has(parent))&&
    Array.isArray(d.selected)&&new Set(d.selected).size===d.selected.length,"円組織移管の選択が不正です");
  const source=org(g,parent),all=[...g.economy.firms.map((_,i)=>org(g,i)),org(g,home)];
  check(all.every(o=>Array.isArray(o.units)&&Array.isArray(o.groups))&&
    new Set(all.flatMap(o=>o.units)).size===all.flatMap(o=>o.units).length&&
    new Set(all.flatMap(o=>o.groups)).size===all.flatMap(o=>o.groups).length,
    "円組織の実参照が重複しています");
  const placed=new Set<number>(),children=new Set<string>(),known=new Map<string,["person"|"unit"|"group",number]>();
  const employees=new Set<number>();
  g.people.forEach((_,i)=>{if(assigned(g,i,parent)){employees.add(i);known.set(parent+":person:"+i,["person",i]);}});
  function person(id:number){
    check(Number.isSafeInteger(id)&&employees.has(id)&&!placed.has(id),"円組織の実人員所属が不正または重複です");
    placed.add(id);
  }
  for(const [i,u] of source.units.entries()){
    check(Array.isArray(u.ids),"円組織の実ユニットが不正です");u.ids.forEach(person);
    known.set(parent+":unit:"+i,["unit",i]);
  }
  for(const [i,o] of source.groups.entries()){
    known.set(parent+":"+(o.division?"division":"department")+":"+i,["group",i]);
    if(o.manager!=null)person(o.manager);
    check(Array.isArray(o.children),"円組織の実階層が不正です");
    for(const child of o.children){
      const key=(o.division?"group:":"unit:")+child;
      check(Number.isSafeInteger(child)&&child>=0&&!children.has(key)&&
        (o.division?source.groups[child]&&!source.groups[child].division:source.units[child]),
        "円組織の実階層が不正または重複です");
      children.add(key);
    }
  }
  const people=new Set<number>(),units=new Set<number>(),groups=new Set<number>();
  for(const key of d.selected){
    const row=known.get(key);check(row,"円組織移管の実選択対象が不明です");
    const [kind,id]=row;
    (kind==="person"?people:kind==="unit"?units:groups).add(id);
  }
  for(const id of people){
    const p=g.economy.profiles[id];
    check(assertMoney(g.people[id].salary)>=0&&!g.group?.moves.some(m=>m.person===id)&&
      Array.isArray(p.career)&&Array.isArray(p.assignments)&&p.assignments.every(r=>Number.isSafeInteger(r.to)&&r.to<g.week),
      "円組織移管の実人員・出向・給与・実経歴が不正です");
    for(const [i,o] of all.entries())if(i!==parent)
      check(!o.units.some(u=>u.ids.includes(id))&&!o.groups.some(a=>a.manager===id),"円組織移管の別法人所属が重複しています");
  }
  const b=a.books[parent];
  const beforeField=verifyFieldWorld(g);
  for(const id of units){
    const u=source.units[id];
    check((operating||!u.task&&!u.vacancy)&&u.inbound==null&&!u.trades?.length&&!u.retailSales&&!u.milestoneMetric&&
      !Object.keys(u.usage??{}).length&&
      (operating||!b.facilityCohorts?.some(c=>c.allocations.some(r=>r.unitId===u.facilityAllocationId))),
      "円組織移管の稼働タスク・取引・設備・実績は未接続です");
    if(u.fieldStaff)check(economyScale(g)==="expanded-v1"&&beforeField&&assertMoney(u.fieldStaff.weeklyWage)>0,
      "円組織移管の集計現場スタッフが不正です");
  }
  for(const [i,o] of source.groups.entries()){
    const moves=groups.has(i),changed=moves||o.manager!=null&&people.has(o.manager)||
      o.children.some(child=>(o.division?groups:units).has(child));
    if(changed)check(!o.proposal&&!o.delegation&&(!o.plan||operating&&moves)&&!o.actual&&!o.decisions?.length,
      "円組織移管の計画・委任・実績は未接続です");
  }
  // No task's actual dependency or asset allocation is silently omitted.
  return {people,units,groups,beforeField};
}
/** Extend the already validated cash/CEO establishment transaction only with
 * actual idle organization/personnel relocation, preserving old history. */
export function establishYenOrganizationSubsidiary(source:Game,d:ReorganizationDraft,allocation?:Allocation):Game{
  return organizationDraft(source,d,allocation,false);
}
/** Internal unpublished draft. Operating units require completion by the formation planner. */
export function organizationDraft(source:Game,d:ReorganizationDraft,allocation:Allocation|undefined,operating:boolean):Game{
  const external=d.externalCEO!=null,expected=external?[]:[d.source+":person:"+d.ceo];
  check(Array.isArray(d.selected),"円組織移管の選択が不正です");
  if(d.selected.length===expected.length&&d.selected.every((s,i)=>s===expected[i]))
    return establishYenCashSubsidiary(source,d,allocation);
  const plan=planOrganization(source,d,operating);
  check(external||plan.people.has(d.ceo!),"円組織移管の内部CEO候補を選択してください");
  const g=establishYenCashSubsidiary(source,{...d,selected:expected},allocation),home=g.companies.length,
    child=home-1,parent=d.source===source.companies.length?home:d.source,from=org(g,parent),to=org(g,child),
    moving=new Set([...plan.people].filter(id=>id!==d.ceo));
  // Keep real Unit and Group identities on this isolated draft. Reindex only
  // local references whose owner stays, detaching otherwise selected edges.
  const leftUnits:Unit[]=[],rightUnits:Unit[]=[],leftGroups:Group[]=[],rightGroups:Group[]=[],
    unitMap=new Map<number,number>(),groupMap=new Map<number,number>();
  for(const [i,u] of from.units.entries()){
    const move=plan.units.has(i),dest=move?rightUnits:leftUnits;
    unitMap.set(i,dest.length);dest.push(u);
    const priorLength=u.ids.length;
    u.ids=u.ids.filter(id=>moving.has(id)===move);
    if(u.ids.length!==priorLength){if(!u.ids.length&&u.task)u.vacancy=u.task;syncStaff(u);}
  }
  for(const [i,o] of from.groups.entries()){
    const move=plan.groups.has(i),dest=move?rightGroups:leftGroups;
    groupMap.set(i,dest.length);dest.push(o);
  }
  for(const [i,o] of from.groups.entries()){
    const move=plan.groups.has(i),set=o.division?plan.groups:plan.units,map=o.division?groupMap:unitMap;
    o.children=o.children.filter(child=>set.has(child)===move).map(child=>map.get(child)!);
    if(o.manager!=null&&moving.has(o.manager)!==move)o.manager=null;
  }
  if(parent===home){g.units=leftUnits;g.economy.groups=leftGroups;}
  else Object.assign(g.economy.firms[parent].business!,{units:leftUnits,groups:leftGroups});
  Object.assign(to,{units:rightUnits,groups:rightGroups});
  const leftNames=new Map(leftUnits.flatMap(u=>u.ids.map(id=>[id,u.name] as const)));
  for(const [id,person] of g.people.entries()){
    const p=g.economy.profiles[id];
    if(moving.has(id)){
      person.hired=false;person.unit=null;p.employer=child;
      p.career.push("第"+g.week+"週 "+g.companies[child].name+" 再編移籍");
    }else if(assigned(g,id,parent))person.unit=parent===home?leftNames.get(id)??null:null;
  }
  const afterField=verifyFieldWorld(g);
  check(JSON.stringify(afterField)===JSON.stringify(plan.beforeField)&&
    JSON.stringify(g.fieldStaffPool)===JSON.stringify(source.fieldStaffPool),
    "円組織移管の実現場労働人口が不一致です");
  for(const id of moving){
    check(assigned(g,id,child)&&g.people[id].salary===source.people[id].salary,
      "円組織移管の実所属・給与が不一致です");
  }
  auditYenGroupBasis(g);
  return g;
}
