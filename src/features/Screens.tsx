import { ItemSelect } from "../components/ItemSelect";
import { field } from "../engine/catalog";
import { roleOrder } from "../engine";
import { productTip } from "./advice";
import { Hint } from "./Guide";
import { Contracts } from "./TradeAssets";
import { operatingCost } from "../engine/facilities";
import { gameDate, completedNotice, activityText } from "./display";
import { awareness } from "../engine/publicity";
import { preparing, productState } from "../engine/lifecycle";
import { Investments } from "./Investments";
import { useView } from "../components/navigation";
import { sharePrice } from "../engine/stocks";
import { Office } from "./Office";
import { Units } from "./Units";
import { ProductDetails } from "./ProductDetails";
import { ProductProfitPortfolio } from "./ProductProfit";
import { Overview, important } from "./Overview";
import { Delta, ProductIcon, Mix, Crest } from "../components/Visual";
import { carrying, cashPlan } from "../engine/accounting";
import { Financials, BankEquipment } from "./Financials";
import { useState } from "react";
import { Directory } from "../components/Directory";
import { ProductMarkets } from "./ProductMarkets";
import { Personnel } from "./Personnel";
import {
  Activity,
  Building2,
  ChartNoAxesCombined,
  Landmark,
  Users,
  ArrowRight,
} from "lucide-react";
import { materials, type Item } from "../engine";
import {
  useGame,
  Panel,
  Table,
  Chart,
  Salary,
  money,
  RoleBadge,
  Rating,
  Modal,
} from "../components/ui";
import { offers } from "../engine/partners";
import { OfferComparison } from "./OfferComparison";
import { marketFor, ownMarketIds } from "./marketNavigation";
function Prices({
  data,
  buy,
}: {
  data: ReturnType<typeof offers>;
  buy: boolean;
}) {
  return <OfferComparison rows={data} buy={buy} />;
}
export const bill = (p: Item) =>
  materials(p)
    .map((x) => x.name + " × " + x.count)
    .join("、");
export function Screens({ page }: { page: number }) {
  const { g, open, go } = useGame();
  const [detail, show] = useState<number>();
  const [range, scope] = useView("range", 0);
  const [productView, setProductView] = useView("productView", 0);
  const selected = detail == null ? undefined : g.items[detail];
  const [pane, switchPane] = useView("pane", 0);
  const [partnerItem, setPartnerItem] = useView("partnerItem", 0);
  const [partnerOwn, setPartnerOwn] = useView("partnerOwn", false);
  const [partnerReset, resetPartner] = useState(0);
  const [partnerSide, showPartnerSide] = useView("partnerSide", 0);
  const [economyTab, showEconomyTab] = useView("economyTab", 0);
  const handled = ownMarketIds(g);
  const ownItem = (p: Item) =>
    !!p.own || (p.qty ?? 0) > 0 || handled.has(marketFor(g.items, p));
  const available = (p: Item) => p.life?.salesEnd == null;
  const hasOwn = g.items.some((p) => available(p) && ownItem(p));
  const scopePartner = partnerOwn && hasOwn;
  const partnerEligible = (p: Item) =>
    available(p) && (!scopePartner || ownItem(p));
  const activePartnerItem =
    g.items[partnerItem] && partnerEligible(g.items[partnerItem])
      ? partnerItem
      : g.items.findIndex(partnerEligible);
  const [week, setWeek] = useView<number | undefined>("week", undefined);
  const [bankTab, chooseBankTab] = useView("bankTab", 0);
  const sections = (...names: string[]) => (
    <div className="tabs workspaceTabs">
      {names.map((name, i) => (
        <button
          key={name}
          className={pane === i ? "on" : ""}
          onClick={() => switchPane(i)}
        >
          {name}
        </button>
      ))}
    </div>
  );
  const prior = g.history.at(-2);
  const staff = g.people.filter((p) => p.hired),
    last = g.history.at(-1),
    recent = g.history.slice(-13),
    history = g.history.slice().reverse();
  switch (page) {
    case 0: {
      const metrics = [
        money(g.cash),
        last ? money(last.sales) : "—",
        last ? money(last.net) : "—",
        staff.length + " 名",
        <>
          <Rating value={g.brand} /> / 100
        </>,
      ];
      return (
        <>
          <Office key={g.week} />
          <div className="quarter">
            <Crest name={g.name} />
            <b>{g.name}</b>　{g.economy.listed ? "上場" : "非上場"}
            <aside />Q{1 + Math.floor(((g.week - 1) % 52) / 13)}
            <span>
              {Array.from({ length: 13 }, (_, i) => (
                <i
                  key={i}
                  className={i <= (g.week - 1) % 13 ? "elapsed" : ""}
                />
              ))}
            </span>
            四半期内 第{((g.week - 1) % 13) + 1}週 / 13
          </div>
          <div className="metrics">
            {[Landmark, ChartNoAxesCombined, Activity, Users, Building2].map(
              (Icon, i) => (
                <section key={i}>
                  <small>
                    <Icon />
                    {
                      [
                        "現預金",
                        "前週売上",
                        last && !last.accrual ? "前週収支" : "前週純利益",
                        "従業員",
                        "企業ブランド",
                      ][i]
                    }
                  </small>
                  <h2
                    className={
                      i === 2 && last?.net
                        ? last.net > 0
                          ? "enough"
                          : "warn"
                        : ""
                    }
                  >
                    {i === 2 && last && last.net > 0 ? "+" : ""}
                    {metrics[i]}
                  </h2>
                  <small>
                    {prior && last && (
                      <>
                        <Delta
                          unit="（前週比）"
                          now={
                            [
                              g.cash,
                              last.sales,
                              last.net,
                              staff.length,
                              g.brand,
                            ][i]
                          }
                          prev={
                            [
                              prior.cash,
                              prior?.sales,
                              prior?.accrual ? prior.net : undefined,
                              prior.staff,
                              prior.brand,
                            ][i]
                          }
                        />
                      </>
                    )}
                  </small>
                  {recent.length > 1 && (
                    <Chart
                      compact
                      data={recent.flatMap((r) => {
                        const v = [
                          r.cash,
                          r.sales,
                          r.accrual ? r.net : undefined,
                          r.staff,
                          r.brand,
                        ][i];
                        return v == null ? [] : [v];
                      })}
                    />
                  )}
                </section>
              ),
            )}
          </div>
          {sections("業績・稼働", "組織図")}
          {pane === 0 ? <Overview /> : <Units />}
        </>
      );
    }
    case 1:
      return <Personnel />;
    case 2:
      return (
        <>
          {sections("組織図", "業務一覧")}
          {pane === 0 ? (
            <Units />
          ) : (
            <Panel
              title="仕事の種類"
              action={<button onClick={() => go("hire")}>従業員を雇う</button>}
            >
              <Table
                titles="部門 担当範囲"
                rows={roleOrder.map((i) => [
                  <RoleBadge role={i} />,
                  [
                    "自社製品の開発・改良",
                    "素材・製品の生産",
                    "1社から仕入れ、または1社へ卸売",
                    "複数の商品を扱う1店舗の運営",
                    "新卒・中途採用、ヘッドハンティング",
                    "製品広告・企業広告・IR",
                  ][i],
                ])}
              />
            </Panel>
          )}
        </>
      );
    case 3:
      return (
        <Panel title="製品・在庫">
          <div className="tabs workspaceTabs">
            {["製品・在庫一覧", "製品別採算"].map((label, i) => (
              <button
                key={label}
                type="button"
                className={productView === i ? "on" : ""}
                onClick={() => setProductView(i)}
              >
                {label}
              </button>
            ))}
          </div>
          {productView === 1 ? (
            <ProductProfitPortfolio show={show} />
          ) : (
            <>
              <Portfolio show={show} />
              <Mix
                parts={["素材", "部品", "自社製品", "仕入製品"].map(
                  (label, i) => [
                    label + "（個）",
                    g.items.reduce(
                      (n, p) =>
                        n +
                        ((p.component ? 1 : p.mat ? 0 : p.own ? 2 : 3) === i
                          ? (p.qty ?? 0)
                          : 0),
                      0,
                    ),
                  ],
                )}
              />
              <div className="tabs">
                {["全品目", "自社製品", "生産終了・在庫販売", "販売終了"].map(
                  (label, i) => (
                    <button
                      key={label}
                      className={range === i ? "on" : ""}
                      onClick={() => scope(i)}
                    >
                      {label}
                    </button>
                  ),
                )}
              </div>
              <Directory
                key={range}
                memoryKey={"products" + range}
                include={(p) =>
                  range === 0 ||
                  (!!p.own &&
                    (range === 1 ||
                      (range === 2
                        ? p.life?.productionEnd != null &&
                          p.life.salesEnd == null
                        : p.life?.salesEnd != null)))
                }
                data={g.items}
                own={range === 0 ? ownItem : undefined}
                ownLabel="自社取扱のみ"
                groupBy={field}
                search={(p) => p.name + " " + (p.category ?? "")}
                order={{
                  発売順: (p) => p.launched ?? -Infinity,
                  累計販売順: (p) => p.life?.total[2] ?? -Infinity,
                  在庫順: (p) => p.qty ?? 0,
                  品質順: (p) => p.q,
                }}
                values={(p) => [
                  p.name,
                  p.component
                    ? "部品"
                    : p.mat
                      ? "素材"
                      : p.own
                        ? p.category
                        : "他社製品",
                  p.qty ?? 0,
                  p.weekly?.sold,
                  p.weekly?.revenue,
                  p.price,
                  p.cost || null,
                  carrying(p),
                  p.q,
                  p.qty ? p.quality : null,
                  p.batch,
                  p.mat ? null : awareness(p),
                  p.component || p.own
                    ? materials(p)
                        .map((m) => m.name)
                        .join("・")
                    : p.mat
                      ? money(operatingCost(p))
                      : "仕入のみ",
                ]}
                titles="品目 区分 在庫(個) 前週販売(個) 前週売上(万円) 設計基準単価(万円/個) 平均在庫原価(万円/個) 帳簿評価額(万円・評価損後) 設計性能(点) 実在庫品質(点) 生産時技能(点) 認知度(点) 生産に必要なもの"
                row={(p, i) => [
                  <button className="entity" onClick={() => show(i)}>
                    <ProductIcon p={p} />
                    {p.name}
                  </button>,
                  p.component
                    ? "部品"
                    : p.mat
                      ? "素材"
                      : p.own
                        ? p.category +
                          " v" +
                          p.version +
                          (preparing(p)
                            ? "・" + productState(p)
                            : p.life?.salesEnd != null
                              ? "・販売終了"
                              : p.life?.productionEnd != null
                                ? "・生産終了"
                                : "")
                        : "他社製品",
                  p.qty || 0,
                  p.weekly?.sold ?? "未集計",
                  p.weekly ? money(p.weekly.revenue) : "未集計",
                  money(p.price),
                  p.cost != null ? money(p.cost) : "未確定",
                  money(carrying(p)),
                  <Rating value={p.q} />,
                  <Rating value={p.qty ? p.quality : undefined} />,
                  <Rating value={p.qty ? p.batch : undefined} />,
                  p.mat ? "—" : awareness(p),
                  p.component || p.own
                    ? bill(p)
                    : p.mat
                      ? money(operatingCost(p))
                      : "仕入のみ",
                ]}
              />
            </>
          )}
          {selected && detail != null && (
            <Modal
              title={selected.name + "　品目詳細"}
              close={() => show(undefined)}
            >
              <Hint text={productTip(g, detail)} />
              <ProductDetails
                close={() => show(undefined)}
                id={detail}
                extraTabs={
                  selected.own
                    ? []
                    : [true, false].map((buy) => ({
                        label: buy ? "仕入先" : "卸売先",
                        content: (
                          <>
                            <div className="directory">
                              <button
                                type="button"
                                onClick={() => {
                                  show(undefined);
                                  open({
                                    kind: "pick",
                                    step: {
                                      label: buy ? "仕入" : "売却",
                                      target: detail,
                                      category: detail,
                                      role: buy ? 6 : 2,
                                      buy,
                                      specific: true,
                                      test: (t) =>
                                        t.role === (buy ? 6 : 2) &&
                                        t.item === detail &&
                                        t.buy === buy,
                                    },
                                  });
                                }}
                              >
                                {buy ? "仕入" : "法人向け卸売"}を割当
                              </button>
                            </div>
                            <h3>
                              {buy ? "仕入先" : "法人向け卸売先"}
                              ・参考交渉単価（万円/個）
                            </h3>
                            <Prices buy={buy} data={offers(g, detail, buy)} />
                          </>
                        ),
                      }))
                }
              />
            </Modal>
          )}
        </Panel>
      );
    case 4:
      return (
        <>
          {sections("市場分析", "取引先一覧", "経済・IR", "契約一覧")}
          {pane === 3 && <Contracts />}
          <div className="pane" hidden={pane !== 0}>
            <ProductMarkets advising={pane === 0} />
          </div>
          {pane === 1 && (
            <div className="pane marketPartner">
              <Panel title="品目別の取引先">
                <div className="tabs">
                  <button
                    type="button"
                    aria-pressed={scopePartner}
                    disabled={!hasOwn}
                    className={scopePartner ? "on" : ""}
                    onClick={() => {
                      if (!scopePartner && !ownItem(g.items[activePartnerItem]))
                        setPartnerItem(
                          g.items.findIndex((p) => available(p) && ownItem(p)),
                        );
                      setPartnerOwn(!scopePartner);
                    }}
                  >
                    自社取扱のみ
                  </button>
                  <button
                    type="button"
                    className="filterReset"
                    onClick={() => {
                      setPartnerOwn(false);
                      resetPartner((i) => i + 1);
                    }}
                  >
                    品目絞り込みリセット
                  </button>
                </div>
                <div className="grid marketFilters">
                  <ItemSelect
                    key={String(scopePartner) + ":" + partnerReset}
                    items={g.items}
                    name="partnerItem"
                    label="品目"
                    options={g.items.map((p) =>
                      partnerEligible(p) ? p.name : null,
                    )}
                    value={activePartnerItem}
                    onChange={setPartnerItem}
                  />
                </div>
                <div className="tabs">
                  {["仕入先", "卸売先"].map((name, i) => (
                    <button
                      type="button"
                      key={name}
                      className={partnerSide === i ? "on" : ""}
                      onClick={() => showPartnerSide(i)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
                {activePartnerItem >= 0 && (
                  <>
                    <div className="marketOffer" hidden={partnerSide !== 0}>
                      {g.items[activePartnerItem].own ? (
                        <article>自社生産</article>
                      ) : (
                        <Prices
                          key={"buy" + activePartnerItem}
                          buy
                          data={offers(g, activePartnerItem, true)}
                        />
                      )}
                    </div>
                    <div className="marketOffer" hidden={partnerSide !== 1}>
                      <Prices
                        key={"sell" + activePartnerItem}
                        buy={false}
                        data={offers(g, activePartnerItem, false)}
                      />
                    </div>
                  </>
                )}
                <small>
                  参考単価・数量推計は能力60を基準とし、取引成立を確約しません。
                </small>
              </Panel>
            </div>
          )}
          {pane === 2 && (
            <div className="pane economyWorkspace">
              <div className="tabs">
                {["企業価格係数", "株式概況", "開発・広報", "IR履歴"].map(
                  (name, i) => (
                    <button
                      key={name}
                      className={economyTab === i ? "on" : ""}
                      onClick={() => showEconomyTab(i)}
                    >
                      {name}
                    </button>
                  ),
                )}
              </div>
              {economyTab === 0 && (
                <Panel title="取引先　｜　生成時の企業固有価格係数（固定）">
                  <Directory
                    memoryKey="partners"
                    data={g.companies}
                    search={(c) => c.name}
                    titles="企業名 価格係数(%)"
                    row={(c) => [
                      <>
                        <Crest name={c.name} />
                        {c.name}
                      </>,
                      c.rate + "%",
                    ]}
                  />
                </Panel>
              )}
              {economyTab === 1 && (
                <Panel
                  title={
                    "株式市場　｜　" +
                    (g.economy.listed
                      ? "自社株価（円/株） " +
                        sharePrice(g.economy.exchange!.at(-1)!, g.stock)
                      : "未上場")
                  }
                  action={
                    <button onClick={() => go("market")}>銘柄分析・売買</button>
                  }
                >
                  <article>
                    保有株式の時価　
                    {money(
                      g.economy.exchange!.reduce(
                        (n, x) =>
                          n +
                          x.price *
                            (x.holders[g.controlledId ?? g.companies.length]
                              ?.qty ?? 0),
                        0,
                      ),
                    )}
                    　次回決算 通算{Math.ceil(g.week / 13) * 13}週末
                  </article>
                </Panel>
              )}
              {economyTab === 2 && <Investments />}
              {economyTab === 3 && (
                <Panel title="市場への発信">
                  <Table
                    titles="週 IR"
                    rows={history.flatMap((x) =>
                      x.log
                        .filter(
                          (l) =>
                            l.includes("市場に発信") || l.includes("IR発信「"),
                        )
                        .map((l) => [x.week, l]),
                    )}
                  />
                </Panel>
              )}
            </div>
          )}
        </>
      );
    case 5:
      return (
        <>
          <div className="liquidityPreview">
            <Liquidity
              bank={() => {
                chooseBankTab(0);
                switchPane(1);
              }}
            />
          </div>
          {sections("財務分析", "銀行・設備", "資金繰り", "開発・広報")}
          {pane === 3 && (
            <div className="pane">
              <Investments />
            </div>
          )}
          <div className="pane" hidden={pane !== 0}>
            <Financials />
          </div>
          {pane === 1 && (
            <div className="pane">
              <BankEquipment tab={bankTab} select={chooseBankTab} />
            </div>
          )}
          {pane === 2 && (
            <Panel
              title={
                <span>
                  資金繰り　｜　年俸総額{" "}
                  <Salary weekly={staff.reduce((a, p) => a + p.salary, 0)} />
                </span>
              }
            >
              <Table
                titles="通算週 週次売上高(万円) 給与支払額(万円) 週次利息(万円) 週次純利益(万円) 期末現金(万円)"
                rows={history.map((x) => [
                  x.week,
                  ...[x.sales, x.wages, x.interest].map(money),
                  x.accrual ? money(x.net) : "—",
                  money(x.cash),
                ])}
              />
            </Panel>
          )}
        </>
      );
    default:
      return history.length ? (
        <>
          <select
            aria-label="報告週"
            value={week ?? last?.week}
            onChange={(e) => setWeek(+e.target.value)}
          >
            {history.map((x) => (
              <option key={x.week} value={x.week}>
                {gameDate(x.week)}　売上 {money(x.sales)}
              </option>
            ))}
          </select>
          {[history.find((x) => x.week === week) ?? history[0]].map((x) => (
            <Panel
              key={x.week}
              title={
                gameDate(x.week) +
                "　売上 " +
                money(x.sales) +
                (x.accrual ? "　純利益 " : "　収支 ") +
                money(x.net)
              }
            >
              <article>
                {x.log.filter(important).map((l, i) => (
                  <div
                    className={completedNotice(l) ? "enough" : "warn"}
                    key={i}
                  >
                    {activityText(l)}
                  </div>
                ))}
                {x.log.some((l) => !important(l)) && (
                  <details open={x === last}>
                    <summary>
                      通常業務　{x.log.filter((l) => !important(l)).length} 件
                    </summary>
                    {x.log
                      .filter((l) => !important(l))
                      .map((l, i) => (
                        <div key={i}>{activityText(l)}</div>
                      ))}
                  </details>
                )}
              </article>
            </Panel>
          ))}
        </>
      ) : (
        "次週に進むと報告が届きます。"
      );
  }
}
function Liquidity({ bank }: { bank: () => void }) {
  const { g } = useGame();
  const [notes, showNotes] = useState(false);
  const {
    receivable,
    payable,
    wages,
    interest,
    maintenance,
    research,
    advertising,
    recruiting,
    activities,
    contractIn,
    contractOut,
    creditIn,
    creditOut,
    fixedForecast,
    contractForecast,
    operating,
    spotOut,
    spotCreditOut,
    unquotedItems,
    forecast,
  } = cashPlan(g);
  const waterfall = (
    <div className="waterfall">
      {[
        g.cash,
        receivable,
        -payable,
        -wages,
        -interest - maintenance,
        -activities + contractIn - contractOut - operating - spotOut,
        forecast,
      ].map((v, i) => (
        <div key={i}>
          <small>
            {
              [
                "現預金",
                "売掛回収",
                "買掛支払",
                "給与",
                maintenance ? "利息・維持費" : "利息",
                "計画支出・変動費・契約",
                "見込残高",
              ][i]
            }
          </small>
          <strong className={i === 1 ? "enough" : v < 0 ? "warn" : ""}>
            {i === 1 && v > 0 ? "+" : ""}
            {money(v || 0)}
          </strong>
        </div>
      ))}
    </div>
  );
  return (
    <Panel
      title={
        <span>
          週末の資金見通し（万円）　
          <b className={forecast < 0 ? "warn" : "enough"}>{money(forecast)}</b>
        </span>
      }
      action={
        <div className="liquidityActions">
          <button onClick={() => showNotes(true)}>試算の内訳・前提</button>
          <button onClick={bank}>
            銀行へ <ArrowRight />
          </button>
        </div>
      }
    >
      {waterfall}
      {notes && (
        <Modal
          title="週末の資金見通し・試算の内訳・前提"
          close={() => showNotes(false)}
          size="medium"
        >
          {waterfall}
          <div className="liquidityNotes">
            <small>
              確定分の回収・支払と固定費、割当済み活動の予定支出を反映。契約の即時決済は入金
              {money(contractIn)}・出金{money(contractOut)}
              を全量履行と仮定します。操業費は計画数量を生産した場合の上限目安、スポット仕入は参考見積。
              新たな掛取引は翌週回収{money(creditIn)}・支払
              {money(creditOut + spotCreditOut)}（うちスポット
              {money(spotCreditOut)}
              ）。 スポット販売・店頭売上・税金等は除外。
            </small>
            <small>
              確定支払い後 {money(fixedForecast)}　計画支出内訳： 開発費{" "}
              {money(research)}　広報費・IR {money(advertising)}　採用活動費{" "}
              {money(recruiting)}
            </small>
            <small>
              活動・契約反映後 {money(contractForecast)}　変動費内訳：計画操業費{" "}
              {money(operating)}　スポット即時仕入 {money(spotOut)}
              {unquotedItems > 0 &&
                `（${unquotedItems}品目の必要量に未見積あり）`}
            </small>
          </div>
          {fixedForecast >= 0 && forecast < 0 && (
            <p className="warn">
              確定支払いは可能ですが、計画支出の全額を賄えない見込みです。生産・仕入・活動が休止する可能性があります。
            </p>
          )}
        </Modal>
      )}
    </Panel>
  );
}
function Portfolio({ show }: { show: (id: number) => void }) {
  const { g, go } = useGame();
  const products = g.items.filter((p) => p.own && p.life?.salesEnd == null);
  const lead = products.sort(
    (a, b) =>
      (b.weekly?.sold ?? 0) - (a.weekly?.sold ?? 0) ||
      (b.life?.total[2] ?? 0) - (a.life?.total[2] ?? 0),
  )[0];
  const stock = g.items.reduce((n, p) => n + carrying(p), 0);
  const dev = g.units.filter((u) => u.task?.role === 0 && !u.task.done);
  const rows = lead?.life?.rows.slice(-13) ?? [];
  return (
    <div className="strip">
      <div className="identity">
        {lead ? (
          <>
            <ProductIcon p={lead} />
            <div>
              <small>
                {lead.weekly?.sold ? "前週販売トップ" : "自社製品"}　／　
                {lead.category}
              </small>
              <strong>
                <button
                  className="entity"
                  onClick={() => show(g.items.indexOf(lead))}
                >
                  {lead.name}
                </button>
              </strong>
              累計販売 {lead.life?.total[2] ?? "—"} 個　 在庫 {lead.qty ?? 0} 個
            </div>
          </>
        ) : (
          <div>
            <small>製品開発</small>
            <strong>{dev[0]?.task?.label ?? "販売可能な自社製品なし"}</strong>
            <button onClick={() => go("units")}>ユニット編成へ</button>
          </div>
        )}
      </div>
      {rows.length > 1 && (
        <div>
          <small>
            直近{rows.length}週の販売数　／　最新 {rows.at(-1)![2]} 個
          </small>
          <Chart compact data={rows.map((r) => r[2])} />
        </div>
      )}
      <div>
        <small>販売可能な製品　／　開発進行中のユニット</small>
        <strong>
          {products.length} 品　／　{dev.length} 組
        </strong>
      </div>
      <div>
        <small>帳簿上の在庫評価額</small>
        <strong>{money(stock)}</strong>
      </div>
    </div>
  );
}
