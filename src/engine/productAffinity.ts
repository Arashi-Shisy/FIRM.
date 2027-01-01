import type { Item, Role } from "./types";

/** Explicit category families: technology/process and commercial channel.
 * These are learning affinities, not restrictions on business activity.
 * Keep names stable across SKU upgrades, save/load, and world sizes.
 */
const technicalFamilies = {
  mobile: "スマートフォン タブレット",
  wearable: "スマートウォッチ スマートグラス スマートタグ",
  computer: "ノートPC デスクトップPC 電子書籍端末 電子辞書",
  network: "ルーター",
  camera: "カメラ ウェブカメラ 防犯カメラ",
  audio: "イヤホン スピーカー ヘッドホン",
  peripherals: "プリンター 無線マウス キーボード 外付けSSD",
  display: "モニター TV プロジェクター ホームシアター",
  gaming: "ゲーム機 携帯ゲーム機",
  drone: "ドローン",
  cooling: "冷蔵庫 エアコン 冷凍庫 除湿機 ワインセラー",
  washing: "洗濯機 食洗機 乾燥機",
  air: "掃除機 扇風機 空気清浄機 加湿器",
  heating: "ドライヤー 電気ケトル 電子レンジ 炊飯器 トースター 電気毛布",
  smallMotor: "ミキサー 電動歯ブラシ コーヒーメーカー",
  water: "浄水器",
  lighting: "卓上ライト",
  clothing:
    "アウター トップス ボトムス ジャケット コート スポーツウェア レインウェア ダウンベスト",
  knit: "ニット帽 マフラー 手袋",
  bags: "リュック 財布 トートバッグ",
  footwear: "靴 革靴 サンダル ブーツ",
  detergent: "食器用洗剤 洗濯洗剤 柔軟剤 消臭剤 漂白剤 固形洗剤",
  toiletry: "シャンプー 石けん 歯磨き粉 ハンドソープ 入浴剤",
  cosmetics: "コスメ 日焼け止め 化粧水 香水 整髪料 クリーム リップバーム",
  cars: "コンパクトカー SUV セダン ミニバン ワゴン クーペ 軽自動車",
  performanceCars: "スーパーカー スポーツカー",
  ev: "電気自動車",
  commercialVehicles: "小型トラック 配送バン",
  twoWheel: "電動バイク 電動自転車",
  rawMetal: "鋼材 合金 銅",
  rawElectronics: "電子部品 シリコン リチウム",
  rawChem: "化学原料 樹脂 活性炭 天然ゴム 植物油",
  rawTextile: "繊維 原皮 パルプ",
  glass: "ガラス",
  electronics:
    "回路基板 半導体 液晶パネル 電源ユニット カメラモジュール 無線モジュール 音響ユニット 記憶装置 演算基板 センサー LED素子",
  battery: "電池",
  mechanical: "モーター 圧縮機 熱交換器 ポンプ ヒーター",
  filtration: "フィルター 断熱材",
  textileParts: "織物 防水生地 中綿 ニット生地",
  fashionParts: "ファスナー ゴム底 革部材",
  chemicalParts: "界面活性剤 香料 保湿剤",
  packaging: "包装容器 紙箱",
  autoParts: "タイヤ 変速機 車体パネル 制動装置",
} as const;
const commercialFamilies = {
  digital:
    "スマートフォン タブレット スマートウォッチ ノートPC デスクトップPC 電子書籍端末 電子辞書 ゲーム機 携帯ゲーム機 スマートグラス",
  pcAccessories:
    "ルーター プリンター 無線マウス キーボード 外付けSSD モニター ウェブカメラ スマートタグ",
  av: "カメラ 防犯カメラ ドローン イヤホン スピーカー ヘッドホン TV プロジェクター ホームシアター",
  majorAppliances:
    "冷蔵庫 エアコン 冷凍庫 除湿機 ワインセラー 洗濯機 食洗機 乾燥機",
  homeAppliances:
    "掃除機 扇風機 空気清浄機 加湿器 ドライヤー 電気ケトル 電子レンジ 炊飯器 トースター 電気毛布 ミキサー 電動歯ブラシ コーヒーメーカー 浄水器 卓上ライト",
  fashion:
    "アウター トップス ボトムス ジャケット コート スポーツウェア レインウェア ダウンベスト ニット帽 マフラー 手袋 リュック 財布 トートバッグ",
  shoes: "靴 革靴 サンダル ブーツ",
  cleaning: "食器用洗剤 洗濯洗剤 柔軟剤 消臭剤 漂白剤 固形洗剤",
  personalCare:
    "シャンプー 石けん 歯磨き粉 ハンドソープ 入浴剤 コスメ 日焼け止め 化粧水 香水 整髪料 クリーム リップバーム",
  auto: "コンパクトカー SUV セダン ミニバン ワゴン クーペ 軽自動車 スーパーカー スポーツカー 電気自動車",
  fleet: "小型トラック 配送バン",
  cycling: "電動バイク 電動自転車",
  metals: "鋼材 合金 銅",
  electronicMaterials: "電子部品 シリコン リチウム",
  chemicals: "化学原料 樹脂 活性炭 天然ゴム 植物油",
  textiles: "繊維 原皮 パルプ",
  glass: "ガラス",
  electronicParts:
    "回路基板 半導体 液晶パネル 電源ユニット カメラモジュール 無線モジュール 音響ユニット 記憶装置 演算基板 センサー LED素子 電池",
  machineParts: "モーター 圧縮機 熱交換器 ポンプ ヒーター フィルター 断熱材",
  apparelSupplies: "織物 防水生地 中綿 ニット生地 ファスナー ゴム底 革部材",
  chemicalSupplies: "界面活性剤 香料 保湿剤",
  packaging: "包装容器 紙箱",
  autoSupplies: "タイヤ 変速機 車体パネル 制動装置",
} as const;

export type SpecializedRole = Extract<Role, 0 | 1 | 2 | 3 | 5 | 6>;
export function specializes(role: Role): role is SpecializedRole {
  return role !== 4; // Recruiting has no product-specific specialization.
}
export const productCategory = (item: Pick<Item, "name" | "category">) =>
  item.category ?? item.name;

function indexGroups(groups: Record<string, string>) {
  const byName = new Map<string, string>();
  for (const [family, names] of Object.entries(groups))
    for (const name of names.split(" ")) {
      if (byName.has(name)) throw Error("習熟度カテゴリ重複: " + name);
      byName.set(name, family);
    }
  return byName;
}
const technology = indexGroups(technicalFamilies);
const commerce = indexGroups(commercialFamilies);
export function categorizedProduct(name: string) {
  return technology.has(name) && commerce.has(name);
}

type Link = readonly [string, string, number];
const technicalLinks: readonly Link[] = [
  ["mobile", "computer", 50],
  ["mobile", "wearable", 60],
  ["mobile", "gaming", 50],
  ["mobile", "camera", 25],
  ["mobile", "network", 30],
  ["mobile", "audio", 25],
  ["mobile", "peripherals", 20],
  ["mobile", "display", 15],
  ["computer", "peripherals", 65],
  ["computer", "gaming", 70],
  ["computer", "display", 30],
  ["computer", "network", 35],
  ["camera", "drone", 45],
  ["camera", "wearable", 25],
  ["audio", "display", 45],
  ["gaming", "display", 30],
  ["cooling", "washing", 30],
  ["cooling", "air", 40],
  ["cooling", "mechanical", 35],
  ["washing", "air", 40],
  ["washing", "smallMotor", 35],
  ["air", "smallMotor", 45],
  ["heating", "smallMotor", 35],
  ["air", "water", 30],
  ["clothing", "knit", 50],
  ["clothing", "bags", 30],
  ["bags", "footwear", 35],
  ["clothing", "footwear", 15],
  ["detergent", "toiletry", 55],
  ["toiletry", "cosmetics", 40],
  ["detergent", "cosmetics", 20],
  ["cars", "performanceCars", 75],
  ["cars", "ev", 60],
  ["cars", "commercialVehicles", 60],
  ["cars", "twoWheel", 20],
  ["ev", "performanceCars", 50],
  ["ev", "commercialVehicles", 45],
  ["ev", "twoWheel", 35],
  ["performanceCars", "commercialVehicles", 40],
  ["rawElectronics", "electronics", 30],
  ["electronics", "mobile", 30],
  ["electronics", "computer", 35],
  ["electronics", "display", 45],
  ["electronics", "network", 35],
  ["electronics", "camera", 40],
  ["electronics", "wearable", 40],
  ["battery", "ev", 25],
  ["battery", "twoWheel", 25],
  ["battery", "rawElectronics", 25],
  ["mechanical", "autoParts", 30],
  ["autoParts", "cars", 35],
  ["autoParts", "commercialVehicles", 35],
  ["autoParts", "performanceCars", 35],
  ["textileParts", "clothing", 40],
  ["textileParts", "knit", 45],
  ["fashionParts", "footwear", 45],
  ["fashionParts", "bags", 35],
  ["chemicalParts", "detergent", 40],
  ["chemicalParts", "toiletry", 40],
  ["chemicalParts", "cosmetics", 40],
  ["rawMetal", "autoParts", 20],
  ["rawTextile", "textileParts", 30],
  ["rawChem", "chemicalParts", 35],
  ["filtration", "air", 25],
  ["filtration", "water", 35],
];
const commercialLinks: readonly Link[] = [
  ["digital", "pcAccessories", 75],
  ["digital", "av", 60],
  ["pcAccessories", "av", 60],
  ["av", "majorAppliances", 55],
  ["av", "homeAppliances", 55],
  ["majorAppliances", "homeAppliances", 75],
  ["digital", "majorAppliances", 40],
  ["digital", "homeAppliances", 35],
  ["fashion", "shoes", 75],
  ["cleaning", "personalCare", 70],
  ["auto", "fleet", 55],
  ["auto", "cycling", 30],
  ["fleet", "cycling", 20],
  ["metals", "autoSupplies", 45],
  ["metals", "machineParts", 40],
  ["electronicMaterials", "electronicParts", 65],
  ["electronicParts", "machineParts", 30],
  ["electronicParts", "digital", 35],
  ["electronicParts", "pcAccessories", 35],
  ["electronicParts", "av", 35],
  ["machineParts", "majorAppliances", 40],
  ["machineParts", "homeAppliances", 40],
  ["machineParts", "autoSupplies", 45],
  ["textiles", "apparelSupplies", 65],
  ["apparelSupplies", "fashion", 45],
  ["apparelSupplies", "shoes", 45],
  ["chemicals", "chemicalSupplies", 65],
  ["chemicalSupplies", "cleaning", 45],
  ["chemicalSupplies", "personalCare", 45],
  ["packaging", "chemicalSupplies", 30],
  ["packaging", "cleaning", 25],
  ["packaging", "personalCare", 25],
  ["autoSupplies", "auto", 55],
  ["autoSupplies", "fleet", 55],
];
function linkIndex(links: readonly Link[]) {
  const map = new Map<string, number>();
  for (const [a, b, value] of links) {
    map.set(a + "|" + b, value);
    map.set(b + "|" + a, value);
  }
  return map;
}
const techEdges = linkIndex(technicalLinks);
const commerceEdges = linkIndex(commercialLinks);

/** 100 for the same category; fixed direct links only, never transitive. */
export function productAffinity(
  role: Role,
  source: string,
  target: string,
): number {
  if (!specializes(role) || !source || !target) return 0;
  if (source === target) return 100;
  const tech = role === 0 || role === 1;
  const groups = tech ? technology : commerce;
  const edges = tech ? techEdges : commerceEdges;
  const a = groups.get(source),
    b = groups.get(target);
  if (!a || !b) return 0;
  if (a === b) return tech ? 80 : 85;
  return edges.get(a + "|" + b) ?? 0;
}
