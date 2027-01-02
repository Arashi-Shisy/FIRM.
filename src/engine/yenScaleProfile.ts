// Provisional *game* calibration for the opt-in mass-quantity economy.
// These are physical item counts, not money or actual industrial statistics.
// Production units per point and store sales per point are independent.
// Annual consumer purchases are per million residents. Intermediate inputs
// have no consumer demand; the downstream bill of materials supplies demand.
export type YenScaleProfile = Readonly<{
  production: number;
  retail: number | null;
  annualPerMillion: number | null;
}>;
const entries: Record<string, YenScaleProfile> = Object.create(null);
function define(names: string, production: number, retail: number | null = null,
  annualPerMillion: number | null = null) {
  if ((retail === null) !== (annualPerMillion === null) ||
    ![production, ...(retail === null ? [] : [retail])].every(n =>
      Number.isFinite(n) && n > 0 && Number.isSafeInteger(120000 / n)) ||
    (annualPerMillion !== null && (!Number.isSafeInteger(annualPerMillion) || annualPerMillion <= 0)))
    throw Error("円量産の初期条件が不正です");
  for (const name of names.split(" ")) {
    if (!name || Object.hasOwn(entries, name)) throw Error("円量産の品目が重複しています " + name);
    entries[name] = Object.freeze({production, retail, annualPerMillion});
  }
}
// Upstream mass materials and process intensity.
define("鋼材 銅 ガラス 合金", 500);
define("繊維 天然ゴム 活性炭", 1000);
define("化学原料 樹脂 植物油 パルプ", 4000);
define("シリコン リチウム", 400);
define("原皮", 200);
define("電子部品 回路基板 半導体 センサー LED素子", 400);
define("電池 フィルター 織物 ファスナー ゴム底 中綿 ニット生地", 400);
define("カメラモジュール 無線モジュール 音響ユニット 記憶装置 電源ユニット", 100);
define("断熱材 防水生地 革部材", 200);
define("タイヤ モーター 液晶パネル 演算基板 ポンプ ヒーター 熱交換器", 50);
define("制動装置 圧縮機", 20);
define("変速機 車体パネル", 10);
define("界面活性剤 香料 保湿剤 包装容器 紙箱", 4000);
// Electronics: consumer purchase frequency is independent of selling price.
define("デスクトップPC", 20, 10, 50000);
define("プロジェクター", 20, 10, 20000);
define("ドローン", 20, 10, 30000);
define("スマートフォン", 50, 40, 330000);
define("ノートPC", 30, 20, 150000);
define("タブレット", 40, 30, 120000);
define("カメラ", 20, 10, 40000);
define("モニター", 40, 30, 120000);
define("ゲーム機 携帯ゲーム機", 40, 30, 80000);
define("スマートグラス", 30, 20, 30000);
define("スマートウォッチ", 50, 40, 150000);
define("ルーター プリンター", 60, 40, 90000);
define("電子書籍端末 防犯カメラ 電子辞書", 40, 30, 40000);
define("外付けSSD", 100, 80, 130000);
define("スピーカー ウェブカメラ", 100, 80, 100000);
define("無線マウス キーボード", 200, 150, 200000);
define("ヘッドホン", 100, 80, 150000);
define("イヤホン スマートタグ", 200, 150, 250000);
// Large appliances vs portable, quick checkout goods.
define("冷蔵庫 洗濯機 エアコン", 20, 10, 50000);
define("冷凍庫 ワインセラー 食洗機 乾燥機 ホームシアター", 20, 10, 20000);
define("TV", 30, 20, 90000);
define("掃除機 電子レンジ", 40, 30, 100000);
define("除湿機 空気清浄機 炊飯器", 40, 30, 60000);
define("浄水器 加湿器 コーヒーメーカー", 100, 80, 70000);
define("電気毛布 扇風機 ミキサー トースター", 100, 80, 80000);
define("ドライヤー 電気ケトル 卓上ライト", 150, 100, 150000);
define("電動歯ブラシ", 150, 100, 100000);
// Apparel: more frequent purchases, independent shop fitting overhead.
define("アウター コート 革靴 ブーツ ジャケット ダウンベスト レインウェア", 100, 80, 250000);
define("靴 リュック 財布", 150, 100, 500000);
define("ボトムス スポーツウェア サンダル", 200, 150, 700000);
define("トップス", 300, 200, 1800000);
define("ニット帽 マフラー 手袋 トートバッグ", 300, 200, 500000);
// Consumables use mass process/packing lines and repeat checkout.
define("香水", 100, 80, 200000);
define("日焼け止め クリーム コスメ 化粧水", 500, 300, 1500000);
define("シャンプー 整髪料 リップバーム", 1000, 500, 3000000);
define("柔軟剤 歯磨き粉 ハンドソープ 消臭剤", 1000, 1000, 4000000);
define("食器用洗剤 洗濯洗剤 石けん 入浴剤 漂白剤 固形洗剤", 2000, 1000, 5000000);
// Vehicles are high-value durable goods with negotiation overhead.
define("SUV セダン ミニバン ワゴン 電気自動車", 5, 2, 5000);
define("小型トラック 配送バン", 5, 2, 1500);
define("スーパーカー スポーツカー", 1, 0.5, 300);
define("コンパクトカー 軽自動車", 10, 3, 8000);
define("クーペ", 5, 2, 1500);
define("電動バイク 電動自転車", 20, 10, 7500);
export const yenScaleProfiles = Object.freeze(entries);
export const pilotResidents = 100_000_000;

export function yenScaleProfile(p: {name: string; category?: string}) {
  const row = entries[p.category ?? p.name];
  if (!row) throw Error("円量産の品目条件がありません " + (p.category ?? p.name));
  return row;
}
export function annualConsumerUnits(p: {name: string; category?: string}, residents: number) {
  if (!Number.isSafeInteger(residents) || residents <= 0)
    throw Error("人口が不正です");
  const frequency = yenScaleProfile(p).annualPerMillion;
  if (frequency === null) return 0;
  const total = BigInt(frequency) * BigInt(residents);
  const units = Number((total + 500000n) / 1000000n);
  if (!Number.isSafeInteger(units)) throw Error("年間需要が範囲外です");
  return units;
}
export function weeklyConsumerUnits(p: {name: string; category?: string}, residents: number) {
  return Math.round(annualConsumerUnits(p, residents) / 52);
}

// The mature population/frequency profile fixes long-run baseline volume.
// Price affects contemporaneous demand through the elasticity term in
// exchange.ts; repeatedly adding a cheap-price signal to potential would
// double-count that effect and manufacture secular growth at an unchanged price.
export function maturePotentialSignal(innovation:number,macroDemand:number){
  if(!Number.isFinite(innovation)||!Number.isFinite(macroDemand))
    throw Error("円成熟市場の実需要条件が不正です");
  return innovation+(macroDemand-100)/150;
}
