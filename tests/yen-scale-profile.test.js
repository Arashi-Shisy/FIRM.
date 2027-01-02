import test from "node:test";
import assert from "node:assert/strict";
import { seedYenCatalog } from "../src/engine/yenCatalog.ts";
import { yenScaleProfile, yenScaleProfiles, annualConsumerUnits, weeklyConsumerUnits, pilotResidents } from "../src/engine/yenScaleProfile.ts";
import { productionCoefficient } from "../src/engine/productionCoefficients.ts";
import { retailCoefficient } from "../src/engine/retailCoefficients.ts";

test("量産候補は150基礎品目を重複なくカバーし、BOM素材に消費需要を付与しない",()=>{
  const items=seedYenCatalog({seed:42});
  assert.equal(items.length,Object.keys(yenScaleProfiles).length);
  for(const p of items){
    const row=yenScaleProfile(p);
    assert.ok(row.production>0);
    assert.equal(row.retail===null,!!p.mat,p.name);
    assert.equal(row.annualPerMillion===null,!!p.mat,p.name);
    assert.equal(weeklyConsumerUnits(p,pilotResidents)===0,!!p.mat,p.name);
  }
});
test("価格に依存せず、量産と売場・購買頻度を独立して設定する",()=>{
  const phone={name:"スマートフォン",price:120000},detergent={name:"食器用洗剤",price:300};
  assert.equal(yenScaleProfile({...phone,price:1}),yenScaleProfile(phone));
  assert.equal(yenScaleProfile({name:"新製品",category:phone.name}),yenScaleProfile(phone));
  assert.ok(yenScaleProfile(detergent).production>yenScaleProfile(detergent).retail);
  assert.ok(annualConsumerUnits(detergent,pilotResidents)>annualConsumerUnits(phone,pilotResidents));
  assert.ok(annualConsumerUnits(phone,pilotResidents)*phone.price>1e12);
  assert.equal(weeklyConsumerUnits(phone,pilotResidents),Math.round(33000000/52));
  assert.throws(()=>weeklyConsumerUnits(phone,0));
  assert.throws(()=>yenScaleProfile({name:"未登録"}));
  // Calibration is not yet enabled in any existing world or engine path.
  assert.equal(productionCoefficient(detergent),8);
  assert.equal(retailCoefficient(detergent),6);
});

import {maturePotentialSignal} from "../src/engine/yenScaleProfile.ts";
test("人口・購買頻度の成熟市場では、革新も景況変化もない場合に潜在需要を増幅しない",()=>{
  assert.equal(maturePotentialSignal(0,100),0);
  assert.equal(maturePotentialSignal(0.25,100),0.25);
  assert.ok(maturePotentialSignal(0,90)<0);
  assert.throws(()=>maturePotentialSignal(0,NaN));
});
