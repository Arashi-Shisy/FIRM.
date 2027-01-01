import { manufacturerOf, type Manufacturer } from "../engine/companySegments";
import type { Game } from "../engine/types";
type Store = Pick<Storage, "getItem" | "setItem">;
export type WatchScope = { world: string; company: Manufacturer };
export type WatchEntry = { key: Manufacturer; name: string; founded?: number };
export const watchLimits = { entries: 500, chars: 100_000 };
export const watchScope = (g: Game): WatchScope => ({
  world: g.id,
  // World/株式市場 is the root company's investment account, independent of
  // a temporary operating projection for a directly controlled subsidiary.
  company: "home",
});
export const watchKey = (owner: string, scope: WatchScope) =>
  "firm-watch:v1:" + JSON.stringify([owner, scope.world, scope.company]);

function entryValid(e: unknown): e is WatchEntry {
  if (!e || typeof e !== "object") return false;
  const r = e as Partial<WatchEntry>;
  return (
    typeof r.key === "string" &&
    (r.key === "home" ||
      (/^firm:(0|[1-9][0-9]*)$/.test(r.key) &&
        Number.isSafeInteger(Number(r.key.slice(5))))) &&
    typeof r.name === "string" &&
    r.name.length > 0 &&
    r.name.length <= 200 &&
    (r.founded === undefined || Number.isSafeInteger(r.founded))
  );
}
export function watchIdentity(g: Game, id: number): WatchEntry | undefined {
  if (
    !Number.isSafeInteger(id) ||
    id < 0 ||
    id > g.companies.length ||
    !g.economy.exchange?.[id]
  )
    return;
  if (id === g.companies.length) return { key: "home", name: g.name };
  const f = g.economy.firms[id],
    c = g.companies[id];
  if (!c || !f) return;
  return {
    key: manufacturerOf(id, g.companies.length),
    name: c.name,
    ...(f.foundedWeek != null ? { founded: f.foundedWeek } : {}),
  };
}
export function watchId(g: Game, entry: WatchEntry) {
  const id =
    entry.key === "home" ? g.companies.length : Number(entry.key.slice(5));
  const actual = watchIdentity(g, id);
  if (!actual || actual.key !== entry.key) return undefined;
  if (entry.key === "home") return id;
  return actual.name === entry.name && actual.founded === entry.founded
    ? id
    : undefined;
}
export function loadWatchlist(
  owner: string,
  scope: WatchScope,
  store?: Store,
): { entries: WatchEntry[]; warning?: string } {
  try {
    const source =
      store ?? (typeof localStorage === "undefined" ? undefined : localStorage);
    const raw = source?.getItem(watchKey(owner, scope));
    if (!raw) return { entries: [] };
    if (raw.length > watchLimits.chars) throw Error("容量超過");
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length > watchLimits.entries)
      throw Error("形式不正");
    const seen = new Set<Manufacturer>();
    const entries = parsed.filter((e): e is WatchEntry => {
      if (!entryValid(e) || seen.has(e.key)) return false;
      seen.add(e.key);
      return true;
    });
    return {
      entries,
      ...(entries.length !== parsed.length
        ? { warning: "一部のウォッチ銘柄を読み込めませんでした。" }
        : {}),
    };
  } catch {
    return {
      entries: [],
      warning: "端末のウォッチリストを読み込めませんでした。",
    };
  }
}
export function saveWatchlist(
  owner: string,
  scope: WatchScope,
  entries: WatchEntry[],
  store?: Store,
) {
  if (
    entries.length > watchLimits.entries ||
    entries.some((e) => !entryValid(e)) ||
    new Set(entries.map((e) => e.key)).size !== entries.length
  )
    throw Error("登録件数または形式を確認してください");
  const raw = JSON.stringify(entries);
  if (raw.length > watchLimits.chars) throw Error("ウォッチリスト容量超過");
  try {
    const source =
      store ?? (typeof localStorage === "undefined" ? undefined : localStorage);
    if (!source) throw Error("保存不可");
    source.setItem(watchKey(owner, scope), raw);
  } catch {
    throw Error("端末にウォッチリストを保存できませんでした");
  }
}
