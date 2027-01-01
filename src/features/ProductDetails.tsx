import { ProductProfitDetail } from "./ProductProfit";
import { canViewProductProfit } from "./productProfitView";
import { marketFor } from "./marketNavigation";
import { lines } from "../engine/portfolio";
import { isTrade } from "../engine/types";
import { tradeLineReport } from "./tradeReport";
import { CostComparison } from "./TradeAssets";
import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Modal } from "../components/ui";
import { Directory } from "../components/Directory";
import {
  itemAt,
  visibleCatalogue,
  productState,
  type Ref,
} from "../engine/lifecycle";
import { ProfileView } from "./ProductLife";
import { Gauge, Mix, ProductIcon } from "../components/Visual";
import { Table, Rating, useGame, money, RoleBadge } from "../components/ui";
import { materials, inputQty, capacity } from "../engine";
import { productStats, segments, type Product } from "../engine/exchange";
import { carrying } from "../engine/accounting";
import { inventoryVersions } from "../engine/inventoryLots";

type DetailSection = "overview" | "market" | "cost" | "units";

export function InventoryDetails({
  id,
  listing,
  section,
}: {
  id: number;
  listing?: Product;
  section: DetailSection;
}) {
  const { g } = useGame();
  const p = g.items[id];
  const category = p.own
    ? g.items.findIndex((x) => !x.own && x.name === p.category)
    : id;
  const market = g.economy.markets[category];
  const age = listing
    ? listing.age
    : p.launched == null
      ? undefined
      : g.week - p.launched;
  const stats = listing ?? productStats(g, p);
  const ratings: Record<string, number | undefined> =
    listing || !p.mat
      ? {
          設計性能: stats.performance,
          市場評価品質: stats.reliability,
          ブランド力: stats.brand,
          認知度: stats.awareness,
        }
      : { 基準品質: p.q };
  if (!listing) {
    ratings.実在庫品質 = p.qty ? p.quality : undefined;
    ratings.生産時技能 = p.qty ? p.batch : undefined;
  }
  const inputs = materials(p);
  const products = market?.products ?? [];
  const total = products.reduce((s, x) => s + x.sold, 0);
  const rows = listing
    ? listing.ref
      ? products.filter(
          (x) =>
            x.ref?.company === listing.ref?.company &&
            x.ref?.sku === listing.ref?.sku,
        )
      : [listing]
    : products.filter((x) =>
        p.own && x.ref
          ? x.ref.company === (g.controlledId ?? g.companies.length) &&
            x.ref.sku === id
          : x.name === p.name && x.maker.startsWith(g.name + " / "),
      );
  const sold = rows.reduce((n, x) => n + x.sold, 0);
  const units = listing
    ? []
    : g.units.flatMap((u) => {
        const t = u.task;
        if (!t) return [];
        if (isTrade(t))
          return lines(t)
            .filter((r) => r.item === id)
            .map((r) => ({ u, status: tradeLineReport(u, r).status }));
        return (
          t.role === 3
            ? t.list.includes(id)
            : (t.role === 0 && t.name === p.name) || t.item === id
        )
          ? [{ u, status: u.status }]
          : [];
      });
  return (
    <>
      {section === "overview" && (
        <>
          <p>
            <ProductIcon p={p} />
            <b>
              {listing
                ? listing.maker
                : p.own
                  ? g.name + "　v" + (p.version ?? 1)
                  : p.component
                    ? "部品"
                    : p.mat
                      ? "素材"
                      : "仕入品"}
            </b>
            　{p.category ?? p.name}
            {age != null && "　発売から " + age + " 週"}
          </p>
          <h3>
            {listing
              ? "前週の市場評価"
              : p.mat
                ? "品質"
                : "現在の製品ステータス"}
          </h3>
          {(listing?.efficiency != null || (!listing && p.own)) && (
            <p>
              生産数量倍率（基準100%）
              <b>
                {Math.round((listing?.efficiency ?? p.efficiency ?? 1) * 100)}%
              </b>
            </p>
          )}
          {listing?.ref && (
            <p>
              前週供給の版：
              {listing.versionMixed
                ? "複数版"
                : listing.version == null
                  ? "不明"
                  : "v" + listing.version}
              。版不明の設計性能は実品質からの代替値です。
            </p>
          )}
          <small>
            製品ブランドは企業ブランドと製品別評判の合算。認知度は人口比ではなく0〜100点の指標です。
          </small>
          <div className="skills">
            {Object.entries(ratings).map(([label, v]) => (
              <div key={label}>
                {label}（点）　{v != null && <Gauge value={v} />}
                <Rating value={v} />
              </div>
            ))}
          </div>
          {!listing && (
            <>
              <Table
                titles="設計基準単価(万円/個) 平均在庫原価(万円/個) 在庫(個) 帳簿評価額(万円・評価損後)"
                rows={[
                  [
                    money(p.price),
                    p.cost == null ? "—" : money(p.cost),
                    (p.qty ?? 0) + " 個",
                    money(carrying(p)),
                  ],
                ]}
              />
              {!(p.mat && !p.component) && !!p.qty && (
                <details open={p.own || undefined}>
                  <summary>版別在庫の内訳</summary>
                  <Table
                    titles="製造元 版 在庫(個) 設計性能(点) 実品質(点)"
                    rows={inventoryVersions(p).map((row) => [
                      row.ref
                        ? (itemAt(g, row.ref)?.name ?? "製品不明") +
                          " / " +
                          (g.companies[row.ref.company]?.name ??
                            g.homeView?.name ??
                            g.name)
                        : p.own
                          ? g.name
                          : "不明",
                      row.version == null ? "不明" : "v" + row.version,
                      row.qty,
                      row.performance == null ? "—" : row.performance,
                      Math.round(row.quality),
                    ])}
                  />
                  <small>
                    不明は旧セーブ等の版情報なし。在庫評価は品目ごとの移動平均原価を維持。
                  </small>
                </details>
              )}
              <p>
                {p.supplier != null &&
                  "直近仕入先 " + g.companies[p.supplier]?.name}
              </p>
              {p.weekly && (
                <p>
                  前週販売 {p.weekly.sold} 個　売上 {money(p.weekly.revenue)}
                </p>
              )}
            </>
          )}
        </>
      )}
      {section === "market" && (
        <>
          {market && (
            <p>
              前週の{g.items[category].name}
              市場　平均成約単価（万円/個・無成約時は前回値）{" "}
              {money(market.average)}
              　個/週　需要 {market.demand} ／ 供給 {market.supply}
            </p>
          )}
          {!!rows.length && (
            <>
              <h3>
                前週の
                {listing
                  ? "販売実績"
                  : p.own
                    ? "全販路実績（自社・他社店舗）"
                    : "自社店舗実績"}
                　消費者販売数シェア{" "}
                {total ? ((100 * sold) / total).toFixed(1) + "%" : "—"}
              </h3>
              <Table
                titles="販路 版 店頭単価(万円/個) 供給(個) 販売(個) 販路順位"
                rows={rows.map((x) => [
                  x.maker,
                  x.version == null ? "—" : "v" + x.version,
                  money(x.price),
                  x.supply,
                  x.sold,
                  total
                    ? 1 + products.filter((y) => y.sold > x.sold).length + "位"
                    : "—",
                ])}
              />
              {sold > 0 && (
                <Mix
                  parts={segments.map((label, i) => [
                    label,
                    rows.reduce((n, x) => n + x.bySegment[i], 0),
                  ])}
                />
              )}
            </>
          )}
          {!rows.length && <p>前週の販路実績はありません。</p>}
        </>
      )}
      {section === "cost" && (
        <>
          {!listing && <CostComparison key={id} id={id} />}
          {!listing && !!inputs.length && (
            <>
              <h3>必要材料　｜　材料制約のみで生産可能 {capacity(g, p)} 個</h3>
              <Table
                titles="品目 1個あたり 在庫"
                rows={inputs.map((m) => {
                  const qty = inputQty(g, m.id);
                  return [
                    m.name,
                    m.count,
                    <span className={qty < m.count ? "warn" : "enough"}>
                      {qty}
                    </span>,
                  ];
                })}
              />
            </>
          )}
        </>
      )}
      {section === "units" && (
        <>
          <h3>担当ユニット</h3>
          {!units.length && <p>担当ユニットはありません。</p>}
          {units.map(({ u, status }) => (
            <p key={u.name}>
              <RoleBadge role={u.role} />　{u.name}　{status}
            </p>
          ))}
        </>
      )}
    </>
  );
}

function inventoryTabs(id: number, listing?: Product, profitId?: number) {
  return [
    {
      label: "市場・販路",
      content: <InventoryDetails id={id} listing={listing} section="market" />,
    },
    ...(profitId != null
      ? [{ label: "採算", content: <ProductProfitDetail id={profitId} /> }]
      : []),
    ...(!listing
      ? [
          {
            label: "原価・材料",
            content: <InventoryDetails id={id} section="cost" />,
          },
          {
            label: "担当",
            content: <InventoryDetails id={id} section="units" />,
          },
        ]
      : []),
  ];
}

type DetailTab = { label: string; content: ReactNode };

function InventoryView({
  id,
  listing,
  extraTabs,
  profitId,
}: {
  id: number;
  listing?: Product;
  extraTabs: DetailTab[];
  profitId?: number;
}) {
  const [tab, setTab] = useState(0);
  const sections = [
    {
      label: "概要",
      content: (
        <InventoryDetails id={id} listing={listing} section="overview" />
      ),
    },
    ...inventoryTabs(id, listing, profitId),
    ...extraTabs,
  ];
  return (
    <>
      <div className="tabs detailTabs">
        {sections.map(({ label }, i) => (
          <button
            type="button"
            key={label}
            className={tab === i ? "on" : ""}
            onClick={() => setTab(i)}
          >
            {label}
          </button>
        ))}
      </div>
      {sections[tab].content}
    </>
  );
}

export function ProductDetails({
  id,
  listing,
  source,
  close,
  extraTabs = [],
}: {
  id: number;
  listing?: Product;
  source?: Ref;
  close: () => void;
  extraTabs?: DetailTab[];
}) {
  const { g, go } = useGame();
  const root =
    source ??
    listing?.ref ??
    (!listing && g.items[id]?.own
      ? { company: g.controlledId ?? g.companies.length, sku: id }
      : undefined);
  const [other, set] = useState<Ref>();
  const current = other ?? root;
  const product = current ? itemAt(g, current) : g.items[id];
  const market = marketFor(g.items, product);
  const marketLink = market >= 0 && (
    <button
      type="button"
      onClick={() => {
        close();
        go("productMarket", market);
      }}
    >
      {g.items[market].name}の市場分析へ
    </button>
  );
  const self = g.controlledId ?? g.companies.length;
  const localProfitId = current
    ? current.company === self
      ? current.sku
      : undefined
    : !listing
      ? id
      : undefined;
  const profitId =
    localProfitId != null && canViewProductProfit(g, localProfitId)
      ? localProfitId
      : undefined;
  if (!current || !product?.life)
    return (
      <>
        {marketLink}
        <InventoryView
          id={id}
          listing={listing}
          extraTabs={extraTabs}
          profitId={profitId}
        />
      </>
    );
  const own = current.company === (g.controlledId ?? g.companies.length);
  return (
    <>
      {marketLink}
      {other && (
        <button type="button" onClick={() => set(undefined)}>
          元の製品へ戻る
        </button>
      )}
      <ProfileView
        key={current.company + "/" + current.sku}
        source={current}
        select={set}
        close={close}
        extraTabs={
          own && (!listing || other)
            ? inventoryTabs(current.sku, undefined, profitId)
            : !other && listing
              ? inventoryTabs(id, listing, profitId)
              : []
        }
      >
        {own && (!listing || other) && (
          <InventoryDetails id={current.sku} section="overview" />
        )}
        {!other && listing && (
          <InventoryDetails id={id} listing={listing} section="overview" />
        )}
      </ProfileView>
    </>
  );
}

export function ProductLinks({
  company,
  person,
  leave,
}: {
  company?: number;
  person?: number;
  leave?: () => void;
}) {
  const { g } = useGame();
  const [selected, set] = useState<Ref>();
  const refs =
    company != null
      ? visibleCatalogue(g, company)
      : Array.from({ length: g.companies.length + 1 }, (_, i) =>
          visibleCatalogue(g, i),
        )
          .flat()
          .filter((r) =>
            itemAt(g, r)?.life?.events.some((e) => e.people?.includes(person!)),
          );
  if (!refs.length) return null;
  return (
    <>
      <h3>{person != null ? "開発・改良に参加" : "開発製品"}</h3>
      <Directory
        limit={6}
        data={refs}
        own={
          company == null
            ? (r) => r.company === (g.controlledId ?? g.companies.length)
            : undefined
        }
        search={(r) => itemAt(g, r)!.name}
        titles={
          person == null
            ? "製品 カテゴリ 状態"
            : "製品 カテゴリ 直近の参加記録 状態"
        }
        row={(r) => {
          const p = itemAt(g, r)!;
          const event =
            person == null
              ? undefined
              : p.life?.events.findLast((e) => e.people?.includes(person));
          return [
            <button type="button" className="entity" onClick={() => set(r)}>
              {p.name}
            </button>,
            p.category,
            ...(person != null
              ? [
                  event
                    ? (event.week <= 0
                        ? "開始" + (1 - event.week) + "週前"
                        : "通算" + event.week + "週") +
                      "　" +
                      event.text
                    : "—",
                ]
              : []),
            productState(p),
          ];
        }}
      />
      {selected &&
        createPortal(
          <Modal
            title={itemAt(g, selected)!.name + "　製品詳細"}
            close={() => set(undefined)}
          >
            <ProductDetails
              source={selected}
              id={selected.sku}
              close={() => {
                set(undefined);
                leave?.();
              }}
            />
          </Modal>,
          document.body,
        )}
    </>
  );
}
