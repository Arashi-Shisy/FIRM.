import type {Game} from "./types";
import type {GroupState} from "./groupControl";
import type {Stock} from "./stocks";
import {A,assets,liabilities,closedStatements} from "./accounting";
import {addMoney,subtractMoney,mulDivMoney,assertMoney,sumMoney,multiplyMoney} from "./money";
import {ownershipGraph,subsidiaries,votingRatio} from "./ownership";
import {groupAuthority} from "./groupManagement";
import {auditYenEquity,type EquityLeg} from "./yenEquityTrade";

type Basis=GroupState["basis"][number];
function check(ok:unknown,message:string):asserts ok{if(!ok)throw Error(message)}
// Only the opening balance of a settled leaf is transferred. This vector
// is also the exact non-operating change removed from consolidated flows.
export function absorptionMovement(balance:number[],cost:number,loan:number){
  const movement=Array<number>(A.Count).fill(0);
  for(const i of [A.Cash,A.Inventory,A.Plant,A.Unpaid,A.Loan])movement[i]=balance[i];
  movement[A.Loan]=addMoney(movement[A.Loan],loan);
  movement[A.Securities]=-addMoney(cost,loan);
  movement[A.Retained]=-sumMoney(movement);
  return movement;
}

function positiveUnits(q:number,n:number){
  return Number.isSafeInteger(q)&&Number.isSafeInteger(n)&&q>0&&n>0&&q<=n;
}
function majority(q:number,n:number){return positiveUnits(q,n)&&BigInt(q)*2n>BigInt(n)}
function netBook(g:Game,id:number){
  const b=g.economy.firms[id]?.book??(id===g.companies.length?g.book:undefined);
  check(b?.moneyUnit==="JPY","円連結取得の実法人帳簿が不正です");
  return {book:b,net:subtractMoney(assets(b.balance,"JPY"),liabilities(b.balance,"JPY"))};
}
/** Actual acquisition observation, not a reconstructed historical opening.
 * Capital-unit records are immutable acquisition facts; current voting
 * quantities always come from the actual stock ledger (also after splits). */
export function captureYenGroupBasis(g:Game,id:number):Basis{
  const a=auditYenEquity(g),home=g.companies.length,graph=ownershipGraph(a.stocks),x=a.stocks[id],
    parent=graph.parent.get(id),target=a.books[id],h=parent==null?undefined:x?.holders[parent];
  check(Number.isSafeInteger(g.week)&&g.week>=1&&id!==home&&parent!=null&&
    subsidiaries(graph,home).includes(id)&&target&&target.failed==null&&!target.closed&&h,
    "円連結取得の実所有関係が不正です");
  const n=x.issued-x.treasury,q=h.qty;
  check(majority(q,n)&&target.delta.length===A.Count&&sumMoney(target.delta)===0,
    "円連結取得の議決権または当週仕訳が不正です");
  const {net}=netBook(g,id),cost=assertMoney(h.cost);
  return {moneyUnit:"JPY",parent,week:g.week,net,cost,ratio:q/n,realized:h.realized,
    goodwill:subtractMoney(cost,mulDivMoney(net,q,n,"round")),opening:target.delta.slice(),
    acquiredUnits:q,acquiredOutstanding:n,acquiredCost:cost};
}
function emptyGroup():GroupState{
  return {moneyUnit:"JPY",loans:[],moves:[],basis:{},rows:[],sales:0,credit:0,income:0,previousMargin:0};
}
/** Group acquisition basis exists exactly for the real home control tree;
 * stale/missing/legacy basis cannot grant group authority. */
export function auditYenGroupBasis(g:Game){
  const a=auditYenEquity(g),home=g.companies.length,graph=ownershipGraph(a.stocks),
    scope=new Set(subsidiaries(graph,home)),group=g.group,entries=Object.entries(group?.basis??{});
  check(Number.isSafeInteger(g.week)&&g.week>=1,"円連結取得の実週が不正です");
  check(!group||group.moneyUnit==="JPY","円連結取得原価と旧グループ単位が不一致です");
  check(entries.length===scope.size&&entries.every(([key])=>String(+key)===key&&scope.has(+key)),
    "円連結取得原価と実所属が不一致です");
  for(const [key,b] of entries){
    const id=+key,x=a.stocks[id],parent=graph.parent.get(id),h=parent==null?undefined:x.holders[parent];
    check(b.moneyUnit==="JPY"&&!b.legacy&&h&&b.parent===parent&&b.ratio===votingRatio(x,parent!)&&
      b.cost===h.cost&&b.realized===h.realized&&Number.isSafeInteger(b.week)&&b.week>=1&&b.week<=g.week&&
      majority(b.acquiredUnits!,b.acquiredOutstanding!)&&Number.isSafeInteger(b.acquiredCost)&&b.acquiredCost!>=0&&
      Number.isSafeInteger(b.net)&&Number.isSafeInteger(b.goodwill)&&b.goodwill===
      subtractMoney(b.acquiredCost!,mulDivMoney(b.net,b.acquiredUnits!,b.acquiredOutstanding!,"round"))&&
      Array.isArray(b.opening)&&b.opening.length===A.Count&&sumMoney(b.opening)===0,
      "円連結取得原価・実持分・取得時簿価が不一致です");
  }
  const formations=new Set<number>();
  for(const record of group?.formationNoncash??[]){
    const b=group!.basis[record.to],lines=record.lines;
    check(record.week===g.week&&scope.has(record.to)&&!formations.has(record.to)&&
      b&&b.parent===record.from&&b.week===g.week&&b.goodwill===0&&
      b.formationNoncash?.inventory===record.inventory&&b.formationNoncash.plant===record.plant&&
      Number.isSafeInteger(record.cash)&&record.cash>0&&Number.isSafeInteger(record.inventory)&&record.inventory>=0&&
      Number.isSafeInteger(record.plant)&&record.plant>=0&&Array.isArray(lines)&&(lines.length>0||!!record.equipment?.length)&&
      new Set(lines.map(l=>l.sku)).size===lines.length&&lines.every(l=>Number.isSafeInteger(l.sku)&&l.sku>=0&&
        Number.isSafeInteger(l.quantity)&&(l.right===true?l.quantity>=0&&Number.isSafeInteger(l.destinationSku)&&l.destinationSku!>=0:l.quantity>0&&l.destinationSku==null)&&Number.isSafeInteger(l.cost)&&l.cost>=0&&(l.quantity!==0||l.cost===0)&&
        Number.isSafeInteger(l.deferred)&&l.deferred<=l.cost)&&
      sumMoney(lines.map(l=>l.cost))===record.inventory&&
      (record.equipment??[]).every(r=>Number.isSafeInteger(r.count)&&r.count>0&&Number.isSafeInteger(r.unitCost)&&r.unitCost>=0&&Number.isSafeInteger(r.unitValue)&&r.unitValue>=0&&r.unitValue<=r.unitCost&&Number.isSafeInteger(r.life)&&r.life>0&&Number.isSafeInteger(r.remaining)&&r.remaining>=0&&r.remaining<=r.life&&r.cost===multiplyMoney(r.count,r.unitValue)&&(r.kind==="individual"?r.count===1&&Number.isSafeInteger(r.index)&&r.index!>=0&&Number.isSafeInteger(r.destination):r.kind==="cohort"&&typeof r.id==="string"&&typeof r.destination==="string"&&Number.isSafeInteger(r.acquiredWeek)&&Number.isSafeInteger(r.usageWeek)))&&
      sumMoney((record.equipment??[]).map(r=>r.cost))===record.plant&&
      b.acquiredCost===sumMoney([record.cash,record.inventory,record.plant])&&b.net===b.acquiredCost&&
      b.opening.every((n,i)=>n===(i===A.Inventory?record.inventory:i===A.Plant?record.plant:i===A.Capital?-sumMoney([record.inventory,record.plant]):0)),
      "円設立の実現物出資・取得原価・非現金観測が不一致です");
    formations.add(record.to);
  }
  for(const [key,b] of entries)if(b.formationNoncash){
    const id=+key,weekRow=group!.rows[b.week-(group!.rows[0]?.week??0)],
      closed=weekRow?.week===b.week?weekRow.formationNoncash?.find(r=>r.to===id):undefined,
      pending=formations.has(id);
    check((pending||closed)&&!(pending&&closed)&&
      (!closed||(closed.from===b.parent&&closed.inventory===b.formationNoncash.inventory&&closed.plant===b.formationNoncash.plant)),
      "円設立の実現物出資観測が欠落または重複しています");
  }
  if(group?.exits?.length){
    check(group.exits.length===1,"円支配離脱の複数社処理は未接続です");
    const r=group.exits[0],x=a.stocks[r.id],h=x?.holders[r.parent];
    check(Number.isSafeInteger(r.id)&&r.id!==home&&!scope.has(r.id)&&r.week===g.week&&
      (r.parent===home||scope.has(r.parent))&&x&&x.listed===r.listed&&h&&positiveUnits(r.priorQty,r.outstanding)&&
      majority(r.priorQty,r.outstanding)&&positiveUnits(r.soldQty,r.priorQty)&&
      !majority(r.priorQty-r.soldQty,r.outstanding)&&x.issued-x.treasury===r.outstanding&&
      h.qty===r.priorQty-r.soldQty&&h.cost===subtractMoney(r.cost,r.soldBasis)&&
      [r.cash,r.cost,r.soldBasis,r.amount].every(n=>Number.isSafeInteger(n)&&n>=0)&&
      r.soldBasis<=r.cost&&r.amount>0&&r.soldBasis===mulDivMoney(r.cost,r.soldQty,r.priorQty,"round")&&
      r.gain===subtractMoney(r.amount,r.soldBasis)&&h.realized===addMoney(r.priorRealized,r.gain)&&
      r.adjustment===sumMoney([r.cost,-r.goodwill,-mulDivMoney(r.net,r.priorQty,r.outstanding,"round")])&&
      group.exitCash===r.cash&&group.exitGain===r.adjustment,
      "円支配離脱の実記録と持分・簿価・現金が不一致です");
  }else check(!(group?.exitCash??0),"円支配離脱の実記録が不明です");
  if(group){
    const goodwill:number[]=[];
    const first=group.rows[0]?.week??0;
    if(group.absorption)check(group.absorption.week===g.week&&g.economy.firms[group.absorption.id]?.business?.absorbed?.week===g.week,
      "円再編の吸収週が不正です");
    for(const [id,f] of g.economy.firms.entries()){
      const absorbed=f.business?.absorbed;
      if(!absorbed||absorbed.by!==home)continue;
      const row=group.rows[absorbed.week-first],pending=group.absorption?.id===id;
      const r=pending?group.absorption:row?.absorption;
      check(r&&r.id===id&&(pending?!row:row.week===r.week),"円再編の吸収記録が欠落または重複しています");
      const b=r.basis,x=a.stocks[id];
      check(r.week<=g.week&&b.week<r.week&&
        b.moneyUnit==="JPY"&&b.parent===home&&b.ratio===1&&majority(b.acquiredUnits!,b.acquiredOutstanding!)&&
        b.goodwill===subtractMoney(b.acquiredCost!,mulDivMoney(b.net,b.acquiredUnits!,b.acquiredOutstanding!,"round"))&&
        f?.business?.absorbed?.by===home&&f.business.absorbed.week===r.week&&f.book.closed&&
        f.book.balance.every(v=>!v)&&x.issued===x.treasury&&!x.listed&&
        r.balance.length===A.Count&&sumMoney(r.balance)===0&&r.balance[A.Cash]>=0&&
        Number.isSafeInteger(r.loan)&&r.loan>=0&&r.loan<=-r.balance[A.Loan]&&
        r.movement.length===A.Count&&absorptionMovement(r.balance,b.cost,r.loan).every((v,i)=>v===r.movement[i]),
        "円再編の吸収履歴・取得原価・実仕訳が不一致です");
      goodwill.push(b.goodwill);
    }
    check((group.mergedGoodwill??0)===sumMoney(goodwill),"円再編ののれんが不一致です");
  }
  return {a,graph,scope};
}
interface OwnershipPlan {target:number;acquired:boolean;parent?:number;scope:number[];retained?:"buy"|"sell";quantity?:number;exited?:boolean}
export function planYenOwnershipTransfer(g:Game,target:number,buys:readonly EquityLeg[],sells:readonly EquityLeg[],groupSeller?:number):OwnershipPlan{
  const {a,graph,scope}=auditYenGroupBasis(g),home=g.companies.length,x=a.stocks[target];
  check(Number.isSafeInteger(target)&&target>=0&&target<=home&&x,"円株式の所有対象が不正です");
  const stocks=a.stocks.slice(),preview:Stock={...x,holders:{...x.holders}};
  const parties=new Set<number>();
  for(const [legs,sign] of [[buys,1],[sells,-1]] as const)
    for(const l of legs)if(l.party.kind==="company"){
      const id=l.party.id;
      check(Number.isSafeInteger(id)&&id>=0&&id<=home&&id!==target&&!parties.has(id),
        "円株式の所有当事者が不正です");parties.add(id);
      const old=preview.holders[id]??{qty:0,cost:0,realized:0,income:0},qty=addMoney(old.qty,sign*l.quantity);
      check(qty>=0&&qty<=x.issued-x.treasury,"保有株数が不足しています");
      preview.holders[id]={...old,qty};
    }
  stocks[target]=preview;
  const nextGraph=ownershipGraph(stocks),after=new Set(subsidiaries(nextGraph,home)),
    added=[...after].filter(id=>!scope.has(id)),removed=[...scope].filter(id=>!after.has(id)),
    priorParent=graph.parent.get(target),parent=nextGraph.parent.get(target);
  if(g.group?.exits?.length)
    check(target!==g.group.exits[0].id&&!added.length&&!removed.length&&!(scope.has(target)&&parties.size),
      "円建て支配離脱と同週の追加支配変動は未接続です");
  if(removed.length){
    const group=g.group!,actor=groupSeller??g.controlledId??home,b=a.books[target],f=g.economy.firms[target],basis=group.basis[target];
    check(removed.length===1&&removed[0]===target&&added.length===0&&priorParent===actor&&
      parent==null&&(x.listed||groupSeller!=null)&&subsidiaries(graph,target).length===0&&
      sells.length===1&&sells[0].party.kind==="company"&&sells[0].party.id===actor&&
      buys.every(l=>l.party.kind==="fund")&&basis&&basis.week<g.week&&group.rows.at(-1)?.week===g.week-1&&
      group.rows.at(-1)?.moneyUnit==="JPY"&&group.previousMargin===group.rows.at(-1)!.deferred&&Object.values(group.basis).every(v=>v.week<g.week)&&b.failed==null&&!b.closed&&!b.delta.some(Boolean)&&f?.business?.inventory&&
      !Object.values(f.business.inventory).some(p=>(p.deferred??0)!==0)&&
      !group.loans.some(l=>l.amount&&(l.from===target||l.to===target))&&
      !group.moves.some(m=>m.from===target||m.to===target)&&
      [group.sales,group.credit,group.income,group.capital??0,group.minorityCash??0,group.exitGain??0,group.exitCash??0].every(v=>v===0)&&
      !group.noncash&&!group.absorbedPL&&!group.exits?.length,
      "円建て支配離脱は実前回決算後の単体外部売却のみです（当週取引・内部残高なし）");
    check(sumMoney([home,...scope].map(i=>subtractMoney(a.books[i].balance[A.Cash],a.books[i].delta[A.Cash])))===group.rows.at(-1)!.cash,
      "円支配離脱の前回連結現金が不一致です");
    const last=closedStatements(b,1)[0];
    check(last?.complete&&last.first===g.week-1&&last.last===g.week-1&&last.end.every((v,i)=>v===b.balance[i]),
      "円支配離脱の実前回閉鎖残高が不明です");
    return {target,acquired:false,parent:actor,scope:[...after],exited:true,quantity:sells[0].quantity};
  }
  if(!added.length){
    if(scope.has(target)&&parties.size){
      const actor=groupSeller??g.controlledId??home;
      check(parent===priorParent&&parent===actor&&parties.has(actor)&&
        [...parties].every(id=>id===actor||(id!==home&&!scope.has(id))),
        "円建て支配維持は直接親会社と外部の取引に限ります");
      const before=x.holders[actor].qty,afterQty=preview.holders[actor].qty;
      check(before!==afterQty,"円建て支配維持の持分変動がありません");
      return {target,acquired:false,parent:actor,scope:[...after],
        retained:afterQty>before?"buy":"sell",quantity:Math.abs(afterQty-before)};
    }
    check(priorParent===parent,"円建て外部の支配関係変更は未接続です");
    // Non-controlling related investments are true Securities holdings,
    // not fictitious acquisition/consolidation basis.
    return {target,acquired:false,scope:[...after]};
  }
  check(added.length===1&&added[0]===target&&target!==home&&
    parent===(g.controlledId??home)&&parent!=null&&
    (parent===home||scope.has(parent))&&subsidiaries(nextGraph,target).length===0,
    "円建て複数社・支配移動を伴う取得は未接続です");
  const f=g.economy.firms[target],b=a.books[target];
  check(f?.business&&f.business.inventory&&b.failed==null&&!b.closed&&!f.business.absorbed&&
    !f.business.direct&&!Object.values(f.business.inventory).some(p=>(p.deferred??0)!==0)&&
    !g.group?.loans.some(l=>l.amount&&(l.from===target||l.to===target)),
    "円建て取得対象の実事業・内部利益・貸付が未接続です");
  const group=g.group??emptyGroup();
  check(group.moneyUnit==="JPY"&&Array.isArray(group.loans)&&Array.isArray(group.moves)&&
    Array.isArray(group.rows)&&group.basis&&[group.sales,group.credit,group.income,group.previousMargin].every(Number.isSafeInteger),
    "円連結取得原価の実グループ記録が不正です");
  return {target,acquired:true,parent,scope:[...after]};
}
/** Called only after exact stock settlement on an immutable command draft.
 * No other company is silently brought into or removed from the group. */
export function commitYenOwnershipTransfer(source:Game,draft:Game,plan:OwnershipPlan,result:{quantity:number;amount:number;transferredBasis:number}){
  const home=draft.companies.length,graph=ownershipGraph(draft.economy.exchange!),scope=subsidiaries(graph,home);
  check(scope.length===plan.scope.length&&scope.every(id=>plan.scope.includes(id)),
    "円株式の所有計画と実所有関係が不一致です");
  if(plan.exited){
    const id=plan.target,parent=plan.parent!,old=source.group!.basis[id],
      x=source.economy.exchange![id],prior=x.holders[parent],after=draft.economy.exchange![id].holders[parent],
      {book:b,net}=netBook(source,id),cash=b.balance[A.Cash],
      gain=subtractMoney(after.realized,prior.realized),
      adjustment=sumMoney([old.cost,-old.goodwill,-mulDivMoney(net,prior.qty,x.issued-x.treasury,"round")]);
    check(result.quantity===plan.quantity&&prior.qty-after.qty===result.quantity&&
      subtractMoney(prior.cost,after.cost)===result.transferredBasis&&gain===subtractMoney(result.amount,result.transferredBasis)&&
      subtractMoney(netBook(draft,parent).book.balance[A.Cash],netBook(source,parent).book.balance[A.Cash])===result.amount&&
      graph.parent.get(id)==null,"円支配離脱の実売却・現金・原価が不一致です");
    const group=structuredClone(source.group!);delete group.basis[id];
    group.exitCash=cash;group.exitGain=adjustment;
    group.exits=[{id,parent,listed:x.listed,week:draft.week,cash,net,cost:old.cost,goodwill:old.goodwill,
      priorQty:prior.qty,outstanding:x.issued-x.treasury,soldQty:result.quantity,soldBasis:result.transferredBasis,
      amount:result.amount,priorRealized:prior.realized,gain,adjustment}];
    if(group.focus===id)delete group.focus;
    draft.group=group;
    const f=draft.economy.firms[id],business=f.business!;
    draft.economy.firms[id]={...f,business:{...business,direct:undefined,reserve:undefined,
      groups:business.groups.map(u=>({...u,proposal:undefined,delegation:undefined}))}};
    auditYenGroupBasis(draft);return;
  }
  if(plan.retained){
    const id=plan.target,parent=plan.parent!,old=source.group!.basis[id],
      x=draft.economy.exchange![id],h=x.holders[parent],
      prior=source.economy.exchange![id].holders[parent];
    check(graph.parent.get(id)===parent&&result.quantity===plan.quantity&&
      (plan.retained==="buy"?h.qty-prior.qty:prior.qty-h.qty)===result.quantity,
      "円建て支配維持の実取引数量が不一致です");
    const gain=subtractMoney(h.realized,old.realized),
      cash=subtractMoney(netBook(draft,parent).book.balance[A.Cash],netBook(source,parent).book.balance[A.Cash]),
      movement=addMoney(subtractMoney(old.cost,h.cost),gain);
    check(movement===cash&&cash===(plan.retained==="buy"?-result.amount:result.amount)&&
      (plan.retained==="sell"?subtractMoney(old.cost,h.cost)===result.transferredBasis:gain===0),
      "円建て支配維持の現金・取得原価・実現損益が不一致です");
    const group=structuredClone(source.group!);
    group.minorityCash=addMoney(group.minorityCash??0,movement);
    group.exitGain=subtractMoney(group.exitGain??0,gain);
    group.basis[id]={...old,opening:old.opening.slice(),cost:h.cost,ratio:votingRatio(x,parent),realized:h.realized};
    draft.group=group;
    // Losing any fully-owned edge revokes direct operation throughout that branch.
    const stopped=new Set(draft.economy.firms.flatMap((f,i)=>f.book.failed!=null||f.book.closed||f.business?.absorbed?[i]:[]));
    if(draft.book?.failed!=null||draft.book?.closed)stopped.add(home);
    for(const child of scope){
      const f=draft.economy.firms[child],b=f.business;
      if(b?.direct&&!groupAuthority(draft.economy.exchange!,graph,home,child,stopped).mayDirect)
        draft.economy.firms[child]={...f,business:{...b,direct:undefined,
          groups:b.groups.map(u=>({...u,proposal:undefined,delegation:undefined}))}};
    }
    if(group.focus!=null&&!draft.economy.firms[group.focus]?.business?.direct)delete group.focus;
    auditYenGroupBasis(draft);return;
  }
  if(!plan.acquired){auditYenGroupBasis(draft);return;}
  const id=plan.target;
  check(graph.parent.get(id)===plan.parent,"円連結取得の実親会社が不一致です");
  const before=source.economy.firms[id].book,after=draft.economy.firms[id].book;
  check(before.balance.every((n,i)=>n===after.balance[i])&&before.delta.every((n,i)=>n===after.delta[i]),
    "取得対象の実帳簿を株式代金で変更できません");
  const group=structuredClone(source.group??emptyGroup());
  check(!group.basis[id],"円連結取得原価の重複です");
  group.basis[id]=captureYenGroupBasis(draft,id);
  draft.group=group;
  // The target's actual accounting is not changed by purchasing its shares;
  // refresh only its numerical display mirror from the actual book.
  const f=draft.economy.firms[id];
  draft.economy.firms[id]={...f,assets:assets(after.balance,"JPY")};
  auditYenGroupBasis(draft);
}
