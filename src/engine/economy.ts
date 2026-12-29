import {
  A,
  assets,
  closeBook,
  openBook,
  playerPost,
  post,
  settle,
  invest,
} from "./accounting";
import { indexFor } from "./indexes";
import { clearMarkets, type Market } from "./exchange";
import type { Game, Unit } from "./types";
import { random, roles } from "./catalog";
import { handles } from "./partners";
export interface Group {
  name: string;
  division: boolean;
  children: number[];
  manager: number | null;
}
export interface Economy {
  groups: Group[];
  profiles: ReturnType<typeof profile>[];
  firms: ReturnType<typeof firm>[];
  demand: number;
  wage: number;
  rate: number;
  markets: Market[];
  prices: number[];
  bank: number;
  listed?: number;
  proceeds: number;
  investors: { name: string; budget: number; shares: number }[];
  trades: {
    week: number;
    from: string;
    to: string;
    item: number;
    qty: number;
    amount?: number;
    credit?: boolean;
  }[];
}
export const banks = ["中央産業銀行", "東和信用銀行"];
export const clamp = (n: number, min = 0, max = 100) =>
  Math.max(min, Math.min(max, n));
export function calendar(w: number) {
  return (
    2026 +
    Math.floor((w - 1) / 52) +
    "年 Q" +
    (1 + Math.floor(((((w - 1) % 52) + 52) % 52) / 13))
  );
}
function profile(g: Game, employer: number | null) {
  const talent = () => 25 + random(g, 75);
  return {
    age: 20 + random(g, 40),
    management: talent(),
    aptitude: talent(),
    personality: ["指導型", "協調型", "独立型"][random(g, 3)],
    diligence: talent(),
    preference: random(g, 6),
    sense: talent(),
    growth: talent(),
    motivation: 75,
    loyalty: 55,
    satisfaction: 75,
    knowledge: talent(),
    rank: 1,
    experience: 0,
    employer,
    job: random(g, 6),
    career: [
      employer == null ? "求職中" : g.companies[employer].name + " 入社",
    ],
    revealed: [] as number[],
    former: false,
    retired: false,
    founder: "",
  };
}
export function genderFor(id: number): "female" | "male" {
  return (
    id < 48
      ? [0, 2, 4, 5].includes(Math.floor(id / 8))
      : [0, 3, 4, 7, 8, 13].includes(Math.floor(id / 13) % 14)
  )
    ? "female"
    : "male";
}
export function entrant(g: Game, employer: number | null) {
  const id = g.people.length;
  const name =
    [
      "三浦",
      "上田",
      "北村",
      "前田",
      "石井",
      "中野",
      "後藤",
      "井上",
      "野村",
      "柴田",
      "竹内",
      "橋本",
      "原田",
    ][id % 13] +
    " " +
    [
      "美月",
      "樹",
      "大輔",
      "明日香",
      "琴音",
      "隼人",
      "直樹",
      "遥",
      "真理",
      "翔",
      "悠",
      "光",
      "涼",
      "里奈",
    ][Math.floor(id / 13) % 14];
  g.people.push({
    gender: genderFor(id),
    name,
    skills: roles.map(() => 30 + random(g, 70)),
    salary: 3 + random(g, 4),
  });
  g.economy.profiles.push(profile(g, employer));
}
function firm(g: Game, i: number) {
  const plants = g.companies[i].plants ?? [8, 16, 1, 4, 10, 3][i] ?? 3;
  return {
    ceo: {
      age: 35 + random(g, 25),
      strategy: ["技術重視", "販路重視", "堅実経営"][random(g, 3)],
      name: g.companies[i].makes
        ? g.companies[i].name.slice(0, 2) +
          " " +
          ["直人", "瞳", "晶", "航", "薫", "亮"][random(g, 6)]
        : ["水野 結", "黒川 勉", "松田 玲", "高木 大", "石田 望", "藤原 陸"][i],
    },
    founded: 2026 - plants * 2,
    book: openBook(plants * 1960, plants * 500, 0, plants * 1040),
    assets: plants * 3000,
    debt: plants * 500,
    tech: 40 + random(g, 50),
    plants,
    price: 80 + random(g, 120),
    products:
      g.companies[i].makes ??
      g.items.flatMap((p, id) =>
        handles(g.companies[i].name, p, true) ? [id] : [],
      ),
    lastSales: g.items.map(() => 0),
    sold: g.items.map(() => 0),
    history: [] as {
      week: number;
      sales: number;
      profit: number;
      price: number;
    }[],
  };
}
export function initialize(base: Omit<Game, "economy">): Game {
  const g = base as Game;
  g.people.forEach((p, i) => (p.gender ??= genderFor(i)));
  const firms = g.companies.map((_, i) => firm(g, i));
  for (let i = firms.length - 1; i > 0; i--) {
    const j = random(g, i + 1);
    const ceo = firms[i].ceo;
    firms[i].ceo = firms[j].ceo;
    firms[j].ceo = ceo;
  }
  g.economy = {
    firms,
    groups: [],
    profiles: g.people.map((p) => {
      const info = profile(g, null);
      if (p.hired) info.career = ["自社入社"];
      return info;
    }),
    demand: 100,
    wage: 4,
    rate: 20,
    markets: [],
    prices: g.items.map(() => 100),
    bank: 0,
    proceeds: 0,
    investors: ["暁投資", "青空ファンド", "西都資産運用"].map((name) => ({
      name,
      budget: 3000 + random(g, 3000),
      shares: 0,
    })),
    trades: [],
  };
  firms.forEach((f, i) => {
    for (let j = 0; j < 2 + Math.ceil(f.plants * 0.65); j++) entrant(g, i);
  });
  for (let w = g.week - 13; w < g.week; w++) markets(g, w);
  return g;
}
export const staffCount = (g: Game, i: number) => indexFor(g).staff[i].count;
export function markets(g: Game, week: number) {
  const e = g.economy;
  const lookup = indexFor(g, week);
  e.demand = clamp(e.demand + random(g, 9) - 4, 75, 130);
  e.rate = clamp(e.rate + random(g, 3) - 1, 14, 30);
  const baseline = e.firms.map((f) => f.sold.slice());
  for (const f of e.firms) settle(f.book);
  clearMarkets(g, week);
  e.firms.forEach((f, i) => {
    const b = f.book;
    post(b, A.Wages, A.Cash, lookup.staff[i].payroll);
    post(b, A.Interest, A.Cash, Math.ceil((f.debt * e.rate) / 10000));
    post(b, A.Admin, A.Cash, f.plants);
    post(
      b,
      A.Research,
      A.Cash,
      f.plants * (f.ceo.strategy === "技術重視" ? 2 : 1),
    );
    post(b, A.Ads, A.Cash, f.ceo.strategy === "販路重視" ? f.plants : 0);
    if (!b.equipment.length && b.balance[A.Cash] >= 1040 * f.plants)
      invest(b, 1040 * f.plants);
    const { sales, net: profit } = closeBook(b, week, true);
    f.assets = assets(b.balance);
    f.debt = -b.balance[A.Loan];
    f.price = Math.max(1, f.price + Math.sign(profit) + random(g, 7) - 3);
    if (week % 13 === 0 && profit > 0)
      f.tech = Math.min(100, f.tech + (f.ceo.strategy === "技術重視" ? 2 : 1));
    if (week > 0 && week % 52 === 0) f.ceo.age++;
    f.lastSales = f.sold.map((v, j) => v - baseline[i][j]);
    f.history.push({ week, sales, profit, price: f.price });
    if (f.history.length > 52) f.history.shift();
  });
  e.trades = e.trades.filter((t) => t.week > week - 13);
  for (const [i, investor] of e.investors.entries()) {
    investor.budget = Math.max(
      0,
      investor.budget +
        Math.sign(e.firms[i].history.at(-1)!.profit) * random(g, 6),
    );
    if (
      e.listed &&
      investor.budget >= g.stock &&
      g.stock < e.demand + g.brand + 30
    ) {
      investor.shares++;
      investor.budget -= g.stock;
      g.stock++;
    }
  }
}
export function listing(g: Game) {
  return [
    ["経過週", g.week - 1, 13],
    [
      "直近13週の売上（万円）",
      g.history.slice(-13).reduce((sum, h) => sum + h.sales, 0),
      300,
    ],
    ["従業員数", g.people.filter((p) => p.hired).length, 5],
    ["純資金（万円）", g.cash - g.debt, 100],
  ] as const;
}
export function ipo(g: Game) {
  const e = g.economy;
  if (e.listed || listing(g).some(([, v, min]) => v < min))
    throw Error("上場条件を確認してください");
  for (const i of e.investors) {
    const shares = Math.min(3, Math.floor(i.budget / g.stock));
    i.shares += shares;
    i.budget -= shares * g.stock;
    e.proceeds += shares * g.stock;
  }
  if (!e.proceeds) throw Error("投資余力が不足しています");
  e.listed = g.week;
  playerPost(g, A.Cash, A.Capital, e.proceeds);
}
export function managerOf(g: Game, id: number) {
  return g.economy.groups.find((a) => a.manager === id);
}
export function limit(p: Economy["profiles"][number]) {
  return 2 + Math.floor(p.management / 30);
}
export function multiplier(g: Game, a: Group) {
  if (a.manager == null) return 1;
  const p = g.economy.profiles[a.manager];
  const style =
    p.personality === "協調型" ? 6 : p.personality === "独立型" ? -7 : 3;
  return (
    clamp(
      100 +
        (p.management + p.aptitude - 110) / 4 +
        style -
        12 * Math.max(0, a.children.length - limit(p)),
      45,
      135,
    ) / 100
  );
}
export function leadership(g: Game, u: Unit) {
  const groups = g.economy.groups;
  const dept = groups.findIndex(
    (a) => !a.division && a.children.includes(g.units.indexOf(u)),
  );
  if (dept < 0) return 1;
  const parent = groups.find((a) => a.division && a.children.includes(dept));
  return multiplier(g, groups[dept]) * (parent ? multiplier(g, parent) : 1);
}
export function visible(g: Game, id: number, r: number) {
  const p = g.people[id];
  return p.known || g.economy.profiles[id].revealed.includes(r)
    ? p.skills[r]
    : undefined;
}
