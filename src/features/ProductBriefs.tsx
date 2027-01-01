import { Hint } from "./Guide";
import { briefAdvice } from "./productProfitAdvice";
import { useMemo, useState } from "react";
import { Table } from "../components/ui";
import { useView } from "../components/navigation";
import { segments } from "../engine/exchange";
import { budgets, maxPerformance } from "../engine/design";
import { planningScope } from "../engine/planningRoom";
import type { Game } from "../engine/types";
import {
  briefMarket,
  estimateProductBrief,
  newProductBrief,
  productBriefLimits,
  validBriefFor,
  type ProductBrief,
} from "../engine/productBrief";
import { loadProductBriefs, saveProductBriefs } from "../storage/productBrief";
import { NumberField, ItemField, cash, nfmt, uuid } from "./PlanningFields";
type Numeric = {
  [K in keyof ProductBrief]: ProductBrief[K] extends number ? K : never;
}[keyof ProductBrief];
const fmt = (v?: number) =>
  v == null ? "—" : Number(v.toFixed(2)).toLocaleString("ja-JP");
export function ProductBriefs({ g, owner }: { g: Game; owner: string }) {
  const scope = planningScope(g),
    category = g.items.findIndex((x) => x && !x.own && !x.mat);
  const [initial] = useState(() => loadProductBriefs(owner, scope));
  const [briefs, setBriefs] = useState(() =>
    initial.briefs.length
      ? initial.briefs
      : [newProductBrief(g, uuid(), category)],
  );
  const [id, setId] = useView("briefActive", briefs[0].id);
  const [tab, setTab] = useView("briefTab", 0);
  const [status, setStatus] = useState(
    initial.warning ??
      (initial.briefs.length ? "端末保存済み" : "未保存の企画"),
  );
  const p = briefs.find((x) => x.id === id) ?? briefs[0];
  const market = useMemo(
    () => briefMarket(g, p.category, p.salesAbility),
    [g, p.category, p.salesAbility],
  );
  const result = useMemo(
    () => estimateProductBrief(g, p, market),
    [g, p, market],
  );
  function persist(next: ProductBrief[]) {
    setBriefs(next);
    try {
      saveProductBriefs(owner, scope, next);
      setStatus("端末保存済み");
    } catch (e) {
      setStatus("未保存：" + (e instanceof Error ? e.message : String(e)));
    }
  }
  function update(edit: Partial<ProductBrief>) {
    persist(briefs.map((x) => (x.id === p.id ? { ...x, ...edit } : x)));
  }
  function add(copy: boolean) {
    if (briefs.length >= productBriefLimits.count) return;
    const next = copy
      ? {
          ...structuredClone(p),
          id: uuid(),
          name: (p.name + " 複製").slice(0, 120),
        }
      : newProductBrief(g, uuid(), category);
    persist([...briefs, next]);
    setId(next.id);
    setTab(0);
  }
  function remove() {
    if (
      !confirm(
        "企画書「" + p.name + "」を削除しますか？ 本編は変更されません。",
      )
    )
      return;
    const next = briefs.filter((x) => x.id !== p.id);
    if (!next.length) next.push(newProductBrief(g, uuid(), category));
    persist(next);
    setId(next[0].id);
    setTab(0);
  }
  const field = (key: Numeric, label: string, min = 0, max = 999) => (
    <NumberField
      label={label}
      value={p[key]}
      min={min}
      max={max}
      onChange={(n) => update({ [key]: n })}
    />
  );
  const changeCategory = (id: number) => {
    const item = g.items[id];
    if (!item || item.own || item.mat) return;
    update({
      category: id,
      categoryName: item.name,
      wholesalePrice: item.price,
      retailPrice: Math.max(1, Math.round(item.price * 1.2)),
    });
  };
  const valid = validBriefFor(g, p);
  return (
    <div className="planInvestments">
      <Hint text={briefAdvice(g, p, result)} />
      <div className="planTop">
        <div className="planInline">
          <b>独立商品企画書・本編未反映</b>
          <small>{status}</small>
        </div>
        <div className="planToolbar">
          <label>
            商品企画書{" "}
            <select
              aria-label="商品企画書"
              value={p.id}
              onChange={(e) => setId(e.target.value)}
            >
              {briefs.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            企画名称
            <input
              aria-label="企画名称"
              maxLength={120}
              value={p.name}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
          <button
            type="button"
            onClick={() => add(false)}
            disabled={briefs.length >= productBriefLimits.count}
          >
            新規企画
          </button>
          <button
            type="button"
            onClick={() => add(true)}
            disabled={briefs.length >= productBriefLimits.count}
          >
            企画を複製
          </button>
          <button type="button" onClick={() => persist(briefs)}>
            企画を保存
          </button>
          <button type="button" onClick={remove}>
            企画を削除
          </button>
        </div>
        <small>
          作成通算{p.baselineWeek}週／現在{g.week}
          週。市場情報は現在の公開情報で再計算。計画案・本編への反映機能はありません。
        </small>
      </div>
      <div className="tabs planTabs" aria-label="商品企画書の表示切替">
        {["商品仕様・市場", "開発・生産・販路", "事業性試算"].map(
          (label, i) => (
            <button
              type="button"
              key={label}
              className={tab === i ? "on" : ""}
              aria-pressed={tab === i}
              onClick={() => setTab(i)}
            >
              {label}
            </button>
          ),
        )}
      </div>
      {!valid && (
        <p className="warn">
          企画書の品目・会社・入力値を確認してください。参照が一致しないため試算を停止しています。
        </p>
      )}
      {tab === 0 && (
        <>
          <section>
            <h3>商品コンセプト</h3>
            <article>
              <div className="planFormRow">
                <ItemField
                  g={g}
                  label="企画商品カテゴリ"
                  value={
                    g.items[p.category]?.name === p.categoryName
                      ? p.category
                      : -1
                  }
                  allow={(i) => !g.items[i].own && !g.items[i].mat}
                  onChange={changeCategory}
                />
                <label>
                  対象セグメント
                  <select
                    aria-label="対象セグメント"
                    value={p.segment}
                    onChange={(e) => update({ segment: +e.target.value })}
                  >
                    {segments.map((x, i) => (
                      <option key={x} value={i}>
                        {x}
                      </option>
                    ))}
                  </select>
                </label>
                {field("performance", "目標性能（点）", 1, maxPerformance)}
                {field("wholesalePrice", "卸売価格（万円/個）", 1, 999999)}
                {field("retailPrice", "小売価格（万円/個）", 1, 999999)}
              </div>
              <small>
                カテゴリ変更時は卸売・小売価格を基準値から設定し直します。性能・価格・販路は目標です。
              </small>
              <label>
                企画メモ
                <textarea
                  aria-label="企画メモ"
                  maxLength={2000}
                  rows={3}
                  value={p.notes}
                  onChange={(e) => update({ notes: e.target.value })}
                />
              </label>
            </article>
          </section>
          <section>
            <h3>公開市場の前週実績</h3>
            <article>
              <Table
                titles="項目 参考値"
                rows={[
                  [
                    "市場の最高性能",
                    market?.highest
                      ? fmt(market.highest.performance) +
                        " 点（" +
                        market.highest.name +
                        "）"
                      : "—",
                  ],
                  [
                    "競合性能中央値",
                    market?.medianPerformance == null
                      ? "—"
                      : fmt(market.medianPerformance) + " 点",
                  ],
                  [
                    "競合価格中央値",
                    market?.medianPrice == null
                      ? "—"
                      : fmt(market.medianPrice) + " 万円",
                  ],
                  [
                    "需要／供給／実販売",
                    nfmt(market?.demand) +
                      " / " +
                      nfmt(market?.supply) +
                      " / " +
                      nfmt(market?.sold) +
                      " 個/週",
                  ],
                  [
                    "対象セグメント需要",
                    nfmt(result?.segmentDemand) + " 個/週",
                  ],
                  ["競合製品数", nfmt(market?.rivals) + " 種"],
                  [
                    "設計性能の見込み",
                    result ? fmt(result.spec.q) + " 点" : "—",
                  ],
                ]}
              />
              <small>
                店頭に供給された公開製品（SKU重複を統合）が基準。競合中央値では確認できる自社品を除き、未発表の他社品は扱いません。需要は売上を確約するものではありません。
              </small>
            </article>
          </section>
          <section>
            <h3>法人向け販路の参考候補</h3>
            <article>
              <Table
                titles="参考取引先 参考容量(個/週) 参考単価(万円/個)"
                rows={(market?.quotes ?? [])
                  .slice()
                  .sort((a, b) => b.capacity - a.capacity)
                  .slice(0, 15)
                  .map((q) => [q.name, nfmt(q.capacity), cash(q.price)])}
              />
              <small>
                現在の同カテゴリの交渉見積（候補{market?.quotes.length ?? "—"}
                社）。企画SKUの成約や数量・価格保証ではありません。週次販売試算は仮営業の管理枠内の候補で制限します。
              </small>
            </article>
          </section>
        </>
      )}
      {tab === 1 && (
        <>
          <section>
            <h3>開発計画</h3>
            <article>
              <div className="planFormRow">
                {field("developmentMembers", "開発人数", 1, 100)}
                {field("developmentAbility", "開発の想定個人能力", 0, 100)}
                {field("developmentWage", "開発週給（万円）", 1, 100)}
                <label>
                  開発方針
                  <select
                    aria-label="開発方針"
                    value={p.effort}
                    onChange={(e) =>
                      update({
                        effort: +e.target.value as ProductBrief["effort"],
                        researchFee:
                          budgets[+e.target.value as ProductBrief["effort"]]
                            .fee,
                      })
                    }
                  >
                    {budgets.map((b, i) => (
                      <option key={b.name} value={i}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
                {field("focus", "設計方向（効率-10〜性能+10）", -10, 10)}
                {field("researchFee", "週次研究費（万円）", 1, 999)}
              </div>
              <Table
                titles="開発週見込 到達性能 研究費 開発人件費"
                rows={[
                  [
                    nfmt(result?.spec.weeks),
                    nfmt(result?.spec.q),
                    cash(result?.research),
                    cash(result?.developmentWages),
                  ],
                ]}
              />
              <small>
                既存の開発予測式を仮担当人数・実効個人能力・研究費で使用。実際の開発開始・完成・発売ではありません。
              </small>
            </article>
          </section>
          <section>
            <h3>生産・調達・在庫</h3>
            <article>
              <div className="planFormRow">
                {field("factoryLines", "製造ライン数", 0, 99)}
                <label>
                  製造ライン規模
                  <select
                    aria-label="製造ライン規模"
                    value={p.factorySize}
                    onChange={(e) =>
                      update({
                        factorySize: e.target
                          .value as ProductBrief["factorySize"],
                      })
                    }
                  >
                    <option value="small">小型10pt</option>
                    <option value="large">大型30pt</option>
                  </select>
                </label>
                {field("factoryMembers", "ライン毎の人数", 0, 100)}
                {field("factoryAbility", "生産の想定個人能力", 0, 100)}
                {field(
                  "procurementMembers",
                  "調達・素材供給の担当人数",
                  0,
                  100,
                )}
                {field("weeklyProduction", "週次生産目標（個）", 0, 999999)}
                {field("stockTarget", "初期在庫目標（個）", 0, 999999)}
              </div>
              <Table
                titles="設備・労働の生産枠 計画生産数/週 材料原価/個 変動原価/個"
                rows={[
                  [
                    nfmt(result?.factoryCap),
                    nfmt(result?.production),
                    cash(result?.materialCost),
                    cash(result?.variableCost),
                  ],
                ]}
              />
              <Table
                titles="材料 数量/個 週次必要数 単価(万円) 根拠"
                rows={(market?.materialRows ?? []).map((m) => [
                  m.name,
                  m.count,
                  nfmt(result && m.count * result.production),
                  fmt(m.unitCost),
                  m.basis,
                ])}
              />
              <small>
                材料供給を仮定した試算。調達担当なしで材料を要する場合は生産を0とします。現実の在庫・設備を予約しません。
              </small>
            </article>
          </section>
          <section>
            <h3>卸売・小売・広報</h3>
            <article>
              <div className="planFormRow">
                {field("salesMembers", "営業担当人数", 0, 100)}
                {field("salesAbility", "営業の想定個人能力", 0, 100)}
                {field("wholesaleTarget", "卸売目標（個/週）", 0, 999999)}
                {field("stores", "店舗数", 0, 99)}
                <label>
                  店舗規模
                  <select
                    aria-label="店舗規模"
                    value={p.storeSize}
                    onChange={(e) =>
                      update({
                        storeSize: e.target.value as ProductBrief["storeSize"],
                      })
                    }
                  >
                    <option value="small">小型10pt</option>
                    <option value="large">大型30pt</option>
                  </select>
                </label>
                {field("storeMembers", "店舗毎の人数", 0, 100)}
                {field("storeAbility", "小売の想定個人能力", 0, 100)}
                {field("retailTarget", "小売目標（個/週）", 0, 999999)}
                {field("operatingWage", "営業開始後の週給（万円）", 1, 100)}
                {field("weeklyAds", "製品広告（万円/週）", 0, 999999)}
              </div>
              <Table
                titles="卸売の参考容量 小売の販売枠 週次人件費 設備取得費"
                rows={[
                  [
                    nfmt(result?.wholesaleCap),
                    nfmt(result?.retailCap),
                    cash(result?.wages),
                    cash(result?.purchase),
                  ],
                ]}
              />
              <small>
                専用ラインと専用店舗の新設費を仮定。現有設備・人材・資金を割り当てず、既存事業への影響は含めません。
              </small>
            </article>
          </section>
        </>
      )}
      {tab === 2 && (
        <>
          <section>
            <h3>開始時の初期資金目安</h3>
            <article>
              <Table
                titles="研究費 開発人件費 設備取得 初期在庫 合計"
                rows={[
                  [
                    cash(result?.research),
                    cash(result?.developmentWages),
                    cash(result?.purchase),
                    cash(result?.openingStock),
                    cash(result?.initial),
                  ],
                ]}
              />
              <small>
                開発人員の研究期間分、予定設備取得費、初期目標在庫の変動原価。稼働後の固定費と別。回収額・利益ではありません。
              </small>
            </article>
          </section>
          <section>
            <h3>週次の採算：悲観／標準／楽観</h3>
            <article>
              <Table
                titles="固定費内訳 週次額"
                rows={[
                  ["人件費", cash(result?.wages)],
                  ["広告費", cash(p.weeklyAds)],
                  ["設備維持費", cash(result?.maintenance)],
                  ["設備償却（初週参考）", cash(result?.depreciation)],
                  ["合計", cash(result?.fixed)],
                ]}
              />
              <Table
                titles="条件 想定成約率 卸売数 小売数 売上 売上原価 貢献利益 未販売(個) 在庫拘束額 営業現金差"
                rows={(result?.scenarios ?? []).map((s) => [
                  s.label,
                  Math.round(s.factor * 100) + "%",
                  s.wholesale,
                  s.retail,
                  cash(s.revenue),
                  cash(s.cost),
                  <span className={s.contribution < 0 ? "warn" : "enough"}>
                    {cash(s.contribution)}
                  </span>,
                  s.unsold,
                  cash(s.inventoryTieUp),
                  cash(s.cash),
                ])}
              />
              <small>
                成約率60/80/100%は予測ではなく固定仮定。設備・労働・現在の卸売参考容量・小売販売枠・対象セグメント需要（観測時）の上限を適用し、製品在庫を両販路に二重配分しません。需要未観測時は入力目標のみの仮定。材料を調達できる前提です。
              </small>
              <p>
                <small>
                  貢献利益＝販売分売上−実ゲームと同じ構成の変動原価（材料＋操業費）−帰属固定費。未販売品は在庫として資金を拘束し売上原価には含めない。営業現金差は現金一括支払い・回収を仮定し税金・信用取引は含みません。
                </small>
              </p>
            </article>
          </section>
          <section>
            <h3>損益分岐点</h3>
            <article>
              <Table
                titles="計画販路加重単価 限界利益/個 週次損益分岐数"
                rows={[
                  [
                    fmt(result?.weightedPrice) + " 万円",
                    fmt(result?.unitMargin) + " 万円",
                    result?.breakEven == null
                      ? "算出不可（販路・限界利益を確認）"
                      : nfmt(result.breakEven) + " 個",
                  ],
                ]}
              />
              <small>
                固定費÷限界利益。計画の卸小売構成・費用が一定という簡易推計。設備投資の回収・累計貢献利益とは別の指標です。
              </small>
              {result?.warnings.map((x) => (
                <p className="warn" key={x}>
                  {x}
                </p>
              ))}
            </article>
          </section>
        </>
      )}
    </div>
  );
}
