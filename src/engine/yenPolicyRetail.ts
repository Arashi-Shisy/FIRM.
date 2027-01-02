import type { Game, Unit } from "./types";
import type { Company } from "./business";
import { categoryOf } from "./business";
import { loadFor, retail } from "./facilities";
import { aggregateFacilityPackage, allocateFacilityCohort, facilityUnitCapacity } from "./facilityCohorts";
import { fieldSupport, matureFieldCalibration } from "./yenFieldCapacity";
import { hireFieldStaff, planFieldStaff } from "./fieldStaff";
import { installYenFacilityCohort } from "./yenEquipment";
import { retailPointsForUnits } from "./retailCoefficients";
import { addMoney, multiplyMoney, sumMoney, transactionAmount } from "./money";

interface RetailExpansionFacts {
  labor: number; facilities: number; soldPoints: number; stockedShortagePoints: number;
  managementSpare: number; laborAvailable: number;
  wage: number; workerPoints: number;
  cash: number; reserve: number; packagePoints: number; packageCost: number; packageFee: number;
}

// A quarter's conservative investment, not an unlimited size target. Extra
// store work must be supported by existing stock AND unmet real market demand.
export function planRetailExpansion(f:RetailExpansionFacts) {
  const capacity=Math.min(f.labor,f.facilities);
  if(capacity<=0||f.soldPoints<capacity*0.9)return;
  const possible=f.labor+Math.min(f.managementSpare,f.laborAvailable)*f.workerPoints;
  const growth=Math.floor(Math.min(capacity*0.1,f.stockedShortagePoints,possible-capacity));
  if(growth<1)return;
  const target=capacity+growth;
  const hires=Math.max(0,Math.ceil((target-f.labor)/f.workerPoints));
  const equipment=Math.max(0,Math.ceil((target-f.facilities)/f.packagePoints));
  if(!hires&&!equipment)return;
  const cost=transactionAmount(f.packageCost,equipment);
  const recurring=addMoney(transactionAmount(f.wage,hires),transactionAmount(f.packageFee,equipment));
  // Skip the investment if the full step cannot preserve cash reserves.
  if(sumMoney([cost,f.reserve,multiplyMoney(recurring,4)])>f.cash)return;
  return {hires,equipment,target,cost};
}

function planStore(g:Game,c:Company,u:Unit,reserve:number) {
  const s=c.state,t=u.task,staff=u.fieldStaff;
  if(t?.role!==3||u.role!==3||u.manual||!staff||!u.ids.length||
    !u.facilityAllocationId||u.retailSales?.week!==g.week-1)return;
  const cap=facilityUnitCapacity(s.book!.facilityCohorts??[],{id:u.facilityAllocationId,role:3,key:retail});
  const management=fieldSupport(s,u);
  let soldPoints=0,stockedShortagePoints=0;
  // A product shared by several stores must not multiply the firm's residual
  // inventory; only one store per company is enlarged at each review, and a
  // market's shortage is allocated at most once across SKUs in that store.
  const shortages=new Map<number,number>();
  for(const [key,row] of Object.entries(u.retailSales.items)){
    const id=Number(key),p=s.items[id];
    if(!p||!t.list.includes(id)||!row.qty)continue;
    soldPoints+=retailPointsForUnits(p,row.qty);
    const marketId=categoryOf(c,id),m=g.economy.markets[marketId];
    if(!m||m.material)continue;
    const shortage=shortages.get(marketId)??Math.max(0,m.demand-m.supply);
    const quantity=Math.min(p.qty??0,shortage,row.qty);
    stockedShortagePoints+=retailPointsForUnits(p,quantity);
    shortages.set(marketId,shortage-quantity);
  }
  const spec=aggregateFacilityPackage(retail,g.week,false,"JPY");
  return planRetailExpansion({
    labor:loadFor(s,u),facilities:cap.capacity,soldPoints,stockedShortagePoints,
    managementSpare:Math.max(0,management.capacity-staff.count),
    laborAvailable:g.fieldStaffPool![3].available.count,
    wage:staff.weeklyWage,workerPoints:matureFieldCalibration[3].pointsPerWorker,
    cash:s.cash,reserve,packagePoints:spec.capacity,packageCost:spec.unitCost,packageFee:spec.unitFee,
  });
}

// Called on the cloned canonical world, after cash settlements and before
// payroll/book close. Legacy and early pilot worlds, human or group-controlled
// companies are not touched. No sales/stock or market history is manufactured.
export function expandPolicyRetail(g:Game,all:Company[],scope:ReadonlySet<number>){
  if(!g.yenMatureSeed||!g.fieldStaffPool||g.week<14||(g.week-1)%13!==0)return;
  for(const c of all){
    const s=c.state,b=s.book!,f=g.economy.firms[c.id];
    if(c.id>=g.companies.length||scope.has(c.id)||c.controller!=="policy"||
      b.closed||b.failed!=null||!f)continue;
    const recent=f.history.slice(-4);
    if(recent.length!==4||recent.at(-1)!.week!==g.week-1||
      recent.at(-1)!.profit<=0||sumMoney(recent.map(x=>x.profit))<=0)continue;
    const reserve=multiplyMoney(Math.max(...recent.map(x=>Math.max(0,x.sales-x.profit))),4);
    for(const u of s.units){
      const p=planStore(g,c,u,reserve);
      if(!p)continue;
      const staff=u.fieldStaff!;
      const target=staff.count+p.hires;
      const hired=hireFieldStaff(3,planFieldStaff(3,staff,target,staff.weeklyWage),g.fieldStaffPool,{
        count:p.hires,weeklyPayrollBudget:transactionAmount(staff.weeklyWage,target),week:g.week,
      });
      if(hired.count!==p.hires)continue;
      if(p.equipment){
        const batch=installYenFacilityCohort(s,retail,"growth:"+g.week+":"+u.facilityAllocationId,p.equipment,false);
        b.facilityCohorts=allocateFacilityCohort(b.facilityCohorts!,batch,{id:u.facilityAllocationId!,role:3,key:retail},p.equipment);
      }
      if(p.hires){u.fieldStaff=hired.staff;g.fieldStaffPool=hired.pool;}
      break;
    }
  }
}
