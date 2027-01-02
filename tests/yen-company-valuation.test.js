import assert from "node:assert/strict";
import test from "node:test";
import { publicYenQuote, publicYenMarketCapital } from "../src/engine/stocks.ts";
import { companyFinancialMetrics } from "../src/engine/companyFinancials.ts";
import { compareCompanies } from "../src/engine/companyComparables.ts";
import { companyScenarioDefaults, evaluateCompanyScenarios, evaluateScenario } from "../src/engine/companyScenarios.ts";
import { predictedValuation } from "../src/engine/stockOutlook.ts";
import { MAX_MONEY } from "../src/engine/money.ts";
function fixture(native=true, price=1000){
  const marker=native?{moneyUnit:"JPY"}:{};
  const actuals=[],publicFinancials=[];
  for(let first=1;first<=52;first+=13){
    const last=first+12;
    actuals.push({...marker,...(native?{complete:true}:{}),first,last,published:last,result:{sales:100000,operating:10000,net:5000}});
    publicFinancials.push({...marker,first,last,published:last,startAssets:120000,endAssets:120000,startEquity:100000,
      endEquity:100000,cash:300,debt:100,depreciation:200,dividend:1,operatingCF:1200,equipmentAcquired:200,
      equipmentSold:0,freeCashFlow:1000});
  }
  return {...marker,...(native?{quoteWeek:52}:{}),listed:true,price,issued:100,treasury:0,lot:100,events:[],
    outlook:{actuals,consensus:[]},publicFinancials,publicSegments:[{...marker,first:40,last:52,published:52,sales:100000,
      lines:[{category:"A",field:"化学",retailOwn:100000}]}]};
}
test("native時価総額/EV/実績EPS/BPS/倍率は同公開時点のlot基準、現物株は別",()=>{
  const x=fixture(),q=publicYenQuote(x,52),f=companyFinancialMetrics(x,52);
  assert.deepEqual(q,{week:52,marketCap:100000,shares:10000,units:100,priceYen:10,lotPrice:1000});
  assert.equal(f.moneyUnit,"JPY");assert.equal(f.marketCap,100000);assert.equal(f.ev,99800);
  assert.equal(f.annual.sales,400000);assert.equal(f.eps,200);assert.equal(f.bps,1000);
  assert.equal(f.epsPerTradingUnit,200);assert.equal(f.epsPerShare,2);assert.equal(f.bpsPerShare,10);
  assert.equal(f.per,5);assert.equal(f.pbr,1);assert.equal(f.ebitda,40800);
  assert.equal(f.fcf,4000);assert.equal(f.yield,.004);
  assert.equal(companyFinancialMetrics(x,51).marketCap,undefined);
  assert.equal(companyFinancialMetrics({...x,quoteWeek:undefined},52).per,null);
  const incomplete={...x,outlook:{actuals:x.outlook.actuals.slice(-2),consensus:[]}};
  const m=companyFinancialMetrics(incomplete,52);assert.equal(m.marketCap,100000);assert.equal(m.per,null);
  assert.equal(companyFinancialMetrics({...x,moneyUnit:undefined},52).marketCap,undefined);
  assert.equal(companyFinancialMetrics({...fixture(false),moneyUnit:"JPY",quoteWeek:52},52).marketCap,undefined);
});
test("同業JPYだけのpeer中央値、旧万円peer除外、相対参考株価の10000倍誤り防止",()=>{
  const x=fixture(),stocks=[x,fixture(),fixture(),fixture(),fixture(false,999999)];
  const before=JSON.stringify(stocks),r=compareCompanies(stocks,0,52);
  assert.equal(r.target.moneyUnit,"JPY");
  assert.equal(r.metrics.actualPer.count,3);assert.equal(r.metrics.actualPer.median,5);
  assert.equal(r.metrics.pbr.count,3);assert.equal(r.metrics.pbr.median,1);
  const p=r.references.find(r=>r.method==="公表PBR");
  assert.equal(p.equity,100000);assert.equal(p.reference,10);assert.equal(p.currentPriceYen,10);
  assert.equal(p.difference,0);
  const missing=compareCompanies([{...x,quoteWeek:53},...stocks.slice(1)],0,52);
  assert.equal(missing.metrics.actualPer.target,null);
  assert.equal(missing.references.find(r=>r.method==="公表PBR").reference,undefined);
  assert.equal(JSON.stringify(stocks),before);
});
test("円公表予想のEPS/PERは実取引単位価格と同単位だけ、将来情報の混入なし",()=>{
  const x=fixture(),forecast={moneyUnit:"JPY",week:52,forward:{first:53,last:104,
    range:{median:{sales:500000,operating:60000,net:25000}}}};
  x.outlook.consensus=[forecast];
  const f=companyFinancialMetrics(x,52);assert.equal(f.forecastEps,250);assert.equal(f.forecastPer,4);
  assert.deepEqual(predictedValuation(1000,100,forecast,"JPY"),{eps:250,per:4});
  assert.equal(predictedValuation(1000,100,forecast).per,null);
  assert.equal(companyFinancialMetrics(x,51).forecastPer,null);
  x.outlook.consensus=[{...forecast,moneyUnit:undefined}];
  assert.equal(companyFinancialMetrics(x,52).forecastPer,null);
  assert.equal(compareCompanies([x],0,52),undefined);
});
test("円DCF/利益倍率5年はnative参考額÷実株数、旧×10000なし・推定株価floorなし",()=>{
  const stocks=[fixture(),fixture(),fixture(),fixture()];
  const d=companyScenarioDefaults(stocks,0,52,20);
  assert.equal(d.moneyUnit,"JPY");assert.equal(d.shares,10000);assert.equal(d.actualPriceYen,10);
  const overrides={profit:{standard:{initialGrowth:0,permanentGrowth:0,discountRate:.1,exitPer:5}},
    fcf:{standard:{initialGrowth:0,permanentGrowth:0,discountRate:.1}}};
  const r=evaluateCompanyScenarios(stocks,0,52,20,overrides);
  const p=r.results.profit.standard,f=r.results.fcf.standard;
  assert.ok(Number.isSafeInteger(p.equity)&&Number.isSafeInteger(f.equity));
  assert.equal(p.sharePriceYen,p.equity/10000);assert.equal(f.sharePriceYen,f.equity/10000);
  assert.equal(f.equity,f.presentFlows+f.presentTerminal);
  const tiny=evaluateScenario("profit",{value:1,label:"x",growthSource:"x",initialGrowth:0},
    {initialGrowth:0,permanentGrowth:0,discountRate:.1,exitPer:1},10000,10,"JPY");
  assert.ok(tiny.sharePriceYen>0&&tiny.sharePriceYen<1);
  const unsafe=evaluateScenario("profit",{value:MAX_MONEY,label:"x",growthSource:"x",initialGrowth:0},
    {initialGrowth:0,permanentGrowth:0,discountRate:.1,exitPer:10},10000,10,"JPY");
  assert.match(unsafe.reason,/安全範囲/);
  assert.equal(companyScenarioDefaults([{...stocks[0],quoteWeek:53},...stocks.slice(1)],0,52,20),undefined);
});
test("公開全銘柄時価のchecked sum、欠測・混在・合計安全上限超過は未算出",()=>{
  const x=fixture();
  assert.equal(publicYenMarketCapital([x,x],52),200000);
  assert.equal(publicYenMarketCapital([x,fixture(false)],52),undefined);
  assert.equal(publicYenMarketCapital([x,{...x,quoteWeek:53}],52),undefined);
  const giant={...x,issued:1,lot:1,price:MAX_MONEY};
  assert.equal(publicYenMarketCapital([giant],52),MAX_MONEY);
  assert.equal(publicYenMarketCapital([giant,giant],52),undefined);
});

test("巨大4期合算overflowは年間だけ未算出、現在時価と完備単体BSは保持",()=>{
  const x=fixture();
  x.outlook.actuals=x.outlook.actuals.map(r=>({...r,result:{sales:MAX_MONEY,operating:1000,net:1000}}));
  const f=companyFinancialMetrics(x,52);
  assert.equal(f.annual,undefined);assert.equal(f.per,null);
  assert.equal(f.marketCap,100000);assert.equal(f.bps,1000);assert.equal(f.latest.endEquity,100000);
});
test("不正補足財務は未算出、負純資産/CFは合法、任意CF欠測をゼロ補完しない、quote週1以上",()=>{
  const x=fixture(),latest=x.publicFinancials.at(-1);
  x.publicFinancials=[{...latest,endEquity:MAX_MONEY+1}];
  assert.equal(companyFinancialMetrics(x,52).bps,null);
  x.publicFinancials=[{...latest,endEquity:-1,startEquity:-1,operatingCF:-1,equipmentAcquired:undefined,equipmentSold:undefined,freeCashFlow:undefined}];
  const f=companyFinancialMetrics(x,52);
  assert.equal(f.latest.endEquity,-1);assert.equal(f.latest.operatingCF,-1);assert.equal(f.bps,-.01);
  assert.equal(f.fcf,undefined);assert.equal(f.pbr,null);
  x.publicFinancials=[{...latest,freeCashFlow:1}];
  assert.equal(companyFinancialMetrics(x,52).latest,undefined);
  assert.equal(publicYenQuote({...x,quoteWeek:0},52),undefined);
  assert.equal(publicYenQuote({...x,quoteWeek:-1},52),undefined);
  assert.equal(publicYenQuote({...x,quoteWeek:1},0),undefined);
});

test("前年FCFの不正設備観測は成長率の実績根拠にせず初期仮定",()=>{
  const x=fixture();x.quoteWeek=104;
  x.outlook.actuals=[...x.outlook.actuals,...x.outlook.actuals.map(r=>({...r,first:r.first+52,last:r.last+52,published:r.published+52}))];
  x.publicFinancials=[...x.publicFinancials,...x.publicFinancials.map(r=>({...r,first:r.first+52,last:r.last+52,published:r.published+52}))];
  assert.equal(companyScenarioDefaults([x],0,104,20).fcf.initialGrowth,0);
  x.publicFinancials[0].freeCashFlow=1;
  const d=companyScenarioDefaults([x],0,104,20);
  assert.equal(d.fcf.initialGrowth,.01);assert.match(d.fcf.growthSource,/未観測/);
});
