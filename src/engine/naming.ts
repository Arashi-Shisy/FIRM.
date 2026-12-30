import {
  companyRoots, compounds, companySuffixes, surnames, productSeries,
  productDescriptors, latinCategories, type NameStyle,
} from "./namingDictionary";

// Independent deterministic hash: never consume or modify simulation RNG state.
function hash(value: string) {
  let h = 2166136261;
  for (const c of value) {
    h ^= c.codePointAt(0)!;
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}
function pick<T>(values: readonly T[], key: string): T {
  return values[hash(key) % values.length];
}
function* ordered<T>(values: readonly T[], key: string): Generator<T> {
  const offset = hash(key) % values.length;
  for (let i = 0; i < values.length; i++) yield values[(offset + i) % values.length];
}
const normalize = (name: string) => name.normalize("NFKC").replace(/\s+/g, "").toUpperCase();
const styleIndex = (style: NameStyle) => style === "kana" ? 0 : style === "latin" ? 1 : 2;
const combined = Object.fromEntries(
  (Object.keys(compounds) as NameStyle[]).map(style => [
    style, compounds[style][0].flatMap(a => compounds[style][1].map(b => a + b)),
  ]),
) as Record<NameStyle, string[]>;

type ItemLabel = { name: string; mat?: boolean; component?: boolean };
type CompanyLabel = { name: string; makes?: number[]; buys?: number[]; channel?: "卸売" | "小売" };

function sector<T extends ItemLabel>(firm: CompanyLabel, items: readonly T[], field: (item: T) => string) {
  if (firm.channel) return firm.channel;
  const p = items[firm.makes?.[0] ?? -1];
  if (!p) return "その他";
  if (p.component) return "部品";
  if (p.mat) {
    if (/鋼材|合金|銅/.test(p.name)) return "鋼材";
    if (/樹脂|化学|シリコン|天然ゴム|活性炭/.test(p.name)) return "化学素材";
    if (/繊維|原皮|パルプ/.test(p.name)) return "繊維素材";
    return "素材";
  }
  return field(p);
}

export function nameNpcCompanies<T extends ItemLabel>(
  firms: CompanyLabel[], items: readonly T[], playerName: string, salt: number,
  field: (item: T) => string,
) {
  // Assign exact rounded 70/20/10 quotas, then shuffle independently.
  const kana = Math.round(firms.length * 0.7), latin = Math.round(firms.length * 0.2);
  const styles: NameStyle[] = [
    ...Array<NameStyle>(kana).fill("kana"),
    ...Array<NameStyle>(latin).fill("latin"),
    ...Array<NameStyle>(firms.length - kana - latin).fill("kanji"),
  ];
  for (let i = styles.length - 1; i > 0; i--) {
    const j = hash(salt + "/style/" + i) % (i + 1);
    [styles[i], styles[j]] = [styles[j], styles[i]];
  }
  const used = new Set([normalize(playerName)]), roots = new Set<string>();
  for (let id = 0; id < firms.length; id++) {
    const firm = firms[id], style = styles[id], key = salt + "/" + id;
    const group = sector(firm, items, field);
    const suffixes = (companySuffixes[group] ?? companySuffixes.その他)[styleIndex(style)];
    const roll = hash(key + "/format") % 100;
    const standalone = style === "kana" ? 35 : style === "latin" ? 65 : 15;
    const withSuffix = style === "kana" ? 40 : style === "latin" ? 15 : 70;
    const form = roll < standalone ? "single" : roll < standalone + withSuffix ? "suffix" : "compound";
    const singles = companyRoots[style], compoundsForStyle = combined[style];

    function choose(form: string, unusedRoot: boolean): string | undefined {
      const candidates = form === "single" ? singles : form === "compound"
        ? compoundsForStyle : [...singles, ...compoundsForStyle];
      for (const root of ordered(candidates, key + "/" + form)) {
        const r = normalize(root);
        if (unusedRoot && roots.has(r)) continue;
        const endings = form === "suffix" ? suffixes : [""];
        for (const ending of ordered(endings, key + "/" + root)) {
          const name = root + (ending && style === "latin" ? " " : "") + ending;
          const n = normalize(name);
          if (used.has(n)) continue;
          roots.add(r);
          used.add(n);
          return name;
        }
      }
    }
    // Prefer the requested shape and unused stems; fall back to another shape
    // within the same writing system before allowing repeated stems.
    const forms = [form, ...["single", "compound", "suffix"].filter(x => x !== form)];
    let name: string | undefined;
    for (const unique of [true, false]) {
      for (const shape of forms) {
        name = choose(shape, unique);
        if (name) break;
      }
      if (name) break;
    }
    if (!name) throw new Error("NPC企業名の候補が不足しています");
    firm.name = name;
  }
}

// The old game inferred a surname from two kanji at the head of a firm name.
// Keep that behavior for old kanji names, but avoid names like "VE 直人".
export function npcFounderSurname(company: string, id: number) {
  if (/^[\u3400-\u9fff]{2}/.test(company)) return company.slice(0, 2);
  return pick(surnames, company + "/" + id + "/founder");
}

type NamedSku = { name: string; category?: string; own?: boolean };
export function npcProductName(
  company: string, companyId: number, category: string, categoryId: number,
  group: string, inventory: readonly NamedSku[],
) {
  // Do not use g.seed here: it advances every week. Company identity and
  // category define the series, while the number of prior SKUs defines generation.
  const key = company + "/" + companyId + "/" + categoryId + "/" + category;
  const roll = hash(key + "/style") % 100;
  const style: NameStyle = roll < 70 ? "kana" : roll < 90 ? "latin" : "kanji";
  const pool = (productSeries[group] ?? productSeries.情報機器)[style];
  const own = inventory.filter(item => item.own);
  const generation = 1 + own.filter(item => item.category === category).length;

  // Avoid sharing a series with another category of the same company.
  const root = [...ordered(pool, key + "/series")].find(candidate =>
    !own.some(item => item.category !== category &&
      (item.name === candidate || item.name.startsWith(candidate + " "))),
  ) ?? pick(pool, key + "/series");
  const kind = hash(key + "/format") % 100;
  const descriptors = (productDescriptors[group] ?? productDescriptors.情報機器)[styleIndex(style)];
  const description = style === "kana"
    ? category
    : style === "latin"
      ? (latinCategories[category] ?? pick(descriptors, key + "/description"))
      : pick(descriptors, key + "/description");
  const model = group === "自動車"
    ? pick(style === "kanji" ? ["走", "翼", "型"] : ["GT", "X", "S", "E", "Tour"], key + "/model")
    : style === "kanji" ? "型" : pick(["A", "S", "N", "X", "V", "L", "Air", "Plus"], key + "/model");

  // Stable models and series; minor updates never call this function.
  let name = kind < 35 ? root + (generation > 1 ? " " + generation : "")
    : kind < 75 ? root + " " + model + (group === "自動車" && generation === 1 ? "" : generation)
      : root + " " + description + (generation > 1 ? " " + generation : "");
  const used = new Set(own.map(item => normalize(item.name)));
  if (used.has(normalize(name))) {
    const base = name;
    let n = generation;
    while (used.has(normalize(name))) name = base + " " + (++n);
  }
  return name;
}
