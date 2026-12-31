import { potentialDemand } from "./consumerDemand";
import { allocateIndustries } from "./industries";
import type { Game, Item } from "./types";
import { groups, materials, random, field } from "./catalog";
import { nameNpcCompanies } from "./naming";

export const worldDefaults = { companies: 500, categories: 100 };
export const isStandardWorld = (companies: number | undefined, items: number) =>
  companies === worldDefaults.companies &&
  items === worldDefaults.categories + 50;

// Installed capacity is estimated once. Only staffed lines can produce stock.
export function openingOutput(items: Item[], makers: number[]) {
  return items.map((p, id) => {
    if (p.mat || !makers[id]) return 0;
    const coverage = makers[id] === 1 ? 0.65 : makers[id] === 2 ? 0.86 : 0.98;
    return (
      potentialDemand(worldDefaults.companies, true, p.price, id) * coverage
    );
  });
}

const families = [
  [
    "情報機器",
    "スマートフォン",
    "タブレット スマートウォッチ カメラ ルーター イヤホン スピーカー",
  ],
  ["情報機器", "ノートPC", "プリンター モニター ゲーム機 プロジェクター"],
  ["家電", "冷蔵庫", "エアコン 食洗機 乾燥機 冷凍庫"],
  ["家電", "掃除機", "扇風機 空気清浄機 ドライヤー ミキサー"],
  ["アパレル", "アウター", "ジャケット コート スポーツウェア リュック"],
  ["化学", "洗濯洗剤", "シャンプー 柔軟剤 石けん 歯磨き粉 日焼け止め"],
  ["自動車", "セダン", "ミニバン ワゴン クーペ 軽自動車"],
];
export function expandCatalog(
  items: Item[],
  rng: { seed: number },
  count: number,
) {
  const extra = families.flatMap(([group, base, names]) =>
    names.split(" ").map((name) => ({ name, group, base })),
  );
  if (count < 19 || count > 19 + extra.length)
    throw Error("カテゴリ数は19〜50で指定してください");
  for (const { group, base, name } of extra.slice(0, count - 19)) {
    const model = items.find((p) => p.name === base)!;
    const inputs = materials(model).map((m) => ({ ...m }));
    const part = inputs[random(rng, inputs.length)];
    part.count += random(rng, 2);
    items.push({
      name,
      group,
      inputs,
      price: model.price + random(rng, 8) + part.count,
      q: 55 + random(rng, 11),
    });
  }
}
export function generateCompanies(
  items: Item[],
  rng: { seed: number },
  count: number,
  name: string,
): Game["companies"] {
  if (!Number.isInteger(count) || count < 6 || count > 500)
    throw Error("企業数は6〜500で指定してください");
  const regions =
    "北辰 東都 三和 青葉 京浜 旭 大和 中央 新星 光洋 瑞穂 千代田 白峰 日新 南海 東栄 高原 若葉 鳳凰 春日 共和 天道 新都 桜井 藤原".split(
      " ",
    );
  const suffix =
    "物産 産業 商事 製作所 通商 工業 技研 企画 物流 商会 開発 貿易 製造 交易 企工 事業 興業 実業 産商 物産開発 総業".split(
      " ",
    );
  const start = random(rng, regions.length * suffix.length);
  const nameSalt = rng.seed; // Read only: keep the existing RNG draws unchanged.
  const firms = Array.from({ length: count }, (_, i) => {
    const code = (start + i * 31) % (regions.length * suffix.length);
    const label =
      regions[code % regions.length] +
      suffix[Math.floor(code / regions.length)];
    return {
      name: label === name ? label + "本社" : label,
      rate: 95 + random(rng, 11),
      makes: [] as number[],
      buys: [] as number[],
      plants: 1 + Math.floor((15 * random(rng, 100) ** 2) / 10000),
    };
  });
  if (items.length >= 100) {
    allocateIndustries(items, firms, rng);
    nameNpcCompanies(firms, items, name, nameSalt, field);
    return firms;
  }
  // Keep related product lines together without assigning permanent industries.
  const products = Object.entries(groups).flatMap(([group, names]) =>
    items.flatMap((p, i) =>
      p.group === group || names.split(" ").includes(p.name) ? [i] : [],
    ),
  );
  const raw = items.flatMap((p, i) => (p.mat ? [i] : []));
  const assign = (list: number[], n: number, offset: number) => {
    for (let k = 0; k < n; k++) {
      const company = firms[(offset + k + Math.floor(k / list.length)) % count];
      const item = list[k % list.length];
      if (!company.makes.includes(item)) company.makes.push(item);
    }
  };
  const offset = random(rng, count);
  for (let i = 0; i < products.length; i++) {
    const start = Math.floor((i * count) / products.length);
    const end = Math.max(
      start + 3,
      Math.floor(((i + 1) * count) / products.length),
    );
    for (let j = start; j < end; j++)
      firms[(offset + j) % count].makes.push(products[i]);
  }
  assign(
    raw,
    Math.max(Math.ceil(count * 0.24), raw.length * 3),
    random(rng, count),
  );
  for (const [id, p] of items.entries()) {
    const producers = firms.filter((c) => c.makes.includes(id));
    while (producers.length < 3) {
      const c = firms.find((f) => !f.makes.includes(id))!;
      c.makes.push(id);
      producers.push(c);
    }
    const required = firms.filter((c) =>
      c.makes.some((x) => materials(items[x]).some((m) => m.id === id)),
    );
    for (const buyer of required) buyer.buys.push(id);
    const start = random(rng, count);
    for (let j = 0; j < count && required.length < 3; j++) {
      const c = firms[(start + j) % count];
      if (!c.buys.includes(id) && !c.makes.includes(id)) {
        c.buys.push(id);
        required.push(c);
      }
    }
    if (p.mat) for (const c of producers) c.plants = Math.max(c.plants, 5);
  }
  firms[0].plants = 16;
  const startup = firms.find(
    (f, i) => i > 0 && f.makes.every((id) => !items[id].mat),
  );
  if (startup) startup.plants = 1;
  nameNpcCompanies(firms, items, name, nameSalt, field);
  return firms;
}
