import { remapSelection, remapStoreSelections } from "./productSelection";
import { lines } from "./portfolio";
import { openBook } from "./accounting";
import {requirePlayableMoneyWorld,addMoney} from "./money";
import {auditYenGroupBasis} from "./yenGroupBasis";
import type {Task,Unit} from "./types";
import type {Ref} from "./lifecycle";
import type {ProductSelection} from "./productSelection";
import { candidates, choosePlan } from "./entryPlan";
import { field } from "./catalog";
import { invalidateIndex } from "./indexes";
import { catalogue } from "./business";
import { firm } from "./economy";
import type { Game, Item } from "./types";

// NPC indices are permanent. The player occupies the last slot, including in historical references.
export function incorporate(g: Game) {
  requirePlayableMoneyWorld(g);
  if (g.week % 13 || g.week <= 52) return;
  const e = g.economy,
    home = g.companies.length;
  const incorporated = new Set(
    e.firms.map((f) => f.business?.management?.founder),
  );
  const founders = e.profiles.flatMap((p, id) =>
    p.founder &&
    p.management + p.knowledge + p.sense >= 205 &&
    !incorporated.has(id) &&
    p.executive == null &&
    !p.retired &&
    p.employer == null &&
    !g.people[id].hired
      ? [id]
      : [],
  );
  if (!founders.length) return;
  const capital = 1000;
  const options = candidates(
    {
      ...g,
      items: catalogue(g),
      technology: undefined,
      publicity: undefined,
      brand: 0,
      cash: capital,
      name: "",
    },
    capital,
  );
  const selected = [];
  let available = e.profiles.filter(
    (p, i) =>
      !p.retired &&
      !p.founder &&
      p.executive == null &&
      p.employer == null &&
      !g.people[i].hired,
  ).length;
  const limit = Math.min(
    Math.ceil(options.length / 12),
    Math.max(1, Math.floor(home / 60)),
  );
  const taken = new Set<number>();
  for (const id of founders) {
    if (selected.length >= limit) break;
    const plan = choosePlan(
      g,
      options.filter((o) => !taken.has(o.item) && o.roles.length <= available),
      id,
    );
    if (!plan) break;
    selected.push({ id, plan });
    available -= plan.roles.length;
    taken.add(plan.item);
  }
  if (!selected.length) return;
  shiftHome(g, selected.length);
  for (const { id, plan } of selected) {
    const p = e.profiles[id],
      i = g.companies.length;
    let name = p.founder;
    while (name === g.name || g.companies.some((c) => c.name === name))
      name += "新社";
    const specialty = field(g.items[plan.item]);
    p.career.push("第" + g.week + "週 " + name + " 創業");
    g.companies.push({ name, plants: 1, rate: 100, makes: [], buys: [] });
    const f = firm(g, i);
    f.founded = 2026 + Math.floor((g.week - 1) / 52);
    f.foundedWeek = g.week;
    Object.assign(f.ceo, {
      age: p.age,
      name: g.people[id].name,
      strategy: "成長投資",
      person: id,
    });
    p.executive = i;
    f.book = openBook(capital, 0);
    f.assets = capital;
    f.debt = 0;
    f.business = {
      units: [],
      inventory: {},
      groups: [],
      bank: 0,
      brand: 0,
      management: {
        specialty,
        founder: id,
        entry: { plan, stage: "準備", since: g.week, stalled: 0, attempts: 0 },
        events: [
          {
            week: g.week,
            text:
              "創業。代表は" +
              f.ceo.name +
              "。" +
              g.items[plan.item].name +
              "の" +
              plan.mode +
              "を計画",
          },
        ],
      },
    };
    e.firms.push(f);
    e.exchange!.splice(i, 0, {
      ...(g.industrial ? { lot: 10000 } : {}),
      listed: false,
      issued: 10,
      founder: 10,
      founderCash: 0,
      price: f.price,
      treasury: 0,
      funds: e.investors.map(() => 0),
      holders: {},
      bars: [],
      events: [],
      payouts: [],
    });
  }
}

export function shiftHome(g: Game, count: number) {
  requirePlayableMoneyWorld(g);
  shiftHomeReferences(g,count);
}
function shiftHomeReferences(g: Game, count: number) {
  const e = g.economy,
    home = g.companies.length;
  invalidateIndex(g);
  const next = home + count;
  if (g.controlledId === home) g.controlledId = next;
  const updateSelection = (r: {
    selection?: import("./productSelection").ProductSelection;
  }) => {
    if (r.selection)
      r.selection = remapSelection(
        r.selection,
        (id) => (id === home ? next : id),
        (ref) => {
          if (ref.company === home) ref.company = next;
        },
      );
  };
  const updateStore = (t?: import("./types").Task | null) => {
    if (t?.role === 3 && t.selections)
      t.selections = remapStoreSelections(
        t.selections,
        (id) => (id === home ? next : id),
        (ref) => {
          if (ref.company === home) ref.company = next;
        },
      );
  };
  for (const u of g.units) {
    updateStore(u.task);
    updateStore(u.vacancy);
    for (const t of [...lines(u.task), ...lines(u.vacancy)]) updateSelection(t);
  }
  for (const d of e.contracts) {
    updateSelection(d);
    if (d.buyer === home) d.buyer = next;
    if (d.seller === home) d.seller = next;
    if (d.owner === home) d.owner = next;
  }
  for (const trade of e.trades)
    for (const p of trade.products ?? [])
      if (p.ref.company === home) p.ref.company = next;
  for (const p of e.profiles)
    for (const a of p.assignments) if (a.company === home) a.company = next;
  function move(p: Item) {
    for (const lot of p.origins ?? [])
      if (lot.company === home) lot.company = next;
    if (p.supplier === home) p.supplier = next;
  }
  g.items.forEach(move);
  for (const f of e.firms) Object.values(f.business!.inventory).forEach(move);
  for (const m of e.markets)
    for (const p of m.products)
      if (p.ref?.company === home) p.ref.company = next;
  for (const a of g.news ?? []) {
    a.companies = a.companies.map((i) => (i === home ? next : i));
    if (a.internal === home) a.internal = next;
    if (a.product?.company === home) a.product.company = next;
  }
  for (const x of e.exchange!) {
    for (const a of x.capitalHistory ?? [])
      if (a.target === home) a.target = next;
    if (x.holders[home]) {
      x.holders[next] = x.holders[home];
      delete x.holders[home];
    }
  }

  if (g.group) {
    for (const link of [...g.group.loans, ...g.group.moves]) {
      if (link.from === home) link.from = next;
      if (link.to === home) link.to = next;
    }
    for (const row of Object.values(g.group.basis))
      if (row.parent === home) row.parent = next;
  }
  for (const f of e.firms) {
    const b = f.business!;
    if (b.absorbed?.by === home) b.absorbed.by = next;
    for (const u of b.units) {
      updateStore(u.task);
      updateStore(u.vacancy);
      for (const t of [...lines(u.task), ...lines(u.vacancy)]) {
        updateSelection(t);
        if (t.company === home) t.company = next;
        if (t.backups)
          t.backups = t.backups.map((i) => (i === home ? next : i));
      }
      for (const a of u.trades ?? []) if (a.company === home) a.company = next;
    }
  }
}

/** Validate every company-ID bearing reference that the remap owns. Product
 * SKU and person IDs are separate namespaces; historical SKU refs can remain
 * historical. Stable manufacturing identity is never inferred from Ref IDs. */
export function validateYenCompanyRefs(g:Game,forbidden?:number){
  const home=g.companies.length,e=g.economy;
  function check(ok:unknown,text:string):asserts ok{if(!ok)throw Error(text)}
  function entity(id:number,internal=false){
    check((internal&&id===-1)||(Number.isSafeInteger(id)&&id>=0&&id<=home&&id!==forbidden),
      "円法人の会社ID参照が不正です");
  }
  function npc(id:number){
    entity(id);check(id<home,"円法人のNPC所属参照が不正です");
  }
  const ref=(r:Ref)=>{entity(r.company);check(Number.isSafeInteger(r.sku)&&r.sku>=0,"円法人の製品参照が不正です")};
  function selection(s?:ProductSelection){
    if(!s||s.kind==="category")return;
    if(s.kind==="maker")entity(s.company);
    else{check(s.kind==="product","円法人の選択参照が不正です");ref(s.ref);}
  }
  function manufacturer(m?:string){
    if(m==null||m==="home")return;
    check(/^firm:(0|[1-9]\d*)$/.test(m),"円法人の実製造者識別が不正です");
    npc(+m.slice(5));
  }
  function task(t?:Task|null){
    if(t?.role===3&&t.selections)Object.values(t.selections).forEach(a=>a.forEach(selection));
    for(const l of lines(t)){
      entity(l.company,true);l.backups?.forEach(i=>entity(i,true));selection(l.selection);
    }
  }
  function units(us:Unit[]){
    for(const u of us){task(u.task);task(u.vacancy);u.trades?.forEach(a=>entity(a.company,true));}
  }
  function item(p:Item){
    if(p.supplier!=null)entity(p.supplier,true);
    for(const lot of p.origins??[]){ref(lot);manufacturer(lot.manufacturer);}
    for(const lot of p.batches??[])manufacturer(lot.manufacturer);
  }
  check(Array.isArray(g.items)&&Array.isArray(g.units)&&Array.isArray(e.contracts)&&Array.isArray(e.trades)&&
    Array.isArray(e.markets)&&Array.isArray(e.profiles)&&Array.isArray(g.people)&&e.profiles.length===g.people.length&&
    e.firms.every(f=>f.business&&Array.isArray(f.business.units)&&f.business.inventory),
    "円法人の実世界参照が不正です");
  if(g.controlledId!=null)entity(g.controlledId);
  units(g.units);g.items.forEach(item);
  for(const c of e.contracts){entity(c.owner);entity(c.seller);entity(c.buyer);selection(c.selection);}
  for(const t of e.trades)for(const p of t.products??[])ref(p.ref);
  for(const p of e.profiles){
    if(p.employer!=null)npc(p.employer);
    if(p.executive!=null)npc(p.executive);
    for(const a of p.assignments)entity(a.company);
  }
  for(const f of e.firms){
    const b=f.business!;
    if(b.absorbed)entity(b.absorbed.by);
    check(!b.shares?.length,"円法人の旧株式保有表示は未接続です");
    units(b.units);Object.values(b.inventory).forEach(item);
  }
  for(const m of e.markets)for(const p of m.products)if(p.ref)ref(p.ref);
  for(const n of g.news??[]){n.companies.forEach(i=>entity(i));if(n.internal!=null)entity(n.internal);if(n.product)ref(n.product);}
  for(const x of e.exchange!)for(const h of x.capitalHistory??[])if(h.target!=null)entity(h.target);
  check(!e.stockIndex||e.stockIndex.moneyUnit==="JPY","円法人の株価指数単位が不正です");
  check(!e.sectorIndex||e.sectorIndex.moneyUnit==="JPY","円法人の業種指数単位が不正です");
  if(e.sectorIndex)for(const key of Object.keys(e.sectorIndex.adopted))manufacturer(key);
  const ls=g.group;
  if(ls){
    if(ls.focus!=null)npc(ls.focus);
    for(const l of [...ls.loans,...ls.moves]){entity(l.from);entity(l.to);}
    for(const [key,b] of Object.entries(ls.basis)){npc(+key);entity(b.parent);}
    for(const r of [ls.absorption,...ls.rows.map(row=>row.absorption)])if(r){npc(r.id);entity(r.basis.parent);}
    for(const r of [...(ls.formationNoncash??[]),...ls.rows.flatMap(row=>row.formationNoncash??[])]){npc(r.to);entity(r.from);}
    for(const r of [...(ls.exits??[]),...ls.rows.flatMap(row=>row.exits??[])]){
      npc(r.id);entity(r.parent);
    }
  }
}
/** Explicit uncapitalized private legal slot for the integration foundation.
 * No startup choice, invented capital, staff or operating/public history.
 * The one nominal private founder unit has zero paid-in capital/wallet value;
 * real subsidiary issuance/funding replaces it in the next phase. */
export function appendYenEmptyEntity(source:Game,name:string):Game{
  const {a}=auditYenGroupBasis(source),home=source.companies.length,next=addMoney(home,1);
  if(typeof name!=="string"||!name.trim()||name!==name.trim()||name===source.name||
    source.companies.some(c=>c.name===name))throw Error("円法人の会社名が不正です");
  validateYenCompanyRefs(source);
  const g=structuredClone(source),e=g.economy;
  shiftHomeReferences(g,1);
  // Legacy home desks normally use -1; native explicit own-company refs are
  // legal too. Do not change the legacy path or numeric sentinel.
  for(const u of g.units){
    for(const l of [...lines(u.task),...lines(u.vacancy)]){
      if(l.company===home)l.company=next;
      if(l.backups)l.backups=l.backups.map(i=>i===home?next:i);
    }
    for(const t of u.trades??[])if(t.company===home)t.company=next;
  }
  if(g.group)for(const r of [...(g.group.exits??[]),...g.group.rows.flatMap(row=>row.exits??[])])
    if(r.parent===home)r.parent=next;
  if(g.group)for(const r of [g.group.absorption,...g.group.rows.map(row=>row.absorption)])
    if(r?.basis.parent===home)r.basis.parent=next;
  if(g.group)for(const r of [...(g.group.formationNoncash??[]),...g.group.rows.flatMap(row=>row.formationNoncash??[])])
    if(r.from===home)r.from=next;
  g.companies.push({name,rate:100,plants:0,buys:[],makes:[]});
  e.firms.push({
    business:{units:[],inventory:{},groups:[],bank:0,brand:0},
    formerExecutives:[],ceo:{tenure:null,age:0,strategy:"堅実経営",name:""},
    founded:2026+Math.floor((g.week-1)/52),foundedWeek:g.week,
    book:openBook(0,0,0,0,0,"JPY"),assets:0,debt:0,tech:0,plants:0,price:1,products:[],
    lastSales:g.items.map(()=>0),sold:g.items.map(()=>0),history:[]
  });
  e.exchange!.splice(home,0,{moneyUnit:"JPY",price:1,lot:1,issued:1,treasury:0,founder:1,founderCash:0,
    funds:e.investors.map(()=>0),holders:{},listed:false,bars:[],events:[],payouts:[]});
  validateYenCompanyRefs(g,home);
  const final=auditYenGroupBasis(g).a;
  // Existing actual books/wallet balances and the identified home stock
  // must survive insertion; equality is by native ledger value, not index.
  for(const [i,b] of a.books.entries()){
    const after=final.books[i===home?next:i];
    if(JSON.stringify(after)!==JSON.stringify(b))throw Error("円法人追加で既存元帳が変化しました");
  }
  for(const [i,x] of a.stocks.entries()){
    const expected=structuredClone(x);
    if(expected.holders[home]){expected.holders[next]=expected.holders[home];delete expected.holders[home];}
    for(const h of expected.capitalHistory??[])if(h.target===home)h.target=next;
    if(JSON.stringify(expected)!==JSON.stringify(final.stocks[i===home?next:i]))
      throw Error("円法人追加で既存株式・実履歴が変化しました");
  }
  if(e.investors.some((v,i)=>v.budget!==source.economy.investors[i].budget||
    v.shares!==source.economy.investors[i].shares)||g.cash!==source.cash||g.debt!==source.debt||g.seed!==source.seed)
    throw Error("円法人追加で既存財布・乱数が変化しました");
  return g;
}
