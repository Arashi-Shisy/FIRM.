import type { Economy } from "./economy";
export interface Item {
  /** Variable processing charge per physical unit in new JPY catalogues only. */
  yenProcessing?: number;
  /** Explicit experimental physical-quantity profile; absent preserves the old pilot. */
  yenMassProfile?: "mass-v1";
  deferred?: number;
  efficiency?: number;
  life?: import("./lifecycle").Life;
  origins?: import("./lifecycle").Origin[];
  batches?: import("./inventoryLots").Batch[];
  weekly?: { sold: number; revenue: number; cost?: number; made?: number };
  name: string;
  price: number;
  q: number;
  inputs?: { id: number; name: string; count: number }[];
  group?: string;
  component?: boolean;
  cost?: number;
  quality?: number;
  value?: number;
  launched?: number;
  supplier?: number;
  mat?: boolean;
  own?: boolean;
  category?: string;
  version?: number;
  book?: number;
  qty?: number;
  batch?: number;
  ad?: number;
}
export type Task = { label: string; item?: number } & (
  | {
      role: 0;
      started?: number;
      contributors?: number[];
      predecessor?: number;
      // Opt in to a prepared product rather than an immediate legacy launch.
      prepareLaunch?: boolean;
      // Progress-weighted effective design ability (legacy values are bounded on forecast).
      abilityWork?: number;
      project?: import("./design").Work;
      // Stable, entity-local management accounting project; never used in development math.
      profitProject?: { owner: string; id: number };
      investment?: number;
      goal?: number;
      focus?: number;
      effort?: import("./design").Effort;
      item: number;
      name?: string;
      progress?: number;
      done?: boolean;
    }
  | { role: 1; item: number; target?: number; stock?: number }
  | {
      role: 2 | 6;
      item: number;
      company: number;
      buy: boolean;
      count: number;
      contractId?: number;
      safety?: number | "auto";
      selection?: import("./productSelection").ProductSelection;
      more?: Trade[];
      backups?: number[];
      priceLimit?: number;
      review?: number;
      margin?: number;
      credit?: boolean;
    }
  | {
      role: 3;
      name: string;
      list: number[];
      rate: number;
      selections?: import("./productSelection").StoreSelections;
    }
  | { role: 4; campaign?: import("./recruitment").Campaign }
  | (import("./publicity").Campaign &
      (
        | { role: 5; mode: 0; item: number }
        | { role: 5; mode: 1 }
        | { role: 5; mode: 2; message: string }
      ))
);
export type Trade = Extract<Task, { role: 2 | 6 }>;
export const isTrade = (t?: Task | null): t is Trade =>
  t?.role === 2 || t?.role === 6;
export const tradePoints = (ability: number) => 4 + Math.floor(ability / 25);
export const loadPoints = { talk: 3, spot: 2, contract: 1 } as const;
export type Role = Task["role"];
export interface Unit {
  /** Optional aggregate field staff: production/retail only, owned by this unit. */
  fieldStaff?: import("./fieldStaff").FieldStaff;
  milestoneMetric?: import("./careerMetrics").CareerMetricWindow;
  manual?: boolean;
  facilityLine?: "small" | "large";
  /** Stable company-local allocation identity, not a mutable unit name. */
  facilityAllocationId?: string;
  name: string;
  role: Role;
  ids: number[];
  status?: string;
  // Last settled week, keyed by inventory item ID (not the displayed store name).
  retailSales?: {
    week: number;
    store: string;
    items: Record<number, { qty: number; amount: number }>;
  };
  managed?: number;
  usage?: Record<number, number>;
  inbound?: number; // NPC counterparty desk, assigned to one category
  trades?: {
    item?: number;
    company: number;
    count: number;
    amount: number;
    reason?: string;
    contract?: boolean;
  }[];
  task?: Task | null;
  vacancy?: Task;
}
export interface Person {
  gender: "male" | "female";
  nameVersion?: 2;
  previousSkills?: number[];
  name: string;
  skills: number[];
  salary: number;
  known?: boolean;
  hired?: boolean;
  unit?: string | null;
}
export interface Report {
  week: number;
  cash: number;
  sales: number;
  wages: number;
  interest: number;
  net: number;
  accrual?: boolean;
  staff?: number;
  units?: number;
  brand?: number;
  stock: number;
  log: string[];
}
export interface Game {
  /** Missing is legacy 万円. JPY is not a playable world mode yet. */
  moneyUnit?: import("./money").MoneyUnit;
  /** Missing mode is legacy. Only a future generator may opt into expanded-v1. */
  economyScale?: import("./fieldStaff").EconomyScale;
  /** Native-yen mass experiment: actual resident count used for final demand. */
  yenPopulation?: number;
  /** Explicit mature-scale internal seed variant (never enables public play). */
  yenMatureSeed?: true;
  /** Canonical world owns this finite pool. Never mutate it from a company projection. */
  fieldStaffPool?: import("./fieldStaff").FieldLaborPool;
  productProfit?: import("./productProfitCapture").ProductProfitState;
  orgWeek?: import("./orgManagement").OrgWeek;
  technology?: import("./design").Technology;
  publicity?: import("./publicity").Publicity;
  worldSize?: number;
  playerFoundedWeek?: number;
  industrial?: boolean;
  news?: import("./news").Article[];
  controlledId?: number;
  // Interactive projection only. Never assigned to the saved world.
  homeView?: { name: string; items: Item[] };
  group?: import("./groupControl").GroupState;
  book?: import("./accounting").Book;
  economy: Economy;
  id: string;
  name: string;
  rev?: number;
  seed: number;
  week: number;
  cash: number;
  debt: number;
  brand: number;
  stock: number;
  people: Person[];
  items: Item[];
  units: Unit[];
  history: Report[];
  companies: {
    name: string;
    rate: number;
    makes?: number[];
    buys?: number[];
    plants?: number;
    channel?: "卸売" | "小売";
  }[];
}
