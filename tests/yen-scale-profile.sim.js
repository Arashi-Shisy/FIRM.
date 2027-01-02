// Independent calibration diagnostic, not the market gate. Assume full
// equipment use and standard invoice prices, no demand or supply shortage.
// Actual wages include procurement and sales specialists where relevant.
import {seedYenCatalog} from "../src/engine/yenCatalog.ts";
import {yenScaleProfile,pilotResidents,annualConsumerUnits} from "../src/engine/yenScaleProfile.ts";
import {materials,field} from "../src/engine/catalog.ts";
import {facility,retail,packageFor} from "../src/engine/facilities.ts";
const items=seedYenCatalog({seed:42});
const pay=60000;
const stats=new Map();
let totalEndMarket=0;
for(const p of items){
  const q=yenScaleProfile(p), input=materials(p).reduce((n,m)=>n+m.count*items[m.id].price,0),
    variable=input+p.yenProcessing, prod=packageFor(facility(p),false,"JPY"),
    shop=packageFor(retail,false,"JPY");
  const makerPrice=p.mat?p.price:Math.round(p.price*.65);
  const makerMargin=makerPrice-variable;
  const makerFixed=pay*(2+Number(input>0))+prod.fee+Math.ceil(prod.cost/prod.life);
  const makerCount=Math.floor(10*q.production);
  const makerPossible=makerMargin>0&&makerMargin*makerCount>=makerFixed;
  const retailPrice=p.price, wholesalePrice=Math.round(p.price*.8);
  const retailMargin=retailPrice-wholesalePrice, retailFixed=pay*2+shop.fee+Math.ceil(shop.cost/shop.life);
  const retailCount=p.mat?0:Math.floor(10*q.retail);
  const retailPossible=p.mat||retailMargin>0&&retailMargin*retailCount>=retailFixed;
  const annual=annualConsumerUnits(p,pilotResidents), value=annual*p.price;
  totalEndMarket+=value;
  const group=field(p), row=stats.get(group)??{group,total:0,makerInsufficient:0,retailInsufficient:0,negativeUnitMargin:0,annualGrossYen:0};
  row.total++;if(!makerPossible)row.makerInsufficient++;if(!retailPossible)row.retailInsufficient++;if(makerMargin<=0)row.negativeUnitMargin++;
  row.annualGrossYen+=value;stats.set(group,row);
  if(process.argv.includes("--items")&&(!makerPossible||!retailPossible))console.log(JSON.stringify({name:p.name,makerMargin,makerFixed,makerCount,retailMargin,retailFixed,retailCount,annual}));
}
console.table([...stats.values()]);
console.log({totalEndMarket});
