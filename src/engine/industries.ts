import { isStandardWorld } from "./generation";
import { potentialDemand } from "./consumerDemand";
import { field, materials, random } from "./catalog";
import type { Game, Item } from "./types";

// Each row lists an output followed by its inputs. Components may consume earlier components.
const parts = [
  "回路基板 銅 樹脂",
  "半導体 シリコン 化学原料",
  "液晶パネル ガラス 半導体",
  "電池 リチウム 銅",
  "電源ユニット 回路基板 銅",
  "カメラモジュール ガラス 半導体",
  "無線モジュール 回路基板 半導体",
  "音響ユニット 銅 樹脂",
  "記憶装置 半導体 回路基板",
  "演算基板 半導体 回路基板",
  "センサー シリコン 銅",
  "LED素子 シリコン 化学原料",
  "圧縮機 モーター 合金",
  "熱交換器 銅 合金",
  "フィルター 繊維 活性炭",
  "ポンプ モーター 樹脂",
  "ヒーター 合金 ガラス",
  "断熱材 樹脂 繊維",
  "織物 繊維",
  "防水生地 織物 樹脂",
  "ファスナー 合金",
  "ゴム底 天然ゴム",
  "革部材 原皮 化学原料",
  "中綿 繊維",
  "ニット生地 繊維",
  "界面活性剤 植物油 化学原料",
  "香料 植物油",
  "保湿剤 植物油 化学原料",
  "包装容器 樹脂",
  "紙箱 パルプ",
  "タイヤ 天然ゴム 鋼材",
  "変速機 合金 鋼材",
  "車体パネル 鋼材",
  "制動装置 合金 天然ゴム",
];
const more = [
  [
    "情報機器",
    "電子書籍端末 液晶パネル 電池",
    "外付けSSD 記憶装置 樹脂",
    "ウェブカメラ カメラモジュール 回路基板",
    "無線マウス 無線モジュール 樹脂",
    "キーボード 回路基板 樹脂",
    "携帯ゲーム機 演算基板 液晶パネル",
    "スマートグラス 液晶パネル センサー",
    "防犯カメラ カメラモジュール 無線モジュール",
    "電子辞書 記憶装置 液晶パネル",
    "スマートタグ 無線モジュール 電池",
    "ドローン モーター カメラモジュール",
    "ヘッドホン 音響ユニット 無線モジュール",
  ],
  [
    "家電",
    "電気ケトル ヒーター 樹脂",
    "電子レンジ 電源ユニット 鋼材",
    "炊飯器 ヒーター センサー",
    "トースター ヒーター 鋼材",
    "加湿器 センサー ポンプ",
    "除湿機 圧縮機 熱交換器",
    "浄水器 フィルター 樹脂",
    "電気毛布 ヒーター 織物",
    "卓上ライト LED素子 電源ユニット",
    "電動歯ブラシ モーター 電池",
    "コーヒーメーカー ポンプ ヒーター",
    "ワインセラー 圧縮機 断熱材",
  ],
  [
    "アパレル",
    "レインウェア 防水生地 ファスナー",
    "ダウンベスト 中綿 織物",
    "革靴 革部材 ゴム底",
    "サンダル ゴム底 樹脂",
    "ニット帽 ニット生地",
    "マフラー 織物",
    "手袋 ニット生地",
    "財布 革部材 ファスナー",
    "トートバッグ 織物",
    "ブーツ 防水生地 ゴム底",
  ],
  [
    "化学",
    "ハンドソープ 界面活性剤 包装容器",
    "入浴剤 香料 紙箱",
    "化粧水 保湿剤 包装容器",
    "香水 香料 ガラス",
    "整髪料 植物油 包装容器",
    "クリーム 保湿剤 香料",
    "消臭剤 活性炭 包装容器",
    "漂白剤 化学原料 包装容器",
    "固形洗剤 界面活性剤 紙箱",
    "リップバーム 植物油 香料",
  ],
  [
    "自動車",
    "電気自動車 車体パネル 電池 モーター タイヤ",
    "小型トラック 変速機 車体パネル タイヤ",
    "電動バイク 電池 モーター 制動装置",
    "スポーツカー 変速機 制動装置 車体パネル",
    "配送バン タイヤ 車体パネル 変速機",
    "電動自転車 電池 モーター タイヤ",
  ],
];
const upgrades = [
  "液晶パネル 電池",
  "センサー 電池",
  "カメラモジュール 記憶装置",
  "無線モジュール 回路基板",
  "音響ユニット 電池",
  "音響ユニット 樹脂",
  "回路基板 紙箱",
  "液晶パネル 電源ユニット",
  "演算基板 記憶装置",
  "LED素子 ガラス",
  "圧縮機 熱交換器",
  "ポンプ 鋼材",
  "ヒーター モーター",
  "断熱材 圧縮機",
  "モーター 樹脂",
  "フィルター モーター",
  "ヒーター モーター",
  "モーター ガラス",
  "織物 ファスナー",
  "中綿 織物",
  "ニット生地 ゴム底",
  "防水生地 革部材",
  "界面活性剤 香料",
  "香料 包装容器",
  "界面活性剤 紙箱",
  "化学原料 包装容器",
  "保湿剤 包装容器",
  "タイヤ 変速機 車体パネル",
  "車体パネル 制動装置",
  "変速機 タイヤ",
  "車体パネル タイヤ",
];
export function extendIndustry(
  items: Item[],
  rng: { seed: number },
  count: number,
) {
  for (const name of "銅 樹脂 シリコン ガラス リチウム 活性炭 天然ゴム 原皮 植物油 パルプ".split(
    " ",
  ))
    items.push({ name, price: 4 + random(rng, 3), q: 60, mat: true });
  function recipe(names: string[], markup: number) {
    const inputs = names.map((name) => ({
      name,
      id: items.findIndex((x) => x.name === name),
      count: 1,
    }));
    const cost = inputs.reduce((v, m) => v + items[m.id].price, 0);
    return { inputs, price: Math.round(cost * 1.15) + markup + random(rng, 3) };
  }
  for (const row of parts) {
    const [name, ...names] = row.split(" ");
    items.push({
      name,
      mat: true,
      component: true,
      q: 60,
      ...recipe(names, 4),
    });
  }
  upgrades.forEach((row, i) =>
    Object.assign(items[25 + i], recipe(row.split(" "), i >= 27 ? 32 : 10)),
  );
  for (const [group, ...rows] of more)
    for (const row of rows) {
      if (items.length === count) return;
      const [name, ...names] = row.split(" ");
      items.push({
        name,
        group,
        q: 60,
        ...recipe(names, group === "自動車" ? 32 : 10),
      });
    }
}

// At opening, distribution is an assortment of related categories, not a
// randomly repeated wholesale SKU. These are starting portfolios, not restrictions
// on subsequent business decisions. The assignment also determines the required staffing and shop capacity.
function distribution(
  items: Item[],
  firms: Game["companies"],
  ids: number[],
  open: number[],
  preferences: number[],
) {
  const retailers = ids.slice(preferences.length);
  const wholesalers = ids.slice(0, preferences.length);
  const shops = items.map(() => 0);
  const wholesale = items.map(() => 0);
  const makers = items.map(() => 0);
  for (const c of firms) for (const id of c.makes ?? []) makers[id]++;
  // Existing mature categories deserve deeper distribution. Use the same
  // price tiers as consumer demand, without inventing future sales.
  const target = (id: number) =>
    Math.max(
      1,
      Math.round(
        (id < 25 ? 4 : 2) *
          (items[id].price < 25 ? 1.25 : items[id].price >= 60 ? 0.8 : 1),
      ),
    );
  const sector = (id: number) => {
    const group = field(items[id]);
    return group === "情報機器" || group === "家電" ? "電器" : group;
  };
  function assign(company: number, resale: boolean, preferred?: number) {
    const c = firms[company];
    const size = c.plants ?? 1;
    const assortment = resale
      ? size >= 6
        ? Math.min(40, 2 * size + 8)
        : size >= 2
          ? 3
          : 2
      : size >= 6
        ? 7
        : size >= 2
          ? 4
          : 3;
    c.channel = resale ? "卸売" : "小売";
    const counts = resale ? wholesale : shops;
    const eligible = resale
      ? open.filter((id) => shops[id] > 0 && makers[id] > 1)
      : open;
    for (let slot = 0; slot < assortment; slot++) {
      const anchor = c.buys![0];
      const remaining = eligible.filter((id) => !c.buys!.includes(id));
      // Specialists keep related goods; larger firms can diversify if the
      // related category pool is exhausted. Anchor selection is gap-driven.
      const related =
        anchor == null
          ? remaining
          : remaining.filter((id) => sector(id) === sector(anchor));
      const pool = related.length ? related : size >= 6 ? remaining : [];
      if (!pool.length) break;
      const score = (id: number) =>
        resale
          ? Math.min(shops[id], target(id)) / (1 + counts[id]) +
            (id === preferred ? 0.01 : 0)
          : target(id) / (1 + counts[id]) + (counts[id] ? 0 : 6);
      const item = pool.reduce((a, b) => (score(b) > score(a) ? b : a));
      c.buys!.push(item);
      counts[item]++;
    }
  }
  // Allocate consumer channels first; wholesalers need actual retailers and
  // multiple potential suppliers at opening. A sole producer can sell directly.
  // The existing shuffled company order provides variation between seeds.
  for (const id of retailers) assign(id, false);
  for (const [i, id] of wholesalers.entries()) assign(id, true, preferences[i]);
}

export function allocateIndustries(
  items: Item[],
  firms: Game["companies"],
  rng: { seed: number },
) {
  const count = firms.length;
  const finals = items.flatMap((x, i) => (x.mat ? [] : [i]));
  const supplies = items.flatMap((x, i) => (x.mat ? [i] : []));
  const pick = (ids: number[]) => ids[random(rng, ids.length)];
  // Keep inputs used by legacy chains and by other industries open. Entry barriers vary by category.
  const standard = isStandardWorld(count, items.length);
  const open = finals.filter(
    (i) => i < 25 || random(rng, 100) >= (standard ? 8 : 14),
  );
  const producers = items.map(() => 0);
  const targets = items.map(
    (p, id) =>
      potentialDemand(count, true, p.price, id) *
      (!standard || id < 25 ? 1 : 0.55 + random(rng, 71) / 100),
  );
  const weights = open.flatMap(
    (i) => Array(1 + random(rng, 4) ** 2).fill(i) as number[],
  );
  const makers = Math.floor(count * 0.46),
    suppliers = Math.floor(count * 0.34);
  const wholesale = Math.floor(count * 0.05);
  const channels = open.filter((i) => i !== 24);
  const goods = Array.from({ length: wholesale }, () => pick(channels));
  const load = items.map(() => 0);
  for (const [i, c] of firms.entries()) {
    c.plants =
      i < count * 0.02
        ? 12 + random(rng, 5)
        : i < count * 0.1
          ? 6 + random(rng, 5)
          : i < count * 0.4
            ? 2 + random(rng, 4)
            : 1;
    c.makes = [];
    c.buys = [];
  }
  // Mix sizes across the supply chain.
  const order = firms.map((_, i) => i);
  const leaders = Math.ceil(count * 0.02);
  // The largest groups span consumer electronics, household goods, clothing and vehicles.
  for (let i = 0; i < leaders; i++) {
    const j = Math.floor((i * 19) / leaders);
    [open[i], open[j]] = [open[j], open[i]];
  }
  for (let i = count - 1; i > leaders; i--) {
    const j = leaders + random(rng, i - leaders + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (let i = 0; i < makers; i++) {
    const c = firms[order[i]],
      id =
        open[i] ??
        (standard
          ? open.reduce((a, b) =>
              targets[a] / (1 + producers[a]) >= targets[b] / (1 + producers[b])
                ? a
                : b,
            )
          : pick(weights));
    c.makes!.push(id);
    if (c.plants! >= 6) {
      const related = open.filter(
        (k) => k !== id && field(items[k]) === field(items[id]),
      );
      for (let j = 0; j < (c.plants! >= 12 ? 5 : 1) && related.length; j++)
        c.makes!.push(related.splice(random(rng, related.length), 1)[0]);
    }
    for (const item of c.makes!) producers[item]++;
    for (const item of c.makes!)
      for (const part of materials(items[item])) {
        if (!standard) load[part.id] += part.count;
        if (!c.buys!.includes(part.id)) c.buys!.push(part.id);
      }
  }
  if (standard) {
    for (const id of open)
      for (const part of materials(items[id]))
        load[part.id] += targets[id] * part.count;
  }
  const propagate = (id: number, n: number) => {
    for (const part of materials(items[id])) {
      load[part.id] += part.count * n;
      propagate(part.id, part.count * n);
    }
  };
  for (const id of supplies)
    if (items[id].component) {
      // Reverse dependencies are also used to size the production lines at creation.
      if (!load[id]) load[id] = 1;
    }
  const direct = load.slice();
  for (const id of supplies) if (direct[id]) propagate(id, direct[id]);
  const allocated = items.map(() => 0);
  for (let j = 0; j < suppliers; j++) {
    const c = firms[order[makers + j]];
    const priority = (k: number) => (load[k] + 1) / (allocated[k] + 1);
    const id =
      supplies[j] ??
      supplies.reduce((a, b) => (priority(a) > priority(b) ? a : b));
    allocated[id]++;
    c.makes!.push(id);
    c.buys = materials(items[id]).map((m) => m.id);
  }
  distribution(items, firms, order.slice(makers + suppliers), open, goods);
}

export function distributionFormat(
  items: Item[],
  c: Game["companies"][number],
) {
  if (!c.channel) return "";
  const ids = (c.buys ?? []).filter((id) => items[id] && !items[id].mat);
  const fields = new Set(ids.map((id) => field(items[id])));
  if (c.channel === "卸売")
    return fields.size > 2 || ids.length >= 12 ? "総合商社" : "専門商社";
  if (
    ids.length >= 3 &&
    [...fields].every((k) => ["情報機器", "家電"].includes(k))
  )
    return "家電量販店";
  if (ids.length >= 2 && fields.size === 1 && fields.has("化学"))
    return "ドラッグストア";
  return fields.size > 1 ? "総合小売" : "専門店";
}
