import type {Game} from "./types";
import type {GroupState} from "./groupControl";
import type {ReorganizationDraft} from "./reorganization";
import type {Allocation} from "./restructure";
import {A,openBook,post,assets} from "./accounting";
import {assertMoney,mulDivMoney,subtractMoney,sumMoney,fromLegacyMan} from "./money";
import {groupAuthority} from "./groupManagement";
import {auditYenGroupBasis,captureYenGroupBasis} from "./yenGroupBasis";
import {appendYenEmptyEntity} from "./startups";
import {assertYenStockPrice} from "./stockPricing";
import {detach,leaveFirm,syncStaff} from "./careers";
import {seeking} from "./recruitment";
import {roles} from "./catalog";

function check(ok:unknown,text:string):asserts ok{if(!ok)throw Error(text)}
/** Only an actual fully-controlled parent, cash and one actual eligible
 * internal employee promoted to CEO or actual seeking external CEO.
 * Broader reorganization and recruiting
 * remain separately guarded; no simulated working week or public quote. */
export function establishYenCashSubsidiary(source:Game,d:ReorganizationDraft,allocation?:Allocation):Game{
  const {a,graph,scope}=auditYenGroupBasis(source),home=source.companies.length,parent=d.source,external=d.externalCEO!=null,ceo=(external?d.externalCEO:d.ceo)!;
  check(d.kind==="establish"&&Number.isSafeInteger(parent)&&(parent===home||scope.has(parent))&&
    Number.isSafeInteger(ceo)&&ceo>=0&&Array.isArray(d.selected)&&
    (external?d.ceo==null&&d.selected.length===0:d.selected.length===1&&d.selected[0]===parent+":person:"+ceo)&&
    d.placement&&Object.keys(d.placement).length===0&&
    (!allocation||(!(allocation.products?.length)&&!Object.keys(allocation.inventory??{}).length&&
      !Object.keys(allocation.cohorts??{}).length&&!allocation.equipment?.length&&!allocation.contracts?.length))&&["autonomous","direct"].includes(d.mode),
    "円設立は現金と内部CEO1名または外部CEO1名のみ接続しています");
  check(!source.group?.exits?.length,"円支配離脱と同週の設立は未接続です");
  const stopped=new Set(source.economy.firms.flatMap((f,i)=>
    f.book.failed!=null||f.book.closed||f.business?.absorbed?[i]:[]));
  if(source.book?.failed!=null||source.book?.closed)stopped.add(home);
  check(groupAuthority(a.stocks,graph,home,parent,stopped).mayDirect,
    "会社設立は完全支配経路の実法人だけです");
  const p=source.economy.profiles[ceo],person=source.people[ceo];
  check(p&&person&&!p.retired&&p.executive==null&&(external?seeking(source,ceo)&&person.unit==null:
    (parent===home?(person.hired&&p.employer==null):(!person.hired&&p.employer===parent)))&&
    !source.group?.moves.some(m=>m.person===ceo)&&Array.isArray(p.career)&&Array.isArray(p.assignments)&&
    p.assignments.every(r=>Number.isSafeInteger(r.to)&&r.to<source.week)&&
    Number.isSafeInteger(p.age)&&p.age>=0&&assertMoney(person.salary)>=0,
    "円設立のCEO候補の実所属・経歴・給与が不正です");
  let salary=person.salary;
  if(external){
    const job=p.preference,wage=source.economy.wage;
    check(Number.isSafeInteger(job)&&job>=0&&job<roles.length&&Number.isFinite(person.skills[job])&&
      Number.isSafeInteger(wage)&&wage>=0,"円設立の外部CEO給与条件が不正です");
    // Existing minimum for a seeking applicant, their preferred job, and a
    // fresh unlisted employer with zero fame. Only the whole-man constants
    // change unit; actual salary and economy wage are already native yen.
    const unit=fromLegacyMan(1,"JPY"),floor=fromLegacyMan(source.industrial?5:1,"JPY");
    salary=Math.max(floor,sumMoney([salary,person.skills[job]>=85&&wage>=salary?unit:0,-unit]));
  }
  const legal=[...source.economy.firms.map(f=>({units:f.business?.units,groups:f.business?.groups})),
    {units:source.units,groups:source.economy.groups}];
  let assigned=0;
  for(const [i,office] of legal.entries()){
    check(Array.isArray(office.units)&&Array.isArray(office.groups),"円設立の実組織が不正です");
    const n=office.units.reduce((n,u)=>n+u.ids.filter(id=>id===ceo).length,0)+office.groups.filter(g=>g.manager===ceo).length;
    check((!external&&i===parent)||n===0,"円設立のCEO候補が別法人に重複所属しています");
    assigned+=n;
  }
  check(assigned<=1,"円設立のCEO候補が重複配置されています");
  const capital=d.capital;
  check(Number.isSafeInteger(capital)&&capital>0&&a.books[parent].balance[A.Cash]>=capital,
    "円設立の資本金または実現預金が不足しています");
  check(typeof d.name==="string","円設立の会社名が不正です");
  const price=Math.max(1,mulDivMoney(capital,1,100,"round"));
  assertYenStockPrice({issued:100,lot:1},price);
  const g=appendYenEmptyEntity(source,d.name.trim()),e=g.economy,id=home,newHome=g.companies.length,
    owner=parent===home?newHome:parent,b=owner===newHome?g.book!:e.firms[owner].book,
    f=e.firms[id],x=e.exchange![id],profile=e.profiles[ceo],employee=g.people[ceo];
  if(external){
    profile.job=profile.preference;profile.loyalty=55;profile.satisfaction=75;
    employee.salary=salary;
    profile.career.push("第"+g.week+"週 "+d.name.trim()+"入社・"+roles[profile.job]);
  }else{
    const previouslyAssigned=(owner===newHome?g.units:e.firms[owner].business!.units).filter(u=>u.ids.includes(ceo));
    if(owner===newHome)detach(g,ceo);else leaveFirm(g,ceo,owner);
    for(const u of previouslyAssigned){if(!u.ids.length&&u.task)u.vacancy=u.task;syncStaff(u);}
    profile.career.push("第"+g.week+"週 "+d.name.trim()+" 再編移籍");
  }
  employee.hired=false;employee.unit=null;profile.employer=id;profile.executive=id;
  profile.career.push("第"+g.week+"週 "+d.name.trim()+" 代表就任");
  f.ceo={person:ceo,name:employee.name,strategy:f.ceo.strategy,age:profile.age,
    tenure:{from:g.week,to:g.week,peak:0}};
  f.business!.direct=d.mode==="direct";f.business!.management={specialty:"新興",events:[]};
  // Exactly the parent's paid capital becomes the new opening cash/capital.
  // Acquisition-opening cash cancels the parent's investing CF; this is not
  // another weekly internal capital transfer or a founder payout.
  post(b,A.Securities,A.Cash,capital);
  f.book=openBook(capital,0,0,0,capital,"JPY");f.assets=capital;f.price=price;
  x.issued=100;x.founder=0;x.price=price;x.holders={[owner]:{qty:100,cost:capital,realized:0,income:0}};
  if(owner===newHome)g.cash=b.balance[A.Cash];else e.firms[owner].assets=assets(b.balance,"JPY");
  const group:GroupState=g.group??{moneyUnit:"JPY" as const,loans:[],moves:[],basis:{},rows:[],sales:0,credit:0,income:0,previousMargin:0};
  g.group=group;
  group.basis[id]=captureYenGroupBasis(g,id);
  const basis=group.basis[id];
  check(basis.cost===capital&&basis.net===capital&&basis.goodwill===0&&basis.ratio===1&&
    sumMoney([subtractMoney(b.balance[A.Cash],a.books[parent].balance[A.Cash]),f.book.balance[A.Cash]])===0,
    "円設立の実出資・取得原価・現預金が不一致です");
  const label=(owner===newHome?g.name:g.companies[owner].name)+" が "+d.name.trim()+" を設立・資本金 "+capital+"円";
  for(const i of [owner,id])(e.exchange![i].capitalHistory??=[]).push({week:g.week,text:label,passive:true});
  g.news=[{key:"group:"+g.week+"/"+[owner,id].join("-")+"/"+e.exchange![owner].capitalHistory!.length,
    week:g.week,title:label,body:label,section:"企業",companies:[owner,id],
    relations:["自社"],importance:3},...(g.news??[])];
  auditYenGroupBasis(g);
  return g;
}
