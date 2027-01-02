import type {Game} from "./types";
import {addMoney, subtractMoney, sumMoney, transactionAmount} from "./money";
import {publicYenQuote} from "./stocks";
import {classifySegments, manufacturerOf, type Manufacturer} from "./companySegments";
import type {StockIndex, StockIndexPoint} from "./stockIndex";
import type {SectorIndex, SectorSeries} from "./sectorIndex";

/** Index levels/divisors are dimensionless ratio calculations, but their
 * input is actual native integer capitalization. Never store an imprecise
 * aggregate or silently exclude an unobserved listed company. */
export type YenIndexMissing = {week:number;reason:"株価未観測"|"時価総額安全上限"|"指数未算出"|"構成銘柄なし"};
export interface YenIndexPosition {
  moneyUnit:"JPY";id:number;week:number;listed:boolean;qty:number;price:number;
  observed:boolean;failed:boolean;retired:boolean;
}
function ensure(ok:unknown,message:string):asserts ok{if(!ok)throw Error(message)}
function world(g:Game,week=g.week){
  const e=g.economy,home=g.companies.length,stocks=e.exchange;
  ensure(g.moneyUnit==="JPY"&&!g.homeView&&Number.isSafeInteger(week)&&week>=1&&week===g.week&&
    Array.isArray(stocks)&&stocks.length===home+1&&Array.isArray(e.firms)&&e.firms.length===home&&
    g.book?.moneyUnit==="JPY"&&e.firms.every(f=>f.book.moneyUnit==="JPY")&&
    new Set([...e.firms.map(f=>f.book),g.book]).size===home+1&&new Set(stocks).size===stocks.length&&
    stocks.every(x=>x.moneyUnit==="JPY"),"円株価指数の世界・通貨・実法人が不正です");
  return stocks;
}
function position(g:Game,id:number,week:number):YenIndexPosition{
  const x=g.economy.exchange![id],f=g.economy.firms[id],b=f?.book??g.book!;
  ensure(Number.isSafeInteger(id)&&id>=0&&id<=g.companies.length&&x,"円株価指数の銘柄が不正です");
  const retired=!!b.closed||!!f?.business?.absorbed,failed=b.failed!=null&&!retired;
  const listed=!!x.listed&&!failed&&!retired,quote=listed?publicYenQuote(x,week):undefined;
  return {moneyUnit:"JPY",id,week,listed,qty:x.issued-x.treasury,price:x.price,
    observed:!listed||quote!=null,failed,retired};
}
export function yenIndexPosition(g:Game,id:number):YenIndexPosition{
  world(g);return position(g,id,g.week);
}
interface Capital {cap?:number;listed:number;failed:number;total:number;missing?:YenIndexMissing["reason"]}
function capital(positions:readonly YenIndexPosition[],includeFailures=false):Capital{
  const active=positions.filter(p=>p.listed),failed=positions.filter(p=>p.failed).length,
    listed=active.length+(includeFailures?failed:0),total=positions.length;
  if(active.some(p=>!p.observed))return {listed,failed,total,missing:"株価未観測"};
  try{return {cap:sumMoney(active.map(p=>transactionAmount(p.price,p.qty))),listed,failed,total}}
  catch{return {listed,failed,total,missing:"時価総額安全上限"}}
}
export function yenIndexCapital(g:Game,week=g.week){
  const stocks=world(g,week);return capital(stocks.map((_,i)=>position(g,i,week)));
}
function finitePositive(n:number|undefined):n is number{return n!=null&&Number.isFinite(n)&&n>0}
function indexState(g:Game){
  const old=g.economy.stockIndex;
  ensure(!old||old.moneyUnit==="JPY","旧株価指数を円系列に流用できません");
  ensure(!old||Number.isSafeInteger(old.series)&&old.series>=0&&Array.isArray(old.points)&&
    (old.lastWeek==null||Number.isSafeInteger(old.lastWeek)&&old.lastWeek>=1&&old.lastWeek<=g.week)&&
    (old.divisor==null||finitePositive(old.divisor)),"円株価指数のdivisorまたは時点が不正です");
  return old;
}
export function prepareYenStockIndex(g:Game){
  world(g);const old=indexState(g);return old??(g.economy.stockIndex={moneyUnit:"JPY",series:0,points:[]});
}
function sectorState(g:Game){
  const old=g.economy.sectorIndex;
  ensure(!old||old.moneyUnit==="JPY","旧業種指数を円系列に流用できません");
  ensure(!old||Number.isSafeInteger(old.lastWeek)&&old.lastWeek>=1&&old.lastWeek<=g.week&&
    Object.values(old.sectors).every(x=>Number.isSafeInteger(x.series)&&x.series>=0&&Array.isArray(x.points)&&
    (x.divisor==null||finitePositive(x.divisor))),
    "円業種指数のdivisorが不正です");
  return old;
}
function missing<T extends StockIndex|SectorSeries>(x:T,week:number,reason:YenIndexMissing["reason"]):T{
  const next={...x,missing:{week,reason}};
  delete next.divisor;
  return next;
}
function correctedCap(cap:number,after:YenIndexPosition,before:YenIndexPosition,split:boolean){
  if(!after.observed||!before.observed)return undefined;
  try{
    const next=after.listed?transactionAmount(after.price,after.qty):0;
    const prior=before.listed?transactionAmount(split||!after.listed?before.price:after.price,before.qty):0;
    return addMoney(subtractMoney(cap,next),prior);
  }catch{return undefined}
}
function beforePosition(g:Game,id:number,before:unknown):YenIndexPosition{
  const p=before as YenIndexPosition;
  ensure(p?.moneyUnit==="JPY"&&p.id===id&&p.week===g.week&&
    Number.isSafeInteger(p.qty)&&p.qty>=0&&Number.isSafeInteger(p.price)&&p.price>=1&&
    typeof p.listed==="boolean"&&typeof p.observed==="boolean","円株価指数の資本異動前状態が不正です");
  return p;
}
export function reweightYenStockIndex(g:Game,id:number,prior:unknown,split=false){
  world(g);const index=indexState(g),before=beforePosition(g,id,prior),after=position(g,id,g.week);
  if(!index?.divisor||after.failed||before.listed===after.listed&&before.qty===after.qty)return;
  const data=yenIndexCapital(g);
  const corrected=data.cap==null?undefined:correctedCap(data.cap,after,before,split);
  if(data.cap==null||corrected==null){
    g.economy.stockIndex=missing(index,g.week,data.missing??(!before.observed||!after.observed?"株価未観測":"時価総額安全上限"));return;
  }
  if(data.cap===0){g.economy.stockIndex=missing(index,g.week,"構成銘柄なし");return;}
  if(corrected===0){
    g.economy.stockIndex={...index,series:index.series+1,divisor:data.cap/100};
    delete g.economy.stockIndex.missing;
    return;
  }
  const divisor=index.divisor*(data.cap/corrected);
  g.economy.stockIndex=finitePositive(divisor)?{...index,divisor}:missing(index,g.week,"指数未算出");
}
export function recordYenStockIndex(g:Game,week:number){
  world(g,week);const prior:StockIndex=indexState(g)??{moneyUnit:"JPY",series:0,points:[]};
  if(prior.lastWeek!=null&&week<=prior.lastWeek)return;
  const data=yenIndexCapital(g,week),next:StockIndex={...prior,lastWeek:week};
  if(data.cap==null){g.economy.stockIndex=missing(next,week,data.missing!);return;}
  // A true missing week or a gap is not a fictitious continuous return.
  if(prior.lastWeek!=null&&prior.lastWeek!==week-1)delete next.divisor;
  const fresh=next.divisor==null;
  if(fresh&&data.cap===0){g.economy.stockIndex=missing(next,week,"構成銘柄なし");return;}
  if(fresh){next.divisor=data.cap/100;if(prior.points.length)next.series=prior.series+1;}
  const value=data.cap/next.divisor!;
  if(!Number.isFinite(value)||value<0){g.economy.stockIndex=missing(next,week,"指数未算出");return;}
  const row:StockIndexPoint={week,value,listed:data.listed,series:next.series};
  next.points=[...prior.points,row];delete next.missing;
  // Genuine failure can extinguish a market; a new market starts a new series.
  if(data.cap===0)delete next.divisor;
  g.economy.stockIndex=next;
}
const idFor=(g:Game,key:Manufacturer)=>key==="home"?g.companies.length:Number(key.slice(5));
function adoption(g:Game,week:number):SectorIndex["adopted"]{
  const members:SectorIndex["adopted"]={};
  for(const [id,x] of g.economy.exchange!.entries()){
    if(!position(g,id,week).listed)continue;
    const row=x.publicSegments?.filter(r=>r.published<=week&&r.last<=r.published).at(-1);
    if(!row||row.moneyUnit!=="JPY"||![row.first,row.last,row.published].every(Number.isSafeInteger)||
      row.first<1||row.last-row.first!==12||(row.first-1)%13!==0)continue;
    let field:string;
    try{field=classifySegments(row).industry;}catch{continue;}
    if(field!=="複合"&&field!=="不明")members[manufacturerOf(id,g.companies.length)]=field;
  }
  return members;
}
function sectorCapital(g:Game,adopted:SectorIndex["adopted"],field:string,week:number){
  const positions=Object.entries(adopted).filter(([,s])=>s===field)
    .map(([key])=>position(g,idFor(g,key as Manufacturer),week));
  return capital(positions,true);
}
export function reweightYenSectorIndex(g:Game,id:number,prior:unknown,split=false){
  world(g);const old=sectorState(g),before=beforePosition(g,id,prior);
  if(!old||old.lastWeek!==g.week-1)return;
  const field=old.adopted[manufacturerOf(id,g.companies.length)],series=field?old.sectors[field]:undefined,
    after=position(g,id,g.week);
  if(!field||!series?.divisor||after.failed||before.listed===after.listed&&before.qty===after.qty)return;
  const data=sectorCapital(g,old.adopted,field,g.week),
    corrected=data.cap==null?undefined:correctedCap(data.cap,after,before,split);
  let update:SectorSeries;
  if(data.cap==null||corrected==null)update=missing(series,g.week,data.missing??(!before.observed||!after.observed?"株価未観測":"時価総額安全上限"));
  else if(data.cap<=0||corrected<=0)update=missing(series,g.week,"構成銘柄なし");
  else{
    const divisor=series.divisor*(data.cap/corrected);
    update=finitePositive(divisor)?{...series,divisor}:missing(series,g.week,"指数未算出");
  }
  g.economy.sectorIndex={...old,sectors:{...old.sectors,[field]:update}};
}
export function recordYenSectorIndex(g:Game,week:number){
  world(g,week);const previous=sectorState(g);
  if(previous&&week<=previous.lastWeek)return;
  const contiguous=previous?.lastWeek===week-1,old=(contiguous?previous?.adopted:undefined)??{},
    next=adoption(g,week),fields=new Set([...Object.keys(previous?.sectors??{}),...Object.values(next)]);
  const sectors:Record<string,SectorSeries>={};
  for(const field of fields){
    if(!field)continue;
    const prior:SectorSeries=previous?.sectors[field]??{series:0,points:[]};
    const before=sectorCapital(g,old,field,week),after=sectorCapital(g,next,field,week);
    let series:SectorSeries={series:prior.series,points:prior.points};
    if(contiguous&&prior.divisor&&before.cap==null)series=missing(series,week,before.missing!);
    else if(contiguous&&prior.divisor&&before.cap!=null&&
      (before.listed>=3||(before.total>=3&&before.failed>0))){
      const value=before.cap/prior.divisor,continuing=after.cap!=null&&value>0&&after.listed>=3&&after.cap>0;
      const divisor=continuing?after.cap!/value:undefined;
      if(!Number.isFinite(value)||value<0||continuing&&!finitePositive(divisor))series=missing(series,week,"指数未算出");
      else{
        series.points=[...prior.points,{week,value,listed:before.listed,series:prior.series,
          ...(!continuing?{terminal:true as const}:{})}];
        if(continuing)series.divisor=divisor;
        else if(after.cap==null)series=missing(series,week,after.missing!);
      }
    }else if(after.cap==null)series=missing(series,week,after.missing!);
    else if(after.listed>=3&&after.cap>0){
      series.series=prior.series+1;series.divisor=after.cap!/100;
      series.points=[...prior.points,{week,value:100,listed:after.listed,series:series.series}];
    }
    if(series.points.length||series.missing||after.listed>=3||before.total>=3)sectors[field]=series;
  }
  g.economy.sectorIndex={moneyUnit:"JPY",lastWeek:week,adopted:next,sectors};
}
