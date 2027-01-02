import { requirePlayableMoneyWorld } from "./money";
import { recordSectorIndex, type SectorIndex } from "./sectorIndex";
import { directoryObservation, observationValue } from "./personnelKnowledge";
import { initializeCareerExperience } from "./careerExperience";
import { isStandardWorld } from "./generation";
import { reviewGroups } from "./groupPolicy";
import { revoke, returns } from "./groupControl";
import { syncGroup, closeGroup } from "./consolidation";
import {
  prepareStockIndex,
  recordStockIndex,
  type StockIndex,
} from "./stockIndex";
import {
  entrantName,
  executiveNameGender,
  personNamePool,
  retirementAgeForName,
} from "./personNaming";
import { npcFounderSurname } from "./naming";
import { migrateLife } from "./lifecycle";
import { initializeBusinesses, operate, type Business } from "./business";
import {
  initializeStocks,
  matchStocks,
  capitalDecisions,
  type Stock,
} from "./stocks";
import { openBook, A, assets } from "./accounting";
import { indexFor } from "./indexes";
import { type Market } from "./exchange";
import type { Game, Unit } from "./types";
import { random, roles, newSkills } from "./catalog";
import { handles } from "./partners";
import type { Executive, FormerExecutive } from "./executives";
import { installInvestorUniverse, type Investor } from "./investors";
export interface Group {
  npcRole?: number;
  delegation?: import("./delegation").Policy;
  proposal?: import("./delegation").Proposal;
  decisions?: import("./delegation").Decision[];
  plan?: import("./orgManagement").OrgPlan;
  actual?: import("./orgManagement").OrgActual;
  name: string;
  division: boolean;
  children: number[];
  manager: number | null;
}
export interface Economy {
  contracts: import("./contracts").Contract[];
  sequence?: number;
  exchange?: Stock[];
  stockIndex?: StockIndex;
  sectorIndex?: SectorIndex;
  capitalSeed?: number;
  auction?: { week: number; fills: number; moneyUnit?: "JPY" };
  announcement?: { clarity?: number; message: string; impact: number };
  groups: Group[];
  profiles: (ReturnType<typeof profile> & {
    genius?: boolean;
    /** Direct role/category experience; populated by the career learning stage. */
    familiarity?: import("./familiarity").Familiarity;
    priorCareer?: import("./careerExperience").PriorCareer[];
    productExperience?: import("./careerExperience").ProductExperience;
    legacyCareer?: boolean;
    legacyNeutral?: import("./workSpecialization").LegacyNeutral;
    reviews?: import("./personnelReview").PersonnelReviews;
    /** Sparse, factual achievements separate from employment/development career records. */
    achievements?: string[];
    lastMeritRaise?: import("./salaryReview").MeritRaise;
    graduation?: number;
    executive?: number;
  })[];
  firms: ReturnType<typeof firm>[];
  demand: number;
  wage: number;
  lastIntake?: number;
  retirees?: number;
  graduates?: { week: number; total: number; hired: number; own: number[] };
  rate: number;
  markets: Market[];
  prices: number[];
  bank: number;
  listed?: number;
  proceeds: number;
  investors: Investor[];
  trades: {
    week: number;
    from: string;
    to: string;
    item: number;
    qty: number;
    contractId?: number;
    products?: { ref: import("./lifecycle").Ref; qty: number }[];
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
    preference: random(g, roles.length),
    sense: talent(),
    growth: talent(),
    motivation: 75,
    loyalty: 55,
    satisfaction: 75,
    knowledge: talent(),
    experience: 0,
    tradeWeeks: [0, 0],
    employer,
    job: random(g, roles.length),
    assignments: [] as import("./careers").Assignment[],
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
// Accumulated skills correlate with career stage. Innate traits keep independent rolls.
function experienced(g: Game, id: number) {
  const p = g.economy.profiles[id],
    person = g.people[id];
  const stage = 38 + Math.min(35, p.age - 20) * 1.35;
  const blend = (raw: number) =>
    clamp(Math.round(raw * 0.84 + stage * 0.26 - 4));
  person.skills = person.skills.map(blend);
  p.knowledge = blend(p.knowledge);
  p.management = blend(p.management);
  person.salary = startingPay(g, id);
}
function startingPay(g: Game, id: number) {
  const p = g.economy.profiles[id],
    person = g.people[id];
  const size = p.employer == null ? 0 : g.economy.firms[p.employer].plants;
  const ability = (person.skills[p.preference] + p.management + p.sense) / 3;
  const premium = size >= 12 ? 4 : size >= 6 ? 2 : size >= 2 ? 1 : 0;
  return Math.min(
    20,
    Math.max(
      5,
      Math.round(
        5 +
          (p.age - 20) / 12 +
          (ability - 55) / 9 +
          premium +
          (person.salary - 4) * 0.8 +
          Math.max(0, ability - 75) / 3,
      ),
    ),
  );
}
export function entrant(g: Game, employer: number | null) {
  const id = g.people.length;
  const gender = genderFor(id);
  g.people.push({
    gender,
    nameVersion: 2,
    name: entrantName(g, id, gender),
    skills: newSkills(g),
    salary: 3 + random(g, 4),
  });
  g.economy.profiles.push(profile(g, employer));
  if (g.industrial) {
    experienced(g, id);
  }
}
export function firm(g: Game, i: number) {
  const plants = g.companies[i].plants ?? [8, 16, 1, 4, 10, 3][i] ?? 3;
  const modern = !!g.worldSize;
  const machines = g.companies[i].channel
    ? 0
    : plants >= 12
      ? 4
      : plants >= 6
        ? 3
        : plants >= 2
          ? 1
          : 0;
  const book = modern
    ? openBook(600 + plants * 750, plants * 200, 0, machines * 260)
    : openBook(plants * 1960, plants * 500, 0, plants * 1040);
  if (modern)
    book.equipment = Array.from({ length: machines }, () => [260, 260]);
  return {
    business: undefined as Business | undefined,
    formerExecutives: [] as FormerExecutive[],
    ceo: {
      tenure: null,
      age: 35 + random(g, 25),
      strategy: ["技術重視", "販路重視", "堅実経営", "価格競争", "成長投資"][
        random(g, 5)
      ],
      name: g.companies[i].makes
        ? npcFounderSurname(g.companies[i].name, i) +
          " " +
          ["直人", "瞳", "晶", "航", "薫", "亮"][random(g, 6)]
        : ["水野 結", "黒川 勉", "松田 玲", "高木 大", "石田 望", "藤原 陸"][i],
    } as Executive,
    founded: 2026 - plants * 2,
    ...({} as { foundedWeek?: number }),
    book,
    assets: assets(book.balance),
    debt: -book.balance[A.Loan],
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
export function initialize(
  base: Omit<Game, "economy">,
  seedIndex = true,
): Game {
  const g = base as Game;
  g.people.forEach((p, i) => (p.gender ??= genderFor(i)));
  const firms = g.companies.map((_, i) => firm(g, i));
  for (let i = firms.length - 1; i > 0; i--) {
    const j = random(g, i + 1);
    const ceo = firms[i].ceo;
    firms[i].ceo = firms[j].ceo;
    firms[j].ceo = ceo;
  }
  const names = personNamePool(g.people.map((p) => p.name));
  // The previous CEO names determined retirement age after this shuffle.
  // Save that age before replacing the display label; no additional RNG draws.
  for (const [i, f] of firms.entries()) {
    f.ceo.retirementAge = retirementAgeForName(i, f.ceo.name);
    f.ceo.name = names(g.seed, i, executiveNameGender(g.seed, i));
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
    wage: g.industrial ? 8 : 4,
    rate: 20,
    markets: [],
    prices: g.items.map(() => 100),
    bank: 0,
    proceeds: 0,
    investors: ["暁投資", "青空ファンド", "西都資産運用"].map((name) => ({
      name,
      budget: 30000 + random(g, 3000),
      shares: 0,
    })),
    contracts: [],
    trades: [],
  };
  if (g.industrial) g.people.forEach((_, id) => experienced(g, id));
  firms.forEach((f, i) => {
    for (let j = 0; j < 2 + Math.ceil(f.plants * 0.65); j++) entrant(g, i);
  });
  const standard = seedIndex && isStandardWorld(g.worldSize, g.items.length);
  initializeBusinesses(g, true, standard);
  initializeStocks(g, true);
  installInvestorUniverse(g, "seed");
  g.economy.capitalSeed = g.seed;
  migrateLife(g, true);
  if (!standard)
    for (let w = g.week - (g.industrial ? 52 : 13); w < g.week; w++)
      markets(g, w, false);
  if (seedIndex && !standard) recordStockIndex(g, g.week - 1);
  else prepareStockIndex(g);
  if (g.industrial && g.week === 1) {
    const employed = g.economy.profiles.filter(
      (p) => p.employer != null,
    ).length;
    for (
      let n = g.people.length - employed;
      n < Math.round(employed * 0.1);
      n++
    )
      entrant(g, null);
  }
  if (seedIndex) initializeCareerExperience(g);
  return g;
}
export const staffCount = (g: Game, i: number) => indexFor(g).staff[i].count;
export function markets(
  g: Game,
  week: number,
  observeIndex = true,
  beforeFounding = false,
) {
  requirePlayableMoneyWorld(g);
  const e = g.economy;
  capitalDecisions(g, week);
  if (week > 1 && week % 13 === 1) reviewGroups(g);
  if (week > 0) {
    revoke(g);
    returns(g);
    if (g.group || week % 13 === 1) syncGroup(g);
  }
  operate(g, week, beforeFounding);
  if (week > 0) {
    closeGroup(g, week);
    revoke(g);
  }
  matchStocks(g, week);
  if (observeIndex && week > 0) {
    recordStockIndex(g, week);
    recordSectorIndex(g, week);
  }
  // Keep the legacy macro calendar stride fixed regardless of market size.
  for (let i = 0; i < 3; i++) random(g, 6);
  e.demand = clamp(e.demand + random(g, 9) - 4, 75, 130);
  e.rate = clamp(e.rate + random(g, 3) - 1, 14, 30);
  e.trades = e.trades.filter((t) => t.week > week - 13);
}
export function listingFor(g: Game, id = g.controlledId ?? g.companies.length) {
  const f = g.economy.firms[id];
  if (!f) return listing(g);
  // Existing companies only have a founding year. The cutoff is conservative:
  // for legacy saves count from the end of that year, not the world start.
  const founding = f.foundedWeek ?? (f.founded - 2026 + 1) * 52;
  return listing(
    g,
    f.history,
    Math.max(0, g.week - founding),
    g.economy.profiles.filter((p) => p.employer === id && !p.retired).length,
    f.book.balance[A.Cash] + f.book.balance[A.Loan],
  );
}
export function listing(
  g: Game,
  history: { sales: number }[] = g.history,
  age = g.week - (g.playerFoundedWeek ?? 1),
  staff = g.people.filter((p) => p.hired).length,
  netCash = g.cash - g.debt,
) {
  return [
    ["経過週", age, 13],
    [
      "直近13週の売上（万円）",
      history.slice(-13).reduce((sum, h) => sum + h.sales, 0),
      300,
    ],
    ["従業員数", staff, 5],
    ["純資金（万円）", netCash, 100],
  ] as const;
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
  return observationValue(
    directoryObservation(g, id, r as import("./types").Role),
  );
}
