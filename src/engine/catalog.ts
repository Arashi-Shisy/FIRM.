import { personProductAbility, unitCategories } from "./workSpecialization";
import { ownerOf } from "./portfolio";
import { personNamePool } from "./personNaming";
import { extendIndustry } from "./industries";
import { prepareMarkets } from "./week";
import { founding } from "./news";
import {
  isStandardWorld,
  worldDefaults,
  expandCatalog,
  generateCompanies,
} from "./generation";
import { genderFor, initialize, leadership } from "./economy";
import type { Item, Game, Unit } from "./types";
export const roles = ["開発", "生産", "営業", "小売", "採用", "広報", "調達"];
export const roleOrder = [0, 1, 6, 2, 3, 4, 5] as const;
// Preserve the six existing rolls and the world generation stream.
export function newSkills(rng: { seed: number }) {
  const extra = {
    seed: Math.imul(rng.seed ^ (rng.seed >>> 16), 0x45d9f3b) >>> 0,
  };
  return roles.map((_, id) => 30 + random(id === 6 ? extra : rng, 70));
}
export const groups = {
  情報機器: "スマートフォン ノートPC デスクトップPC",
  家電: "冷蔵庫 洗濯機 TV 掃除機 ホームシアター",
  アパレル: "アウター トップス ボトムス 靴",
  化学: "食器用洗剤 洗濯洗剤 コスメ",
  自動車: "コンパクトカー SUV セダン スーパーカー",
};
export const field = (p: Item) =>
  p.group ??
  (p.mat
    ? p.component
      ? "部品"
      : "素材"
    : (Object.entries(groups).find(([, names]) =>
        names.split(" ").includes(p.category ?? p.name),
      )?.[0] ?? "製造"));
export const mats = ["電子部品", "鋼材", "繊維", "化学原料", "合金"];
// IDs 0–22 are referenced by original save files.
export const motorId = 23;
export const theaterId = 24;
export const theater = (): Item => ({
  name: "ホームシアター",
  price: 45,
  q: 60,
});
export const motor = (): Item => ({
  name: "モーター",
  price: 11,
  mat: true,
  q: 60,
  component: true,
});
const recipes: Record<string, Record<string, number>> = {
  スマートフォン: { 電子部品: 1, 合金: 1 },
  ノートPC: { 電子部品: 2, 合金: 1 },
  デスクトップPC: { 電子部品: 3, 鋼材: 1 },
  冷蔵庫: { 鋼材: 1, モーター: 1 },
  洗濯機: { モーター: 1, 化学原料: 1 },
  TV: { 電子部品: 2, 化学原料: 1 },
  掃除機: { モーター: 1, 化学原料: 1 },
  アウター: { 繊維: 2, 化学原料: 1 },
  トップス: { 繊維: 1 },
  ボトムス: { 繊維: 2 },
  靴: { 繊維: 1, 化学原料: 1 },
  食器用洗剤: { 化学原料: 1 },
  洗濯洗剤: { 化学原料: 2 },
  コスメ: { 化学原料: 2, 繊維: 1 },
  ホームシアター: { TV: 1, 電子部品: 2 },
  モーター: { 電子部品: 1, 鋼材: 1 },
  コンパクトカー: { モーター: 1, 鋼材: 4, 電子部品: 2, 合金: 1 },
  SUV: { モーター: 1, 鋼材: 5, 電子部品: 2, 合金: 2 },
  セダン: { モーター: 1, 鋼材: 4, 電子部品: 3, 合金: 2 },
  スーパーカー: { モーター: 1, 鋼材: 2, 電子部品: 4, 合金: 4 },
};
export function materials(p: Item) {
  if (p.inputs) return p.inputs;
  if (p.mat && !p.component) return [];
  return Object.entries(recipes[p.category ?? p.name]).map(([name, count]) => ({
    name,
    count,
    id: name === "モーター" ? motorId : name === "TV" ? 10 : mats.indexOf(name),
  }));
}
export function inputIds(g: Game, id: number) {
  const input = g.items[id];
  const ids = [id];
  if (!input.mat)
    for (let i = 0; i < g.items.length; i++)
      if (g.items[i].category === input.name) ids.push(i);
  return ids;
}
export function inputQty(g: Game, id: number) {
  return inputIds(g, id).reduce((sum, i) => sum + (g.items[i].qty ?? 0), 0);
}
export function capacity(g: Game, p: Item) {
  return Math.min(
    ...materials(p).map(({ id, count }) => Math.floor(inputQty(g, id) / count)),
  );
}

export function world(
  name = "",
  seed = crypto.getRandomValues(new Uint32Array(1))[0],
  id: string = crypto.randomUUID(),
  options: Partial<typeof worldDefaults> = {},
  progress?: (week: number) => void,
): Game {
  return startWorld(seedWorld(name, seed, id, options), progress);
}

export function startWorld(g: Game, progress?: (week: number) => void) {
  if (isStandardWorld(g.worldSize, g.items.length)) {
    prepareMarkets(g, progress);
    g.playerFoundedWeek = g.week;
  }
  return founding(g);
}

export function seedWorld(
  name: string,
  seed: number,
  id: string,
  options: Partial<typeof worldDefaults> = {},
) {
  const rng = { seed };
  const rand = (max: number) => random(rng, max);
  const {items,settings,expanded}=seedCatalog(rng,options);
  const names = personNamePool();
  const people = Array.from({ length: 48 }, (_, i) => ({
    gender: genderFor(i),
    nameVersion: 2 as const,
    name: names(rng.seed, i, genderFor(i)),
    skills: newSkills(rng),
    salary: 3 + rand(4),
  }));
  return initialize({
    id,
    name,
    week: 1,
    cash: 1000,
    debt: 0,
    brand: 0,
    stock: 100,
    people,
    items,
    units: [],
    history: [],
    companies: generateCompanies(items, rng, settings.companies, name),
    seed: rng.seed,
    ...(expanded ? { worldSize: settings.companies, industrial: true } : {}),
  });
}

export function seedCatalog(rng:{seed:number},options:Partial<typeof worldDefaults>){
  const items: Item[] = mats.map((name, i) => ({
    name,
    price: 4 + i,
    mat: true,
    q: 60,
  }));
  Object.values(groups).forEach((list, i) =>
    list
      .split(" ")
      .filter((name) => name !== "ホームシアター")
      .forEach((name, j) =>
        items.push({
          name,
          price: (i === 4 ? 70 : 18) + j * 3 + i,
          q: 60,
        }),
      ),
  );
  items.push(motor(), theater());
  const settings = { ...worldDefaults, ...options };
  const categories =
    options.categories ??
    (settings.companies < 500 ? 50 : worldDefaults.categories);
  if (
    categories > 50 &&
    (settings.companies < 300 ||
      categories > 100 ||
      !Number.isInteger(categories))
  )
    throw Error("拡張カテゴリは300社以上、最大100カテゴリです");
  const expanded = settings.companies >= 300 && categories >= 50;
  expandCatalog(items, rng, Math.min(categories, 50));
  if (expanded) extendIndustry(items, rng, categories + 50);
  return {items,settings,expanded};
}
export function skill(
  g: Game,
  u: Unit,
  item?: number | readonly number[] | Item,
) {
  if (!u.ids.length) return 0;
  const categories = unitCategories(g, u, item);
  const score = u.ids.reduce((sum, id) => {
    const p = g.economy.profiles[id];
    const bonus = p.experience
      ? (p.diligence + p.motivation + p.sense + p.knowledge - 240) / 1500 +
        (p.preference === u.role ? 0.05 : 0)
      : 0;
    return sum + personProductAbility(g, id, u.role, categories) * (1 + bonus);
  }, 0);
  return Math.round(
    (score * leadership(g, ownerOf(u))) / Math.sqrt(u.ids.length),
  );
}

export function random(state: { seed: number }, max: number) {
  state.seed = (Math.imul(state.seed, 1664525) + 1013904223) >>> 0;
  return Math.floor((state.seed / 4294967296) * max);
}
