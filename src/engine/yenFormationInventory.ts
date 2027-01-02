import type {Game,Item} from "./types";
import type {ReorganizationDraft} from "./reorganization";
import type {Origin} from "./lifecycle";
import {A,assets,carrying,post,receiveExactTotal,withdraw,type Book} from "./accounting";
import {addMoney,assertMoney,mulDivMoney,subtractMoney,sumMoney} from "./money";
import {markNoncashReorganization} from "./equipmentCash";
import {stockSlices,sliceRange,sliceQuality} from "./inventoryLots";
import {auditYenGroupBasis,captureYenGroupBasis} from "./yenGroupBasis";
import {organizationDraft,establishYenOrganizationSubsidiary} from "./yenOrganizationTransfer";
import type {Allocation} from "./restructure";
import {succeedContracts} from "./yenContractSuccession";
import {planYenFormation} from "./yenFormationPlan";
import {verifyFormationRights,moveFormationRights,type VerifiedFormationRight} from "./yenFormationRights";
import {verifyFormationEquipment,moveFormationEquipment,type VerifiedFormationEquipment} from "./yenFormationEquipment";
import {assertYenStockPrice} from "./stockPricing";

export interface VerifiedFormationInventory {
  sku:number;quantity:number;
  /** Exact original item supplied by the dependency planner, not a price
   * estimate, a new category or a copied mutable catalogue row. */
  original:Item;
}
function check(ok:unknown,text:string):asserts ok{if(!ok)throw Error(text)}
function inventory(g:Game,id:number):Record<number,Item>|Item[]{
  return id===g.companies.length?g.items:g.economy.firms[id].business!.inventory;
}
function bookInventory(items:Record<number,Item>|Item[],b:Book){
  const rows=Object.values(items),value=sumMoney(rows.map(p=>carrying(p,"JPY")));
  check(value===b.balance[A.Inventory],"円現物出資の実在庫簿価が元帳と不一致です");
}
function syncStock(items:Record<number,Item>|Item[],b:Book){
  b.stock={};
  for(const [key,p] of Object.entries(items))if(p.qty)b.stock[+key]=[p.qty,carrying(p,"JPY")];
}
function categoryTemplate(p:Item):Item{
  // Only immutable catalogue characteristics. No other entity's inventory,
  // sales, batch, supplier, lifecycle or product profit history.
  const {name,price,q,inputs,component,mat,group}=p;
  return {name,price,q,...(inputs?{inputs:structuredClone(inputs)}:{}),
    ...(component?{component}:{}),...(mat?{mat}:{}),...(group?{group}:{})};
}
/** Derive the complete allocation from the original entities before creating the private draft. */
export function establishYenSubsidiary(source:Game,d:ReorganizationDraft,a?:Allocation){
  if(!a||!d.selected.some(k=>k.startsWith(d.source+":unit:")))
    return establishYenOrganizationSubsidiary(source,d,a);
  const plan=planYenFormation(source,d,a);
  return contribute(source,d,plan.eligible,plan.inventory,plan.rights,plan.equipment,plan);
}
export function establishYenInventoryContribution(source:Game,d:ReorganizationDraft,
  eligible:ReadonlySet<number>,requests:readonly VerifiedFormationInventory[],rights:readonly VerifiedFormationRight[]=[],equipment?:{eligible:ReadonlySet<number|string>;requests:readonly VerifiedFormationEquipment[]}):Game{
  return contribute(source,d,eligible,requests,rights,equipment);
}
function contribute(source:Game,d:ReorganizationDraft,eligible:ReadonlySet<number>,requests:readonly VerifiedFormationInventory[],
  rights:readonly VerifiedFormationRight[],equipment?:{eligible:ReadonlySet<number|string>;requests:readonly VerifiedFormationEquipment[]},
  plan?:ReturnType<typeof planYenFormation>):Game{
  const {a,scope}=auditYenGroupBasis(source),home=source.companies.length,parent=d.source;
  check(Number.isSafeInteger(parent)&&(parent===home||scope.has(parent))&&Array.isArray(requests)&&Array.isArray(rights)&&(plan||requests.length>0||rights.length>0||!!equipment?.requests.length),
    "円現物出資の実法人・依存在庫が不正です");
  const original=inventory(source,parent),base=source.items.filter(p=>!p.own),seen=new Set<number>();
  bookInventory(original,a.books[parent]);
  if(equipment)verifyFormationEquipment(source,parent,equipment.eligible,equipment.requests,plan?.moving);
  const baseCount=rights.length?verifyFormationRights(source,parent,eligible,rights):0;
  for(const r of requests){
    const p=original[r.sku],category=base[r.sku];
    check(Number.isSafeInteger(r.sku)&&r.sku>=0&&!seen.has(r.sku)&&eligible.has(r.sku)&&p===r.original&&
      p&&!p.own&&category&&source.items[r.sku]===category&&p.name===category.name&&
      Number.isSafeInteger(r.quantity)&&r.quantity>0&&r.quantity<=(p.qty??0),
      "円現物出資の検証済依存在庫・数量が不正です");
    seen.add(r.sku);
    check(Number.isSafeInteger(p.deferred??0)&&(p.deferred??0)<=carrying(p,"JPY"),
      "円現物出資の実未実現利益が不正です");
  }
  const g=organizationDraft(source,d,undefined,!!plan),id=home,newHome=g.companies.length,
    owner=parent===home?newHome:parent,src=inventory(g,owner),dst=inventory(g,id),
    sb=owner===newHome?g.book!:g.economy.firms[owner].book,tb=g.economy.firms[id].book,
    x=g.economy.exchange![id],group=g.group!;
  check(!Object.keys(dst).length&&tb.balance[A.Inventory]===0&&tb.delta.every(v=>v===0),
    "円現物出資の新設法人の実初期状態が不正です");
  const inherited=plan?succeedContracts(g,plan.contracts):new Set<number>();
  if(plan&&!requests.length&&!rights.length&&!equipment?.requests.length){
    plan.finish(g,owner,id,inherited);
    auditYenGroupBasis(g);
    return g;
  }
  const rows:{sku:number;quantity:number;cost:number;deferred:number;destinationSku?:number;right?:true}[]=[];
  for(const r of requests){
    const p=src[r.sku],target=categoryTemplate(g.items[r.sku]),n=r.quantity,
      beforeQty=p.qty!,beforeCost=carrying(p,"JPY"),beforeDeferred=assertMoney(p.deferred??0),
      parts=sliceRange(stockSlices(p),n),quality=sliceQuality(parts,p.quality??p.q),taken:Origin[]=[];
    check(sumMoney(parts.map(p=>p.qty))===n,"円現物出資の実払出lotが不足しています");
    const cost=withdraw(p,n,undefined,taken,undefined,undefined,"JPY"),
      deferred=subtractMoney(beforeDeferred,p.deferred??0);
    receiveExactTotal(target,n,cost,quality,"JPY");
    if(taken.length)target.origins=taken; // preserve each real maker/revision separately
    if(deferred)target.deferred=deferred;
    if(p.supplier!=null)target.supplier=p.supplier;
    dst[r.sku]=target;
    check(addMoney(p.qty??0,target.qty??0)===beforeQty&&addMoney(carrying(p,"JPY"),carrying(target,"JPY"))===beforeCost&&
      addMoney(p.deferred??0,target.deferred??0)===beforeDeferred,
      "円現物出資の数量・実簿価・未実現利益が不一致です");
    post(sb,A.Securities,A.Inventory,cost);post(tb,A.Inventory,A.Capital,cost);
    rows.push({sku:r.sku,quantity:n,cost,deferred});
  }
  if(rights.length)for(const r of moveFormationRights(g,owner,id,rights,baseCount,plan?inherited:undefined)){
    const p=r.p,cost=carrying(p,"JPY"),quantity=assertMoney(p.qty??0),deferred=assertMoney(p.deferred??0);
    check(quantity>=0&&cost>=0&&(quantity!==0||cost===0)&&deferred<=cost,"円製品権利の実在庫簿価が不正です");
    post(sb,A.Securities,A.Inventory,cost);post(tb,A.Inventory,A.Capital,cost);
    rows.push({sku:r.sku,destinationSku:r.destinationSku,right:true,quantity,cost,deferred});
  }
  const plant=equipment?.requests.length?moveFormationEquipment(g,owner,id,equipment.requests):undefined;
  plan?.finish(g,owner,id,inherited);
  const contributed=sumMoney(rows.map(r=>r.cost)),total=sumMoney([d.capital,contributed,plant?.value??0]);
  const price=Math.max(1,mulDivMoney(total,1,100,"round"));
  assertYenStockPrice({issued:x.issued,lot:x.lot??1},price);
  x.holders[owner].cost=total;x.price=price;g.economy.firms[id].price=price;
  markNoncashReorganization(sb);markNoncashReorganization(tb);
  bookInventory(inventory(g,owner),sb);bookInventory(dst,tb);syncStock(inventory(g,owner),sb);syncStock(dst,tb);
  if(owner!==newHome)g.economy.firms[owner].assets=assets(sb.balance,"JPY");
  g.economy.firms[id].assets=assets(tb.balance,"JPY");
  // Finish this same unpublished formation's real opening facts once. This
  // is not an adjustment of an existing acquisition history.
  group.basis[id]={...captureYenGroupBasis(g,id),formationNoncash:{inventory:contributed,plant:plant?.value??0}};
  (group.formationNoncash??=[]).push({week:g.week,from:owner,to:id,cash:d.capital,inventory:contributed,plant:plant?.value??0,lines:rows,...(plant?{equipment:plant.rows}:{})});
  check(group.basis[id].goodwill===0&&group.basis[id].acquiredCost===total&&
    subtractMoney(sb.balance[A.Cash],a.books[parent].balance[A.Cash])===-d.capital&&tb.balance[A.Cash]===d.capital,
    "円現物出資の実資本・取得時簿価・現金が不一致です");
  auditYenGroupBasis(g);
  return g;
}
