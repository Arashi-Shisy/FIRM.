import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_MONEY,
  addMoney,
  allocateMoney,
  assertMoney,
  convertMoney,
  formatMoneyAmount,
  fromLegacyMan,
  mulDivMoney,
  multiplyMoney,
  parseMoney,
  resolveMoneyUnit,
  subtractMoney,
  toYen,
  transactionAmount,
  yenPerMoneyUnit,
} from "../src/engine/money.ts";

test("金額単位は明示・欠測のみ従来万円・未定義値を勝手に解釈しない", () => {
  assert.equal(resolveMoneyUnit(), "legacy-man");
  assert.equal(resolveMoneyUnit("legacy-man"), "legacy-man");
  assert.equal(resolveMoneyUnit("JPY"), "JPY");
  assert.throws(() => resolveMoneyUnit("円"));
  assert.throws(() => resolveMoneyUnit(null));
  assert.equal(yenPerMoneyUnit(), 10000);
  assert.equal(yenPerMoneyUnit("JPY"), 1);
  assert.equal(fromLegacyMan(1000), 1000);
  assert.equal(fromLegacyMan(1000, "JPY"), 10000000);
  assert.equal(toYen(300, "JPY"), 300);
  assert.equal(toYen(300), 3000000);
});

test("1円・300円・1兆円・500兆円の加減乗と安全境界", () => {
  assert.equal(transactionAmount(1, 1), 1);
  assert.equal(transactionAmount(300, 33), 9900);
  assert.equal(transactionAmount(1000000000000, 500), 500000000000000);
  assert.equal(assertMoney(MAX_MONEY), MAX_MONEY);
  assert.equal(assertMoney(-MAX_MONEY), -MAX_MONEY);
  assert.equal(assertMoney(-0), 0);
  assert.equal(addMoney(500000000000000, 1), 500000000000001);
  assert.equal(subtractMoney(500000000000000, 1), 499999999999999);
  assert.throws(() => addMoney(MAX_MONEY, 1));
  assert.throws(() => subtractMoney(-MAX_MONEY, 1));
  assert.throws(() => multiplyMoney(MAX_MONEY, 2));
  assert.throws(() => transactionAmount(300, -1));
  assert.throws(() => transactionAmount(300, 0.5));
  for (const x of [NaN, Infinity, -Infinity, 0.001]) assert.throws(() => assertMoney(x));
});

test("整数除算の符号、ゼロ、半端の境界は明示された丸め", () => {
  const cases = [
    [7, 1, 3, 2, 3, 2],
    [-7, 1, 3, -3, -2, -2],
    [7, -1, 3, -3, -2, -2],
    [7, 1, -3, -3, -2, -2],
    [-7, -1, 3, 2, 3, 2],
    [3, 1, 2, 1, 2, 2],
    [-3, 1, 2, -2, -1, -1],
    [-1, 1, 2, -1, 0, 0],
    [-2, 1, 3, -1, 0, -1],
    [2, 1, 3, 0, 1, 1],
    [6, 1, 3, 2, 2, 2],
    [0, 1, 3, 0, 0, 0],
  ];
  for (const [a,b,d,f,c,r] of cases) {
    assert.equal(mulDivMoney(a,b,d,"floor"), f);
    assert.equal(mulDivMoney(a,b,d,"ceil"), c);
    assert.equal(mulDivMoney(a,b,d,"round"), r);
  }
  assert.throws(() => mulDivMoney(0, 1, 0, "floor"));
  assert.throws(() => mulDivMoney(1, 1, 2, "trunc"));
  assert.throws(() => mulDivMoney(0.1, 1, 2, "floor"));
});

test("中間積の安全範囲を超えても最終整数は厳密、最終範囲外は拒否", () => {
  const a = MAX_MONEY;
  assert.equal(mulDivMoney(a, a, a, "floor"), a);
  assert.equal(mulDivMoney(a, a - 1, a, "round"), a - 1);
  assert.equal(mulDivMoney(-a, a, a, "ceil"), -a);
  assert.equal(mulDivMoney(a, 1, 2, "floor"), (a - 1) / 2);
  assert.equal(mulDivMoney(a, 1, 2, "ceil"), (a + 1) / 2);
  assert.equal(mulDivMoney(a, 1, 2, "round"), (a + 1) / 2);
  assert.equal(mulDivMoney(-a, 1, 2, "round"), -(a - 1) / 2);
  assert.equal(mulDivMoney(1000000000000, 500000, 500001, "floor"), 999998000003);
  assert.throws(() => mulDivMoney(a, 2, 1, "floor"));
  assert.throws(() => mulDivMoney(a, a, a - 1, "ceil"));
  // Compare near the safe boundary against independent exact BigInt arithmetic.
  for (const [x,y,d] of [
    [a, a-2, a], [a-3, a-5, a-1], [a-8, 17, 19], [a-1, 1, 997]
  ]) {
    const n = BigInt(x)*BigInt(y), div = BigInt(d), q = n/div, r = n%div;
    assert.equal(mulDivMoney(x,y,d,"floor"), Number(q));
    assert.equal(mulDivMoney(x,y,d,"ceil"), Number(q + (r > 0n ? 1n : 0n)));
    assert.equal(mulDivMoney(x,y,d,"round"), Number(q + (2n*r >= div ? 1n : 0n)));
  }
});

test("按分は1円・端数・巨額・符号に関わらず合計を完全一致させる", () => {
  assert.deepEqual(allocateMoney(1,[1,1,1]),[1,0,0]);
  assert.deepEqual(allocateMoney(2,[1,1,1]),[1,1,0]);
  assert.deepEqual(allocateMoney(-2,[1,1,1]),[-1,-1,0]);
  assert.deepEqual(allocateMoney(300,[0,2,1]),[0,200,100]);
  assert.deepEqual(allocateMoney(0,[0,0]),[0,0]);
  const pieces = allocateMoney(MAX_MONEY,[300000000000000,200000000000000,1]);
  assert.equal(pieces.reduce((a,b)=>addMoney(a,b),0),MAX_MONEY);
  assert.ok(pieces.every(Number.isSafeInteger));
  assert.throws(()=>allocateMoney(1,[0,0]));
  assert.throws(()=>allocateMoney(1,[1,-1]));
  assert.throws(()=>allocateMoney(0,[MAX_MONEY,1]));
});

test("明示換算と入力文字列は最小単位を失わない", () => {
  assert.equal(convertMoney(10000,"JPY","legacy-man"),1);
  assert.throws(()=>convertMoney(1,"JPY","legacy-man"));
  assert.equal(convertMoney(9999,"JPY","legacy-man","floor"),0);
  assert.equal(convertMoney(9999,"JPY","legacy-man","ceil"),1);
  assert.equal(convertMoney(-5000,"JPY","legacy-man","round"),0);
  assert.throws(()=>convertMoney(MAX_MONEY,"legacy-man","JPY"));
  assert.equal(parseMoney("1","JPY"),1);
  assert.equal(parseMoney("300","JPY"),300);
  assert.equal(parseMoney("0.0001","JPY","万円"),1);
  assert.equal(parseMoney("-0.0001","JPY","万円"),-1);
  assert.equal(parseMoney("１,２３４.５６７８","JPY","万円"),12345678);
  assert.equal(parseMoney("500","JPY","兆円"),500000000000000);
  assert.equal(parseMoney("1.0000"),1);
  assert.equal(parseMoney("10000",undefined,"円"),1);
  assert.equal(parseMoney("0.0000","JPY"),0);
  assert.equal(parseMoney(String(MAX_MONEY),"JPY"),MAX_MONEY);
  assert.equal(parseMoney("-"+String(MAX_MONEY),"JPY"),-MAX_MONEY);
  for (const s of ["1e3","1,00","1.1","NaN","Infinity","", "1円", "1,2345","9007199254740992", "²", "⑩", "0".repeat(129)])
    assert.throws(()=>parseMoney(s,"JPY"));
  assert.throws(()=>parseMoney("0.00001","JPY","万円"));
  assert.throws(()=>parseMoney("1.0001"));
  assert.throws(()=>parseMoney("1",undefined,"円"));
});

test("表示は保存値と独立し、1円も大きな額も桁落ちさせない", () => {
  assert.equal(formatMoneyAmount(1000),"1,000 万円");
  assert.equal(formatMoneyAmount(300,"JPY"),"300 円");
  assert.equal(formatMoneyAmount(1,"JPY","万円"),"0.0001 万円");
  assert.equal(formatMoneyAmount(-1,"JPY","万円"),"-0.0001 万円");
  assert.equal(formatMoneyAmount(123456789,"JPY","億円"),"1.23456789 億円");
  assert.equal(formatMoneyAmount(1000000000000,"JPY","auto"),"1 兆円");
  assert.equal(formatMoneyAmount(500000000000000,"JPY","兆円"),"500 兆円");
  assert.equal(formatMoneyAmount(MAX_MONEY,undefined,"円"),"90,071,992,547,409,910,000 円");
  assert.equal(formatMoneyAmount(12345678,"JPY","万円"),"1,234.5678 万円");
  assert.equal(JSON.stringify({amount:parseMoney("1","JPY")}), '{"amount":1}');
});
