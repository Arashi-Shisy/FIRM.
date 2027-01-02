import type { Game, Unit, Task } from "./types";
import { seedYenCatalog } from "./yenCatalog";
import { generateCompanies } from "./generation";
import { firm, entrant } from "./economy";
import { materials, random } from "./catalog";
import { openBook, assets } from "./accounting";
import {
  createFieldLaborPool,
  emptyFieldCohort,
  planFieldStaff,
  hireFieldStaff,
} from "./fieldStaff";
import { firmState } from "./business";
import { facility, retail } from "./facilities";
import { installYenFacilityCohort } from "./yenEquipment";
import { allocateFacilityCohort } from "./facilityCohorts";
import { auditYenCheckpoint } from "./yenCheckpoint";
import {
  transactionAmount,
  addMoney,
  mulDivMoney,
  fromLegacyMan,
} from "./money";
import { productionCoefficient } from "./productionCoefficients";
import { retailCoefficient } from "./retailCoefficients";
import { lines, pack } from "./portfolio";
import { isTrade } from "./types";
import type { Stock } from "./stocks";
import {weeklyConsumerUnits} from "./yenScaleProfile";
import {distributeOpeningQuantity,planMatureUnit,maxMatureUnitPoints,matureOpeningCapital,matureLaborPopulation} from "./yenMaturePlan";

function openingStock(capital: number): Stock {
  const price = 1000,
    issued = capital / price;
  return {
    moneyUnit: "JPY",
    price,
    lot: 1,
    issued,
    treasury: 0,
    founder: issued,
    founderCash: 0,
    funds: [],
    holders: {},
    listed: false,
    bars: [],
    events: [],
    payouts: [],
  };
}

// Private calibration scenario. No public new-game entry. The opening
// distribution describes assignments only, never eligibility for a new task.
export function seedYenScenario(seed: number, mass?: {population:number;mature?:true}) {
  if(mass&&(!Number.isSafeInteger(mass.population)||mass.population<=0))throw Error("円試験の人口が不正です");
  const rng = { seed },
    items = seedYenCatalog(rng,mass?"mass-v1":undefined),
    name = "創業社";
  // Industry allocation still compares 25/60 万円 price bands. Only
  // this transient classification view uses that scale.
  const companies = generateCompanies(
    items.map(p=>({...p,price:p.price/10000})),rng,500,name);

  const capital = 10000000;
  const g: Game = {
    id: "yen-" + seed,
    name,
    seed: rng.seed,
    week: 1,
    worldSize: 500,
    industrial: true,
    controlledId: companies.length,
    economyScale: "expanded-v1",
    moneyUnit: "JPY",
    ...(mass?{yenPopulation:mass.population,...(mass.mature?{yenMatureSeed:true as const}:{})}:{}),
    cash: capital,
    book: openBook(capital, 0, 0, 0, capital, "JPY"),
    debt: 0,
    brand: 0,
    stock: 1000,
    units: [],
    people: [],
    items,
    history: [],
    companies,
    economy: {
      demand: 100,
      rate: 20,
      bank: 0,
      proceeds: 0,
      wage: 80000,
      prices: items.map(() => 100),
      markets: [],
      groups: [],
      investors: [],
      contracts: [],
      trades: [],
      profiles: [],
      firms: [],
      exchange: [],
      sequence: 0,
      capitalSeed: seed,
    },
  };
  const e = g.economy;
  const need = [0, 0, 0, 0];
  const plans = companies.map(() => [] as {task:Task;hands:number;mature?:ReturnType<typeof planMatureUnit>}[]);
  const desk = (
    seller: number,
    buyer: number,
    item: number,
    count: number,
    rate: number,
  ) => {
    const id = (e.sequence = addMoney(e.sequence!, 1));
    const price = mulDivMoney(items[item].price, rate, 100, "round");
    e.contracts.push({
      id,
      owner: seller,
      seller,
      buyer,
      item,
      sku: item,
      price,
      count,
      credit: false,
      opened: 1,
      status: "pending",
      term: 52,
      due: 0,
      delivered: 0,
      amount: 0,
      profit: 0,
      misses: {},
      trust: 0,
    });
    for (const buy of [false, true]) {
      plans[buy ? buyer : seller].push({
        hands: 0,
        task: {
          role: buy ? 6 : 2,
          label: "継続契約 #" + id,
          item,
          company: buy ? seller : buyer,
          buy,
          count,
          contractId: id,
        },
      });
    }
  };
  function add(id: number, task: Task, points: number) {
    const mature=mass?.mature&&(task.role===1||task.role===3)?planMatureUnit(task.role,points):undefined;
    const hands=mature?.hands??Math.max(0,Math.ceil(points-7));
    need[task.role] += hands;
    plans[id].push({task,hands,...(mature?{mature}:{})});
  }
  function make(id: number, sku: number, n: number) {
    const points = n / productionCoefficient(items[sku]);
    const lines = Math.ceil(points / (mass?.mature?maxMatureUnitPoints(1):18));
    for (let i = 0; i < lines; i++) {
      const target = Math.floor(n / lines) + (i < n % lines ? 1 : 0);
      add(
        id,
        {
          role: 1,
          item: sku,
          label: "生産",
          target,
          stock: transactionAmount(n, 2),
        },
        target / productionCoefficient(items[sku]),
      );
    }
  }
  function store(id: number, item: number, count: number) {
    const pts = count / retailCoefficient(items[item]),
      lines = Math.ceil(pts / (mass?.mature?maxMatureUnitPoints(3):18));
    for (let i = 0; i < lines; i++)
      add(
        id,
        {
          role: 3,
          label: "店舗",
          name: "店舗" + plans[id].length,
          list: [item],
          rate: companies[id].rate,
        },
        pts / lines,
      );
  }
  const producers = items.map(() => [] as number[]),
    traders = items.map(() => [] as number[]);
  for (const [id, c] of companies.entries()) {
    for (const sku of c.makes ?? []) producers[sku].push(id);
    if (c.channel === "卸売")
      for (const sku of c.buys ?? []) traders[sku].push(id);
  }
  const openingRetail=items.map(()=>new Map<number,number>()),openingDirect=items.map(()=>new Map<number,number>()),dedicatedOpening=items.map(()=>new Set<number>());
  if(mass?.mature){
    for(const [id,p] of items.entries()){
      if(p.mat)continue;
      const resellers=companies.flatMap((c,i)=>c.channel==="小売"&&c.buys?.includes(id)?[i]:[]);
      // Allocate room for dedicated makers via the real downstream buyers.
      // Excess small producers retain a direct channel, instead of silently
      // becoming inactive simply because a large buyer chose one counterparty.
      const expectedBuyers=traders[id].length?Math.min(traders[id].length,resellers.length):resellers.length;
      const small=producers[id].filter(i=>companies[i].plants===1);
      for(const company of small.slice(0,expectedBuyers*2))dedicatedOpening[id].add(company);
      const directs=producers[id].filter(i=>!dedicatedOpening[id].has(i));
      const routes=[...resellers.map(company=>({company,direct:false,weight:companies[company].plants!**2})),...directs.map(company=>({company,direct:true,weight:companies[company].plants!**2}))];
      // Uneven opening coverage allows both shortages and overcapacity; the
      // same market subsequently uses the ordinary price/quality allocation.
      const coverage=70+(id*17%51);
      const total=mulDivMoney(weeklyConsumerUnits(p,mass.population),coverage,100,"round");
      for(const r of distributeOpeningQuantity(total,routes))
        if(r.count)(r.direct?openingDirect:openingRetail)[id].set(r.company,r.count);
    }
  }
  const demand = items.map(() => new Map<number, number>());
  const orders = items.map(() => new Map<number, number>());
  function addOrder(map: Map<number, number>, id: number, n: number) {
    map.set(id, addMoney(map.get(id) ?? 0, n));
  }
  const pick = (list: number[], map: Map<number, number>) =>
    list.reduce((a, b) =>
      (map.get(a) ?? 0) / companies[a].plants! <=
      (map.get(b) ?? 0) / companies[b].plants!
        ? a
        : b,
    );
  const wholesale = items.map(() => new Map<number, number>());
  for (const [id, c] of companies.entries()) {
    if (c.channel !== "小売") continue;
    for (const item of c.buys ?? []) {
      const n = mass?.mature?(openingRetail[item].get(id)??0):Math.max(
        1,
        Math.floor((4 + c.plants!) * retailCoefficient(items[item])),
      );
      if(!n)continue;
      store(id, item, n);
      if (traders[item].length) {
        const peer = pick(traders[item], wholesale[item]);
        addOrder(wholesale[item], peer, n);
        desk(peer, id, item, n, 80);
      } else addOrder(demand[item], id, n);
    }
  }
  for (const [id, book] of wholesale.entries())
    for (const [buyer, n] of book) addOrder(demand[id], buyer, n);
  const depth = (id: number): number =>
    Math.max(0, ...materials(items[id]).map((x) => 1 + depth(x.id)));
  for (const sku of items
    .map((_, i) => i)
    .sort((a, b) => depth(b) - depth(a))) {
    const p = items[sku],
      output = orders[sku];
    for (const [buyer, n] of demand[sku]) {
      const sellers = producers[sku].filter((id) => id !== buyer);
      if(mass?.mature&&sellers.length){
        const preferred=(id:number)=>dedicatedOpening[sku].has(id)&&!output.has(id)?0:1;
        const chosen=sellers.slice().sort((a,b)=>preferred(a)-preferred(b)||
          (output.get(a)??0)/companies[a].plants!-(output.get(b)??0)/companies[b].plants!||a-b).slice(0,3);
        for(const r of distributeOpeningQuantity(n,chosen.map(company=>({company,direct:false,weight:companies[company].plants!})))){
          if(!r.count)continue;
          addOrder(output,r.company,r.count);desk(r.company,buyer,sku,r.count,p.mat?100:65);
        }
      }else{
        const seller=sellers.length?pick(sellers,output):buyer;
        addOrder(output,seller,n);
        if(seller!==buyer)desk(seller,buyer,sku,n,p.mat?100:65);
      }
    }
    for (const id of producers[sku]) {
      if (p.mat) continue;
      if (!mass?.mature&&output.has(id) && companies[id].plants === 1) continue;
      const n = mass?.mature?(openingDirect[sku].get(id)??0):Math.max(
        1,
        Math.floor(
          (4 + companies[id].plants!) *
            Math.min(productionCoefficient(p), retailCoefficient(p)),
        ),
      );
      if(!n)continue;
      store(id, sku, n);
      addOrder(output, id, n);
    }
    for (const [id, n] of output) {
      make(id, sku, n);
      for (const m of materials(p))
        addOrder(demand[m.id], id, transactionAmount(n, m.count));
    }
  }
  // At least four management points per desk. Reserve a point per
  // active route and keep the three-counterparty limit for each item.
  for (const plan of plans) {
    for (const role of [2, 6] as const) {
      const desks: typeof plan = [];
      for (let i = 0; i < plan.length;) {
        const t = plan[i].task;
        if (!isTrade(t) || t.role !== role) {
          i++;
          continue;
        }
        const available = desks.find(({ task }) => {
          const rows = lines(task);
          return (
            rows.length < 4 && rows.filter((r) => r.item === t.item).length < 3
          );
        });
        if (!available) {
          desks.push(plan[i++]);
          continue;
        }
        available.task = pack([...lines(available.task), t])!;
        plan.splice(i, 1);
      }
    }
  }
  const workers = (role: 1 | 3) => ({
    ...emptyFieldCohort(),
    count: mass?.mature?matureLaborPopulation(mass.population,need[role]):Math.ceil(need[role]*1.1),
  });
  const productionPool=workers(1),retailPool=workers(3);
  if(mass?.mature&&addMoney(productionPool.count,retailPool.count)>mass.population)
    throw Error("成熟現場労働人口が世界人口を超えています");
  g.fieldStaffPool = createFieldLaborPool({ 1: productionPool, 3: retailPool });
  for (const [id, plan] of plans.entries()) {
    const c = companies[id],
      f = firm(g, id);
    c.makes = plan.flatMap(({ task: t }) => (t.role === 1 ? [t.item] : []));
    c.buys = plan.flatMap(({ task }) =>
      lines(task)
        .filter((t) => t.buy)
        .map((t) => t.item),
    );
    f.products = [...new Set(c.makes)];
    const stake=mass?.mature?matureOpeningCapital(plan.map(({task,hands,mature})=>{
      const role=task.role;
      const equipment=mature&&(role===1||role===3)?{key:role===3?retail:facility(items[task.item]),large:mature.large,count:mature.count}:undefined;
      const variableCash=role===1?transactionAmount(items[task.item].yenProcessing!,task.target??0):
        role===6?lines(task).reduce((n,t)=>{
          const deal=e.contracts.find(d=>d.id===t.contractId)!;
          return addMoney(n,transactionAmount(deal.price,deal.count));
        },0):0;
      return {staff:mature?.specialists??1,hands,role,equipment,variableCash};
    })):plan.reduce(
      (s, { hands }) =>
        addMoney(s, addMoney(4000000, transactionAmount(hands, 1000000))),
      capital,
    );
    f.book = openBook(stake, 0, 0, 0, stake, "JPY");
    f.assets = stake;
    f.debt = 0;
    f.price = 1000;
    f.business = {
      units: [],
      inventory: {},
      groups: [],
      bank: 0,
      brand: 40 + random(g, 30),
    };
    e.firms.push(f);
    e.exchange!.push(openingStock(stake));
  }
  e.exchange!.push(openingStock(capital));
  for (const [id, plan] of plans.entries()) {
    const s = firmState(g, id);
    for (const [i, { task, hands,mature }] of plan.entries()) {
      const role = task.role,key="u"+i;
      const u:Unit={name:key,role,task,ids:[]};
      for(let j=0;j<(mature?.specialists??1);j++){
        const person=g.people.length;entrant(g,id);u.ids.push(person);
        g.people[person].salary=fromLegacyMan(g.people[person].salary,"JPY");
        g.people[person].unit=key;e.profiles[person].job=role;
      }
      s.units.push(u);
      if (task.role !== 1 && task.role !== 3) continue;
      const type = task.role === 3 ? retail : facility(items[task.item]);
      const batch = installYenFacilityCohort(s,type,key,mature?.count??1,mature?.large??(hands>3));
      u.facilityAllocationId = key;
      s.book!.facilityCohorts = allocateFacilityCohort(
        s.book!.facilityCohorts!,
        batch,
        { id: key, role, key: type },
        mature?.count??1,
      );
      if (hands) {
        const wage = task.role === 1 ? 56000 : 48000;
        const hired = hireFieldStaff(
          role,
          planFieldStaff(role, undefined, hands, wage),
          g.fieldStaffPool,
          {
            count: hands,
            weeklyPayrollBudget: transactionAmount(wage, hands),
            week: g.week,
          },
        );
        u.fieldStaff = hired.staff;
        g.fieldStaffPool = hired.pool;
      }
    }
    e.firms[id].assets = assets(s.book!.balance, "JPY");
  }
  auditYenCheckpoint(g);
  return g;
}
