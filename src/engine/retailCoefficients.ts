import { allocateCompleteIntervals } from "./retailIntervals";
import { yenScaleProfile } from "./yenScaleProfile";
import { equipmentTicksPerPoint } from "./equipmentUsage";
import type { Item } from "./types";
type RetailItem=Pick<Item,"name"|"category"|"yenMassProfile">;

/**
 * Independent retail productivity assumptions, not production coefficients.
 * One selling point represents the work to sell one typical phone. Low-touch
 * packaged goods cost less time; demonstrations, paperwork and vehicles more.
 * Used by staffed shop plans and actual listings.
 */
export const retailCoefficients: Readonly<Record<string, number>> =
  Object.freeze({
    // Information equipment
    デスクトップPC: 0.75,
    プロジェクター: 0.75,
    ドローン: 0.75,
    スマートフォン: 1,
    ノートPC: 1,
    タブレット: 1,
    カメラ: 1,
    モニター: 1.5,
    ゲーム機: 1.5,
    携帯ゲーム機: 1.5,
    スマートグラス: 1,
    スマートウォッチ: 1.5,
    ルーター: 1.5,
    プリンター: 1.5,
    電子書籍端末: 1.5,
    防犯カメラ: 1,
    電子辞書: 1.5,
    外付けSSD: 2,
    スピーカー: 2,
    ウェブカメラ: 2,
    無線マウス: 3,
    キーボード: 3,
    ヘッドホン: 2,
    イヤホン: 3,
    スマートタグ: 3,
    // Appliances: installation and explanation vs grab-and-go.
    冷蔵庫: 0.5,
    冷凍庫: 0.5,
    ワインセラー: 0.5,
    洗濯機: 0.5,
    エアコン: 0.5,
    食洗機: 0.5,
    乾燥機: 0.5,
    ホームシアター: 0.75,
    TV: 1,
    掃除機: 1.5,
    電子レンジ: 1.5,
    除湿機: 1.5,
    空気清浄機: 1.5,
    炊飯器: 1.5,
    浄水器: 1.5,
    加湿器: 2,
    コーヒーメーカー: 2,
    電気毛布: 2,
    扇風機: 2,
    ミキサー: 2,
    トースター: 2,
    ドライヤー: 3,
    電気ケトル: 3,
    卓上ライト: 3,
    電動歯ブラシ: 3,
    // Apparel: fitting time vs simple accessories.
    アウター: 2,
    コート: 2,
    革靴: 1.5,
    ブーツ: 1.5,
    ジャケット: 2,
    ダウンベスト: 3,
    レインウェア: 3,
    靴: 2,
    リュック: 3,
    財布: 3,
    ボトムス: 2,
    スポーツウェア: 3,
    サンダル: 3,
    トップス: 3,
    ニット帽: 4,
    マフラー: 4,
    手袋: 4,
    トートバッグ: 4,
    // Consumer chemicals: specialist counters vs packaged essentials.
    香水: 2,
    日焼け止め: 4,
    クリーム: 4,
    コスメ: 4,
    シャンプー: 6,
    化粧水: 4,
    整髪料: 4,
    リップバーム: 6,
    柔軟剤: 6,
    歯磨き粉: 6,
    ハンドソープ: 6,
    消臭剤: 6,
    食器用洗剤: 6,
    洗濯洗剤: 6,
    石けん: 6,
    入浴剤: 6,
    漂白剤: 6,
    固形洗剤: 6,
    // Vehicles: demonstrations, negotiation, formalities.
    SUV: 0.5,
    セダン: 0.5,
    ミニバン: 0.5,
    ワゴン: 0.5,
    電気自動車: 0.5,
    小型トラック: 0.5,
    配送バン: 0.5,
    スーパーカー: 0.25,
    スポーツカー: 0.25,
    コンパクトカー: 0.5,
    クーペ: 0.5,
    軽自動車: 0.5,
    電動バイク: 0.75,
    電動自転車: 1,
  });

export function retailCoefficient(item: RetailItem) {
  if(item.yenMassProfile==="mass-v1")return yenScaleProfile(item).retail??1;
  const key = item.category ?? item.name;
  return Object.hasOwn(retailCoefficients, key) ? retailCoefficients[key] : 1;
}

// All supported coefficients divide 24 ticks exactly.
export const retailTicksPerPoint = 24;
export function retailTickScale(item: RetailItem) {
  return item.yenMassProfile==="mass-v1"?equipmentTicksPerPoint:retailTicksPerPoint;
}
export function retailUnitTicks(item: RetailItem, scale=retailTickScale(item)) {
  return scale / retailCoefficient(item);
}
export function retailPointsForUnits(item: RetailItem, quantity: number) {
  return (quantity * retailUnitTicks(item))/retailTickScale(item);
}
export function retailCapacity(
  points: number,
  item: RetailItem,
) {
  if (!Number.isFinite(points)) return 0;
  return Math.max(
    0,
    Math.floor(
      (Math.max(0, points) * retailTickScale(item)) / retailUnitTicks(item),
    ),
  );
}

export interface RetailLine {
  /** Unique inventory/selection identifier. Duplicate identifiers never get extra capacity. */
  key: string;
  item: RetailItem;
  /** True stock or forecast need; omitted for an unconstrained planning estimate. */
  available?: number;
}

/** Allocate a shared store point budget by least allocated work, not by equal
 * physical units. Integer ticks prevent overspending fractional points. The
 * input must already contain disjoint stock selections; category + individual
 * SKU must not both represent the same stock. Allocation is read-only.
 */
export function allocateRetail(points: number, lines: readonly RetailLine[]) {
  const unique = new Map<string, RetailLine>();
  for (const line of lines)
    if (!unique.has(line.key)) unique.set(line.key, line);
  const mass=[...unique.values()].some(line=>line.item.yenMassProfile==="mass-v1");
  if(mass&&[...unique.values()].some(line=>line.item.yenMassProfile!=="mass-v1"))
    throw Error("円量産店舗への旧品目混入を拒否");
  const scale=mass?equipmentTicksPerPoint:retailTicksPerPoint;
  const entries = [...unique.values()].map((line) => ({
    key: line.key,
    category: line.item.category ?? line.item.name,
    cost: retailUnitTicks(line.item,scale),
    limit:
      line.available == null
        ? Infinity
        : Number.isFinite(line.available)
          ? Math.max(0, Math.floor(line.available))
          : 0,
    count: 0,
    used: 0,
  }));
  let left = Number.isFinite(points)
    ? Math.max(0, Math.floor(points * scale))
    : 0;
  if (!Number.isSafeInteger(left))
    throw Error("小売配分の能力が安全整数を超えています");
  const categoryWork = new Map<string, number>();
  if(mass){
    const costs=new Map<string,number>();
    for(const row of entries){
      if(!Number.isSafeInteger(row.cost)||row.cost<=0||
        (costs.has(row.category)&&costs.get(row.category)!==row.cost))
        throw Error("円量産店舗の稼働目盛が不正です");
      costs.set(row.category,row.cost);
    }
    // The single line case needs no per-unit loop, even for millions of goods.
    if(entries.length===1){
      const row=entries[0];row.count=Math.min(row.limit,Math.floor(left/row.cost));
      row.used=row.count*row.cost;left-=row.used;
    }else if(entries.length){
      // Exact common multiple of per-item costs; all costs use the same
      // physical denominator. The old scheduling interval remains 96.
      const gcd=(a:number,b:number):number=>b?gcd(b,a%b):a;
      const interval=[...costs.values()].reduce((a,b)=>a/gcd(a,b)*b,1);
      if(!Number.isSafeInteger(interval))throw Error("円量産店舗の配分間隔が不正です");
      if(left>=interval*Math.max(8,entries.length))
        left=allocateCompleteIntervals(entries,left,categoryWork,interval);
    }
  } else if (left >= 96 * Math.max(8, entries.length))
    left = allocateCompleteIntervals(entries, left, categoryWork);
  while (left > 0) {
    let winner: (typeof entries)[number] | undefined;
    for (const row of entries) {
      if (row.count >= row.limit || row.cost > left) continue;
      // More SKU rows in the same category must not give that category a
      // larger share of shared store work.
      const used = categoryWork.get(row.category) ?? 0;
      const leading = winner ? (categoryWork.get(winner.category) ?? 0) : 0;
      if (
        !winner ||
        used < leading ||
        (used === leading &&
          row.category === winner.category &&
          row.used < winner.used)
      )
        winner = row;
    }
    if (!winner) break;
    winner.count++;
    winner.used += winner.cost;
    categoryWork.set(
      winner.category,
      (categoryWork.get(winner.category) ?? 0) + winner.cost,
    );
    left -= winner.cost;
  }
  return {
    units: new Map(entries.map((row) => [row.key, row.count])),
    usedPoints:
      entries.reduce((n, row) => n + row.used, 0) / scale,
    unusedPoints: left / scale,
  };
}
