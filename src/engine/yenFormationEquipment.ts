import type {Game,Item} from "./types";
import type {Book} from "./accounting";
import {facilityAllocation,type Facility} from "./facilities";
import {auditFacilityCohortBook,transferFacilityCohort,type FacilityCohort} from "./facilityCohorts";
import {yenEquipmentSummary} from "./yenEquipment";
import {addMoney,multiplyMoney,sumMoney} from "./money";
import {A,post} from "./accounting";

export type VerifiedFormationEquipment=
  |{kind:"individual";index:number;original:Facility}
  |{kind:"cohort";id:string;count:number;original:FacilityCohort};
export interface FormationEquipmentFact{
  kind:"individual"|"cohort";index?:number;id?:string;destination?:number|string;
  count:number;cost:number;unitCost:number;unitValue:number;remaining:number;life:number;acquiredWeek?:number;usageWeek?:number;
}
function check(ok:unknown,text:string):asserts ok{if(!ok)throw Error(text)}
function view(g:Game,id:number){
  if(id===g.companies.length)return {book:g.book!,units:g.units,items:g.items};
  const f=g.economy.firms[id],b=f.business!,items=g.items.filter(p=>!p.own);
  for(const [k,p] of Object.entries(b.inventory))items[+k]=p;
  return {book:f.book,units:b.units,items};
}
export function verifyFormationEquipment(g:Game,parent:number,eligible:ReadonlySet<number|string>,requests:readonly VerifiedFormationEquipment[]){
  const {book,units,items}=view(g,parent),seen=new Set<number|string>();
  yenEquipmentSummary(book);auditFacilityCohortBook(book,units,items);
  const a=facilityAllocation({...g,book,units,items}),others=[g.book!,...g.economy.firms.map(f=>f.book)].filter(b=>b!==book);
  for(const r of requests){
    const key=r.kind==="individual"?r.index:r.id;
    check(!seen.has(key)&&eligible.has(key),"円設備現物出資の検証済依存・重複が不正です");seen.add(key);
    if(r.kind==="individual"){
      const lot=book.equipment[r.index],s=lot?.[2];
      check(Number.isSafeInteger(r.index)&&r.index>=0&&lot===r.original&&s&&s.used===0&&
        (!a.shared||a.shared.includes(r.index))&&others.every(b=>!b.equipment.includes(lot)),
        "円設備現物出資の実個別設備・予約/稼働が不正です");
    }else{
      const c=book.facilityCohorts?.find(c=>c.id===r.id);
      check(c&&c===r.original&&Number.isSafeInteger(r.count)&&r.count>0&&
        r.count<=c.count-sumMoney(c.allocations.map(a=>a.count))&&
        others.every(b=>!b.facilityCohorts?.includes(c)),
        "円設備現物出資の実freeコホート・予約数が不正です");
    }
  }
}
export function moveFormationEquipment(g:Game,parent:number,child:number,requests:readonly VerifiedFormationEquipment[]){
  const from=view(g,parent),to=view(g,child),sb=from.book,tb=to.book;
  const prior=addMoney(yenEquipmentSummary(sb).value,yenEquipmentSummary(tb).value);
  check(!tb.equipment.length&&!tb.facilityCohorts?.length&&tb.balance[A.Plant]===0,"円設備現物出資の移管先が空ではありません");
  const rows:FormationEquipmentFact[]=[],moved=new Set<number>();
  for(const r of requests){
    if(r.kind==="individual"){
      const lot=sb.equipment[r.index],s=lot[2]!;
      rows.push({kind:r.kind,index:r.index,destination:tb.equipment.length,count:1,cost:lot[0],unitCost:s.cost,unitValue:lot[0],remaining:lot[1],life:s.life});
      tb.equipment.push(lot);moved.add(r.index);
    }else{
      const c=sb.facilityCohorts!.find(c=>c.id===r.id)!;
      const result=transferFacilityCohort(sb.facilityCohorts!,tb.facilityCohorts??[],r.id,r.id,r.count);
      sb.facilityCohorts=result.source;tb.facilityCohorts=result.destination;
      rows.push({kind:r.kind,id:r.id,destination:result.destinationId,count:r.count,cost:result.destinationPlantDelta,
        unitCost:c.unitCost,unitValue:c.unitValue,remaining:c.remaining,life:c.life,acquiredWeek:c.acquiredWeek,usageWeek:c.usageWeek});
      check(result.destinationPlantDelta===multiplyMoney(c.unitValue,r.count),"円設備現物出資のコホート簿価が不一致です");
    }
  }
  sb.equipment=sb.equipment.filter((_,i)=>!moved.has(i));
  const value=sumMoney(rows.map(r=>r.cost));
  post(sb,A.Securities,A.Plant,value);post(tb,A.Plant,A.Capital,value);
  check(addMoney(yenEquipmentSummary(sb).value,yenEquipmentSummary(tb).value)===prior,"円設備現物出資の実簿価総額が不一致です");
  auditFacilityCohortBook(sb,from.units,from.items);auditFacilityCohortBook(tb,to.units,to.items);
  return {value,rows};
}
