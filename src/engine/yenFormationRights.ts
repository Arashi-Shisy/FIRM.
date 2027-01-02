import type {Game,Item,Task} from "./types";
import type {Ref} from "./lifecycle";
import type {ProductSelection} from "./productSelection";
import {lines} from "./portfolio";
import {remapProductProfitAfterReorganization} from "./productProfitCapture";
import {addMoney} from "./money";

function check(ok:unknown,text:string):asserts ok{if(!ok)throw Error(text)}
type Inventory=Record<number,Item>|Item[];
export interface VerifiedFormationRight{sku:number;original:Item}
function inventory(g:Game,id:number):Inventory{return id===g.companies.length?g.items:g.economy.firms[id].business!.inventory}
/** Only literal, completed own SKU rights. The source remains the historical
 * economic actor; no development or market-value asset is recognized. */
export function verifyFormationRights(g:Game,parent:number,eligible:ReadonlySet<number>,rights:readonly VerifiedFormationRight[]){
  const base=g.items.filter(p=>!p.own),src=inventory(g,parent),seen=new Set<number>();
  check(base.every((p,i)=>g.items[i]===p)&&new Set(base.map(p=>p.name)).size===base.length,
    "円製品権利の共通カテゴリが不正です");
  for(const r of rights){
    const p=src[r.sku];
    check(Number.isSafeInteger(r.sku)&&r.sku>=base.length&&!seen.has(r.sku)&&eligible.has(r.sku)&&p===r.original&&
      p?.own&&base.some(x=>x.name===p.category)&&!(p.life?.launch&&p.launched==null)&&
      Number.isSafeInteger(p.qty??0)&&(p.qty??0)>=0&&!p.weekly,
      "円製品権利の検証済SKU・発売・当週実績が不正です");
    seen.add(r.sku);
  }
  return base.length;
}
export function moveFormationRights(g:Game,parent:number,child:number,rights:readonly VerifiedFormationRight[],base:number,contracts?:ReadonlySet<number>){
  const src=inventory(g,parent),dst=inventory(g,child),home=g.companies.length,
    entries=Object.entries(src).map(([key,p])=>[+key,p] as const),
    moved=new Map(rights.map((r,i)=>[r.sku,base+i])),kept=new Map<number,number>();
  let next=base;
  for(const [i,p] of entries){
    check(Number.isSafeInteger(i)&&i>=0&&(i<base?!p.own:p.own),"円製品権利の実SKU配列が不正です");
    if(!moved.has(i))kept.set(i,i<base?i:next++);
  }
  const changed=(i:number)=>moved.has(i)||(kept.has(i)&&kept.get(i)!==i);
  const mapLocal=(i:number)=>{
    check(!moved.has(i),"円製品権利の稼働依存は未接続です");
    return i<base?i:(kept.get(i)??(()=>{throw Error("円製品権利の実SKU参照が不明です")})());
  };
  const mapChild=(i:number)=>{
    check(Number.isSafeInteger(i)&&i>=0&&(i<base||moved.has(i)),"円移管先のSKUが不明です");
    return moved.get(i)??i;
  };
  const refs=new Set<Ref>(),seenItems=new Set<Item>(),seenTasks=new Set<Task>();
  const addRef=(r:Ref)=>{if(r.company===parent){check(r.sku<base||moved.has(r.sku)||kept.has(r.sku),"円製品権利の実参照が不明です");refs.add(r)}};
  function selection(s?:ProductSelection){
    if(s?.kind==="product"&&s.ref.company===parent){
      check(contracts||!moved.has(s.ref.sku),"円製品権利の取引選択依存は未接続です");addRef(s.ref);
    }
    // A maker selection names a legal counterparty, not the individual right.
  }
  for(const [id,units] of [...g.economy.firms.map(f=>f.business!.units),g.units].entries()){
    for(const u of units){
      for(const t of [u.task,u.vacancy])if(t&&!seenTasks.has(t)){
        seenTasks.add(t);
        const map=id===parent?mapLocal:id===child?mapChild:undefined;
        for(const l of lines(t)){selection(l.selection);if(map)l.item=map(l.item)}
        if(t.role===3){
          Object.values(t.selections??{}).forEach(values=>values.forEach(selection));
          if(map){t.list=t.list.map(map);if(t.selections)t.selections=Object.fromEntries(Object.entries(t.selections).map(([i,v])=>[map(+i),v]));}
        }else if(map&&!lines(t).length&&t.item!=null)t.item=map(t.item);
        if(id===parent&&t.role===0&&t.predecessor!=null)t.predecessor=mapLocal(t.predecessor);
      }
      if(id===parent){
        for(const trade of u.trades??[])if(trade.item!=null)check(!changed(trade.item),"円製品権利の取引実績依存は未接続です");
        if(u.retailSales)check(Object.keys(u.retailSales.items).every(i=>!changed(+i)),"円製品権利の店頭実績依存は未接続です");
      }
    }
  }
  for(const c of g.economy.contracts){
    if(contracts?.has(c.id)){
      if(c.seller===parent)c.sku=mapChild(c.sku);
      selection(c.selection);
      continue;
    }
    // Closed contracts are historical facts too. Never rewrite their seller or SKU.
    if(contracts&&["expired","closed","rejected"].includes(c.status)){
      check([c.id,c.sku,c.item,c.count,c.amount,c.delivered,c.due].every(n=>Number.isSafeInteger(n)&&n>=0)&&
        Number.isSafeInteger(c.profit),"円製品権利の契約履歴が不正です");
      continue;
    }
    if(c.seller===parent)check(!changed(c.sku),"円製品権利の契約履歴・稼働契約依存は未接続です");
    if(c.selection?.kind==="product"&&c.selection.ref.company===parent)
      check(!changed(c.selection.ref.sku),"円製品権利の契約選択履歴依存は未接続です");
  }
  for(const o of g.economy.firms[child].business!.groups)
    for(const r of o.plan?.production??[])r.item=mapChild(r.item);
  const b=parent===home?undefined:g.economy.firms[parent].business!,
    groups=b?.groups??g.economy.groups,orgWeek=b?.orgWeek??g.orgWeek;
  const actual=(a?:import("./orgManagement").OrgActual)=>{if(a)check([...Object.keys(a.sold),...Object.keys(a.production)].every(i=>!changed(+i)),"円製品権利の組織実績依存は未接続です")};
  for(const o of groups){
    actual(o.actual);
    check(!(o.plan?.production??[]).some(r=>changed(r.item))&&!o.proposal&&!o.decisions?.length,"円製品権利の組織計画依存は未接続です");
  }
  if(orgWeek){actual(orgWeek.company);actual(orgWeek.allocated);actual(orgWeek.unallocated);}
  // The current local SKU namespace changes; all lifecycle chains must remain
  // on one side, including retained products. Historical rows stay intact.
  for(const [i,p] of entries){
    if(p.life?.predecessor!=null){
      const old=p.life.predecessor,map=moved.has(i)?moved:kept;
      check(map.has(old),"円製品権利の前世代を分離できません");
      p.life.predecessor=map.get(old)!;
    }
    for(const input of p.inputs??[])check(input.id<base,"円製品権利の非カテゴリBOM依存は未接続です");
  }
  for(const p of [...g.items,...g.economy.firms.flatMap(f=>Object.values(f.business!.inventory))]){
    if(seenItems.has(p))continue;seenItems.add(p);
    for(const lot of p.origins??[])addRef(lot);
  }
  for(const m of g.economy.markets)for(const p of m.products)if(p.ref)addRef(p.ref);
  for(const n of g.news??[])if(n.product)addRef(n.product);
  for(const t of g.economy.trades){
    for(const p of t.products??[])addRef(p.ref);
    if(t.from===(parent===home?g.name:g.companies[parent].name)&&changed(t.item))
      check(false,"円製品権利の取引履歴SKU依存は未接続です");
  }
  // One pass over original reference objects; shared refs are not mapped twice.
  for(const r of refs){
    if(moved.has(r.sku)){r.company=child;r.sku=moved.get(r.sku)!;}
    else r.sku=kept.get(r.sku)??r.sku;
  }
  const profit=b?.productProfit??(parent===home?g.productProfit:undefined);
  if(profit){
    const oldArchive=profit.nextArchived??1;
    check(Number.isSafeInteger(oldArchive)&&oldArchive>0&&Object.keys(profit.archived??{}).every(i=>Number.isSafeInteger(+i)&&+i<oldArchive),"円製品権利の採算履歴番号が不正です");
    addMoney(oldArchive,moved.size);
    for(const period of [...profit.history.weeks,...profit.history.quarters,profit.history.total])
      for(const key of [...Object.keys(period.entries),...Object.keys(period.flows??{})])
        if(key.startsWith("item:")){const i=Number(key.slice(5));check(moved.has(i)||kept.has(i)||i<base,"円製品権利の採算SKUが不明です")}
    for(const p of Object.values(profit.projects)){
      if(p.sku!=null)check(moved.has(p.sku)||kept.has(p.sku),"円製品権利の案件SKUが不明です");
      check(p.status!=="active"||p.sku==null||!moved.has(p.sku),"円製品権利の開発案件依存は未接続です");
    }
    const prior:Item[]=[];for(const [i,p] of entries)prior[i]=p;
    remapProductProfitAfterReorganization(profit,prior,moved,kept,parent===home?g.units:b!.units,g.week);
  }
  const result:Record<number,Item>={};
  const transfers=rights.map(r=>({sku:r.sku,destinationSku:moved.get(r.sku)!,p:src[r.sku]}));
  for(const [i,p] of entries)if(!moved.has(i))result[kept.get(i)!]=p;
  if(parent===home)g.items=Object.values(result);
  else b!.inventory=result;
  for(const row of transfers){
    check(!dst[row.destinationSku],"円製品権利の移管先SKUが重複です");
    dst[row.destinationSku]=row.p;
  }
  return transfers;
}
