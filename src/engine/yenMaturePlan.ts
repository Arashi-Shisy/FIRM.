import { addMoney, transactionAmount, sumMoney, mulDivMoney } from "./money";
import { packageFor } from "./facilities";
import { matureFieldCalibration } from "./yenFieldCapacity";

// Opening allocation only. Existing businesses will make their own decisions
// later; this neither guarantees market shares nor grants ongoing subsidies.
export type MatureRoute = {company: number; direct: boolean; weight: number};
export function distributeOpeningQuantity(total:number,routes:readonly MatureRoute[]){
  if(!Number.isSafeInteger(total)||total<0||routes.some(x=>!Number.isSafeInteger(x.weight)||x.weight<=0))throw Error("成熟市場配分が不正です");
  if(!routes.length)return [];
  const weights=sumMoney(routes.map(r=>r.weight));
  let left=total;
  const result=routes.map(r=>{
    const count=mulDivMoney(total,r.weight,weights,"floor");
    left-=count;
    return {...r,count};
  });
  // At most routes.length-1 units of rounding. Highest weight gets first
  // residual, preserving deterministic order for tied routes.
  const order=result.map((_,i)=>i).sort((a,b)=>result[b].weight-result[a].weight||a-b);
  for(let i=0;left>0;i++,left--)result[order[i]].count++;
  return result;
}

export function planMatureUnit(role:1|3,points:number){
  if(!Number.isFinite(points)||points<=0)throw Error("成熟ユニット計画が不正です");
  const params=matureFieldCalibration[role];
  const hands=Math.max(0,Math.ceil((points-6)/params.pointsPerWorker));
  // Planned management score 45/100, not a guarantee. Real specialists still
  // determine capacity. Square-root team scaling makes splitting useful.
  const specialists=Math.max(1,Math.ceil((hands/(params.spanAtFullAbility*.45))**2));
  const large=points>10,count=Math.ceil(points/(large?30:10));
  return {hands,specialists,large,count};
}
export function maxMatureUnitPoints(role:1|3){return role===1?200:100;}

export function matureOpeningCapital(plans:readonly {
  staff:number;hands:number;role:number;equipment?:{key:string;large:boolean;count:number};
  variableCash:number;
}[]){
  const reserve=8;
  let plant=0,weekly=0;
  for(const p of plans){
    weekly=addMoney(weekly,addMoney(p.variableCash,
      addMoney(transactionAmount(80000,p.staff),transactionAmount(p.role===1?56000:48000,p.hands))));
    if(p.equipment){
      const x=packageFor(p.equipment.key,p.equipment.large,"JPY");
      plant=addMoney(plant,transactionAmount(x.cost,p.equipment.count));
      weekly=addMoney(weekly,transactionAmount(x.fee,p.equipment.count));
    }
  }
  const cash=addMoney(10000000,addMoney(plant,transactionAmount(weekly,reserve)));
  return transactionAmount(1000,Math.ceil(cash/1000));
}

/** Finite labour population for the mature experiment, not generated on demand.
 * 0.5% of residents per represented role is a game calibration, not an official
 * employment statistic. Retain the opening staffing needs as lower bound. */
export function matureLaborPopulation(residents:number,required:number){
  if(!Number.isSafeInteger(residents)||residents<=0||!Number.isSafeInteger(required)||required<0)
    throw Error("成熟労働人口が不正です");
  return Math.max(mulDivMoney(required,110,100,"ceil"),Math.floor(residents/200));
}
