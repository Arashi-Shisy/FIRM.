import { retailReport } from "./retailReport";
import { productionPlan } from "../engine/planning";
import { tradeLineReport } from "./tradeReport";
import { lines } from "../engine/portfolio";
import { ItemOptions, ItemSelect } from "../components/ItemSelect";
import { tradePoints, isTrade } from "../engine/types";
import { ChainAssets, CostComparison } from "./TradeAssets";
import { SupplyInventoryMetrics } from "./SupplyInventoryMetrics";
import { useView } from "../components/navigation";
import { UnitLink } from "./Connections";
import { SupplyTradeRows } from "./SupplyTradeRows";
import { PersonLink } from "./Personnel";
import { ProductDetails } from "./ProductDetails";
import { RoleIcon, Gauge, ProductIcon } from "../components/Visual";
import { useRef, useState, type ReactNode } from "react";
import { SupplyConnections } from "./SupplyConnections";
import {
  Boxes,
  Store,
  Building2,
  TrendingUp,
  ChevronRight,
  ChevronDown,
  Plus,
} from "lucide-react";
import { skill, inputQty, materials, capacity, type Task } from "../engine";
import { useGame, Modal, Table, type Step } from "../components/ui";

function StageArrow() {
  return (
    <svg className="stageArrow" viewBox="0 0 24 12" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M1 6H22M17 1L22 6L17 11" />
      </g>
    </svg>
  );
}
export function Supply({
  selection,
  set,
}: {
  selection: [number, number];
  set: (s: [number, number]) => void;
}) {
  const [stage, selectStage] = useView("stage", 0);
  const [expanded, setExpanded] = useView<Record<string, boolean>>(
    "chainExpanded",
    {},
  );
  const board = useRef<HTMLDivElement>(null);
  const [detail, show] = useState<number>();
  const [costDetail, setCostDetail] = useState<number>();
  const { g, go, open } = useGame();
  const [category, product] = selection,
    items = g.items,
    cat = items[category],
    specific = product >= 0,
    target = specific ? product : category;
  const matches = (id?: number) =>
    id != null &&
    (specific
      ? id === product
      : id === category || items[id]?.category === cat.name);
  const bom = materials(items[target]);
  const plan = productionPlan(g);
  const ownProducts = items.filter((p, i) => p.own && matches(i));
  const ownStock = ownProducts.reduce((sum, p) => sum + (p.qty ?? 0), 0);
  const lastMade = ownProducts.reduce(
    (sum, p) => sum + (p.weekly?.made ?? 0),
    0,
  );
  const lastSold = ownProducts.reduce(
    (sum, p) => sum + (p.weekly?.sold ?? 0),
    0,
  );
  const shortage = bom.filter((m) => inputQty(g, m.id) < m.count);
  const gapOf = (id: number) =>
    Math.max(
      0,
      (plan.needs.get(id) ?? 0) -
        inputQty(g, id) -
        (plan.buys.get(id) ?? 0) -
        (plan.planned.get(id) ?? 0) -
        (plan.orders.get(id) ?? 0),
    );
  const keyFor = (id: string) => `${target}:${id}`;
  const isOpen = (id: string) => expanded[keyFor(id)] ?? false;
  const nodeIds = [
    ...bom.map((m) => `material-${m.id}`),
    "product",
    "wholesale",
    "retail",
    "publicity",
  ];
  function setAll(value: boolean) {
    setExpanded((prev) => ({
      ...prev,
      ...Object.fromEntries(nodeIds.map((id) => [keyFor(id), value])),
    }));
  }
  function disclosure(id: string, label: string) {
    return (
      <button
        type="button"
        className="chainNodeToggle chainItemToggle"
        aria-expanded={isOpen(id)}
        aria-label={`${label}の詳細`}
        title={isOpen(id) ? "折り畳む" : "展開する"}
        onClick={() =>
          setExpanded((prev) => ({ ...prev, [keyFor(id)]: !isOpen(id) }))
        }
      >
        <ChevronDown />
      </button>
    );
  }
  function node(
    id: string,
    kind: string,
    tone: string,
    head: ReactNode,
    body: ReactNode,
    className = "",
  ) {
    return (
      <section
        key={id}
        className={`chainNode ${className}`}
        data-chain-node={id}
        data-chain-kind={kind}
        data-chain-tone={tone}
        data-expanded={isOpen(id)}
      >
        {head}
        {body}
      </section>
    );
  }
  function crew(
    label: string,
    role: Step["role"],
    test: Step["test"],
    preset: Partial<Step> = {},
  ) {
    const step: Step = {
      label,
      role,
      test,
      target,
      category,
      specific,
      ...preset,
    };
    const units = g.units.flatMap((u, index) => {
      const tasks = isTrade(u.task)
        ? lines(u.task).filter(test)
        : u.task && test(u.task)
          ? [u.task]
          : [];
      if (!tasks.length) return [];
      const reports = tasks.map((task) => {
        const result = isTrade(task) ? tradeLineReport(u, task) : undefined;
        return {
          task,
          result,
          status: result?.status ?? u.status ?? "未稼働",
          issue: result?.issue ?? /不足|なし/.test(u.status ?? ""),
        };
      });
      return [{ u, index, reports, issue: reports.some((r) => r.issue) }];
    });
    const trade = role === 2 || role === 6;
    const tradeReports = units.flatMap(({ reports }) =>
      reports.flatMap((r) => (r.result ? [r.result] : [])),
    );
    const hasRecords = tradeReports.some((r) => r.records.length);
    const quantity = tradeReports.reduce((sum, r) => sum + r.qty, 0);
    const amount = tradeReports.reduce((sum, r) => sum + r.amount, 0);
    const storeReports =
      role === 3
        ? units.map(({ u }) => retailReport(g, u, category, target, specific))
        : [];
    const allStoreRecords =
      storeReports.length > 0 && storeReports.every((r) => r.selected != null);
    const storeQty = storeReports.reduce(
      (sum, r) => sum + (r.selected?.qty ?? 0),
      0,
    );
    const storeAmount = storeReports.reduce(
      (sum, r) => sum + (r.selected?.amount ?? 0),
      0,
    );
    const displayRetail = (qty: number, amount: number) =>
      `前週販売 ${qty.toLocaleString("ja-JP")}個 / ${amount.toLocaleString("ja-JP")}万円`;
    const issues = units.filter((u) => u.issue).length;
    return (
      <div className="chainCrew">
        <button
          className="crew pick"
          data-role={role}
          data-item={step.target}
          onClick={() => open({ kind: "pick", step })}
        >
          <span>
            <RoleIcon role={role} />
            {label}
          </span>
          <span className="pickAction">
            {units.length ? (
              <>
                担当 {units.length}
                <ChevronRight />
              </>
            ) : (
              <>
                選択
                <Plus />
              </>
            )}
          </span>
        </button>
        {units.length > 0 && (
          <div className="chainCrewMini">
            <span>
              {trade
                ? hasRecords
                  ? `前週 ${quantity.toLocaleString("ja-JP")}個 / ${amount.toLocaleString("ja-JP")}万円`
                  : "前週取引記録なし"
                : role === 3
                  ? allStoreRecords
                    ? displayRetail(storeQty, storeAmount)
                    : "前週販売 — / —"
                  : units[0].u.name +
                    (units.length > 1 ? ` 他${units.length - 1}` : "")}
            </span>
            <small className={issues ? "warn" : ""}>
              {issues
                ? `要確認 ${issues}`
                : trade
                  ? ""
                  : role === 3
                    ? units[0].u.name +
                      (units.length > 1 ? ` 他${units.length - 1}` : "")
                    : units[0].reports[0].status}
            </small>
          </div>
        )}
        {units.map(({ u, index, reports, issue }, storeIndex) => (
          <div
            key={index}
            className={"worker chainWorker " + (issue ? "blocked" : "")}
          >
            <div className="chainWorkerTop">
              <UnitLink index={index} />
              <small>{u.ids.length}名</small>
              {!trade && u.ids.length > 0 && <PersonLink id={u.ids[0]} />}
            </div>
            {u.task?.role === 3 && u.task.name !== u.name && (
              <small className="chainWorkerItem">店舗：{u.task.name}</small>
            )}
            {reports.map(({ task, result, status }) => (
              <div className="chainWorkerLine" key={task.item ?? task.role}>
                {isTrade(task) &&
                  (reports.length > 1 || task.item !== step.target) && (
                    <small className="chainWorkerItem">
                      {items[task.item]?.name}
                    </small>
                  )}
                <div className="chainWorkerResult">
                  {task.role === 0 && <Gauge value={task.progress ?? 0} />}
                  <span title={role === 3 ? "対象品目の前週販売" : status}>
                    {role === 3
                      ? storeReports[storeIndex].selected
                        ? displayRetail(
                            storeReports[storeIndex].selected!.qty,
                            storeReports[storeIndex].selected!.amount,
                          )
                        : "前週販売 — / —"
                      : status}
                  </span>
                </div>
                {role === 3 && (
                  <small className="chainWorkerItem">
                    店舗全体の前週売上{" "}
                    {storeReports[storeIndex].total
                      ? storeReports[storeIndex].total!.amount.toLocaleString(
                          "ja-JP",
                        ) + "万円"
                      : "—"}
                    {issue ? "・" + status : ""}
                  </small>
                )}
                {isTrade(task) && (
                  <>
                    <SupplyTradeRows unit={u} task={task} />
                    <details className="chainBreakdown chainTradeSettings">
                      <summary>取引条件・管理枠</summary>
                      <div className="chainTradeSettingGrid">
                        <span>週次上限</span>
                        <b>{task.count}個</b>
                        <span>品目管理</span>
                        <b>品目{result?.points ?? 0}pt</b>
                        <span>全品目使用／上限</span>
                        <b>
                          {u.managed ?? 0}/{tradePoints(skill(g, u))}pt
                        </b>
                        {task.priceLimit != null && (
                          <>
                            <span>{task.buy ? "仕入上限" : "販売下限"}</span>
                            <b>{task.priceLimit}万円/個</b>
                          </>
                        )}
                        {task.buy && task.safety != null && (
                          <>
                            <span>目標在庫</span>
                            <b>
                              {task.safety === "auto"
                                ? "自動"
                                : task.safety + "個"}
                            </b>
                          </>
                        )}
                      </div>
                    </details>
                  </>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
    );
  }
  const raw = bom.map(({ id, name, count }) => {
    const qty = inputQty(g, id);
    const key = `material-${id}`;
    return node(
      key,
      "material",
      qty < count || gapOf(id) > 0 ? "risk" : "normal",
      <h3 className="chainMaterialHead">
        <ProductIcon p={items[id]} />
        <button className="entity" title={name} onClick={() => show(id)}>
          {name}
        </button>
        <small>×{count}</small>
        <aside />
        {disclosure(key, name)}
      </h3>,
      <>
        <SupplyInventoryMetrics g={g} plan={plan} id={id} risk={qty < count} />
        <div className="chainFactRow">
          <span>
            全社計画必要 <b>{plan.needs.get(id) ?? 0}個</b>
          </span>
          <span className={gapOf(id) ? "warn" : ""}>
            計画上の残不足（目安） <b>{gapOf(id)}個</b>
          </span>
        </div>
        <div className="chainCrewList">
          {!items[id].mat ? (
            <article>
              自社製品も使用可{" "}
              <button onClick={() => set([id, -1])}>{name}の工程へ</button>
            </article>
          ) : (
            crew("内製 / 生産", 1, (t) => t.role === 1 && t.item === id, {
              target: id,
            })
          )}
          {crew("仕入 / 調達", 6, (t) => isTrade(t) && t.item === id && t.buy, {
            target: id,
            buy: true,
          })}
        </div>
        <div className="chainExpandable">
          <button
            className="chainCostLink"
            type="button"
            onClick={() => setCostDetail(id)}
          >
            内製／外製比較 <ChevronRight />
          </button>
          <details className="chainBreakdown">
            <summary>設備・在庫計画</summary>
            <ChainAssets id={id} />
          </details>
          {items[id].component && (
            <details className="chainBreakdown">
              <summary>
                内製に必要な素材（{materials(items[id]).length}品目）
              </summary>
              {materials(items[id]).map((m) => (
                <article key={m.id}>
                  <b>
                    {m.name} ×{m.count}
                  </b>
                  　在庫 {inputQty(g, m.id)}個
                  {crew(
                    "内製 / 生産",
                    1,
                    (t) => t.role === 1 && t.item === m.id,
                    { target: m.id },
                  )}
                  {crew(
                    "仕入 / 調達",
                    6,
                    (t) => isTrade(t) && t.buy && t.item === m.id,
                    { target: m.id, buy: true },
                  )}
                </article>
              ))}
            </details>
          )}
        </div>
      </>,
    );
  });
  const dev = (t: Task) =>
    t.role === 0 &&
    (matches(t.item) ||
      (specific && t.item === category && t.name === items[target].name));
  const production = node(
    "product",
    "product",
    "normal",
    <h3 className="chainMaterialHead">
      <Boxes />
      <button
        className="entity"
        onClick={() => show(target)}
        title={items[target].name}
      >
        {items[target].name}
      </button>
      <aside />
      {disclosure("product", items[target].name)}
    </h3>,
    <>
      <SupplyInventoryMetrics g={g} plan={plan} id={target} />
      <div className="chainFactRow chainLastWeek">
        <span>
          自社製品 前週生産 <b>{lastMade}個</b>
        </span>
        <span>
          前週販売 <b>{lastSold}個</b>
        </span>
      </div>
      {!specific && (
        <div className="chainSkuLinks">
          <small>自社製品 {ownProducts.length}品目</small>
          {items
            .flatMap((p, i) =>
              p.own && matches(i)
                ? [
                    <button
                      className="entity"
                      key={i}
                      title={p.name}
                      onClick={() => show(i)}
                    >
                      {p.name}
                    </button>,
                  ]
                : [],
            )
            .slice(0, 3)}
          {ownProducts.length > 3 && (
            <button
              className="entity"
              type="button"
              onClick={() =>
                setExpanded((prev) => ({ ...prev, [keyFor("product")]: true }))
              }
            >
              他{ownProducts.length - 3}品目
            </button>
          )}
        </div>
      )}
      <div className="chainFactRow">
        <span>設備配分 / 生産能力</span>
        <b>
          {[...plan.points].reduce(
            (n, [u, pt]) => n + (matches(u.task?.item) ? pt : 0),
            0,
          )}
          pt/週 ・{" "}
          {[...plan.capacity].reduce(
            (n, [id, q]) => n + (matches(id) ? q : 0),
            0,
          )}
          個/週
        </b>
      </div>
      <div className="chainFactRow">
        <span>材料のみの生産可能数</span>
        <b className={shortage.length ? "warn" : ""}>
          {bom.length ? capacity(g, items[target]) + "個" : "材料不要"}
        </b>
      </div>
      <small className="chainNote">
        設備・人員・週産上限・他製品の消費を除く
      </small>
      <div className="chainCrewList">
        {crew("開発・改良", 0, dev)}
        {crew("製品生産", 1, (t) => t.role === 1 && matches(t.item))}
        {!specific &&
          crew(
            "完成品仕入 / 調達",
            6,
            (t) => isTrade(t) && t.buy && t.item === category,
            { buy: true },
          )}
      </div>
      <div className="chainExpandable">
        {!specific && (
          <Table
            titles="製品 在庫(個) 前週生産(個) 前週販売(個)"
            rows={items.flatMap((p, i) =>
              matches(i)
                ? [
                    [
                      <button className="entity" onClick={() => show(i)}>
                        {p.name}
                        {!p.own ? "（仕入品）" : ""}
                      </button>,
                      p.qty ?? 0,
                      p.weekly?.made ?? "—",
                      p.weekly?.sold ?? "—",
                    ],
                  ]
                : [],
            )}
          />
        )}
        <button
          className="chainCostLink"
          type="button"
          onClick={() => setCostDetail(target)}
        >
          内製／外製比較 <ChevronRight />
        </button>
        <details className="chainBreakdown">
          <summary>設備・取引計画</summary>
          <ChainAssets id={target} />
        </details>
      </div>
    </>,
    "focus",
  );
  const wholesale = (t: Task) => isTrade(t) && !t.buy && matches(t.item);
  const retail = (t: Task) => t.role === 3 && t.list.some(matches);
  const assigned = (test: (t: Task) => boolean) =>
    g.units.some((u) =>
      isTrade(u.task) ? lines(u.task).some(test) : !!u.task && test(u.task),
    );
  const sales = (
    <>
      {node(
        "wholesale",
        "channel",
        assigned(wholesale) ? "sales" : "idle",
        <h3>
          <Building2 />
          法人向け卸売
          <aside />
          {disclosure("wholesale", "法人向け卸売")}
        </h3>,
        <div className="chainCrewList">
          {crew("法人向け卸売 / 営業", 2, wholesale, { buy: false })}
        </div>,
      )}
      {node(
        "retail",
        "channel",
        assigned(retail) ? "retail" : "idle",
        <h3>
          <Store />
          消費者向け店頭販売
          <aside />
          {disclosure("retail", "消費者向け店頭販売")}
        </h3>,
        <>
          <div className="chainCrewList">{crew("店舗 / 小売", 3, retail)}</div>
          <div className="chainExpandable">
            <details className="chainBreakdown">
              <summary>店舗設備・取引詳細</summary>
              <ChainAssets />
            </details>
          </div>
          <div className="chainMarketEnd">
            <Store /> 消費者市場 <ChevronRight />
          </div>
        </>,
      )}
      {node(
        "publicity",
        "support",
        "support",
        <h3>
          <TrendingUp />
          販売促進
          <aside />
          {disclosure("publicity", "販売促進")}
        </h3>,
        <div className="chainCrewList">
          {crew(
            "製品広告 / 広報",
            5,
            (t) => t.role === 5 && t.mode === 0 && matches(t.item),
          )}
          {crew(
            "企業広告・IR（共通）",
            5,
            (t) => t.role === 5 && t.mode !== 0,
            { shared: true },
          )}
        </div>,
      )}
    </>
  );
  return (
    <>
      {detail != null && (
        <Modal
          title={items[detail].name + "　製品詳細"}
          close={() => show(undefined)}
        >
          <ProductDetails close={() => show(undefined)} id={detail} />
        </Modal>
      )}
      {costDetail != null && (
        <Modal
          title={items[costDetail].name + "　内製／外製比較"}
          close={() => setCostDetail(undefined)}
        >
          <CostComparison key={costDetail} id={costDetail} compact />
        </Modal>
      )}
      <div className="chainWorkspace">
        <section className="filters chainFilters">
          <ItemSelect
            items={items}
            label="製品カテゴリ"
            name="chainCategory"
            options={items.map((p) => (p.own || p.mat ? null : p.name))}
            value={category}
            onChange={(i) => set([i, -1])}
          />
          <label>
            自社製品
            <select
              name="chainProduct"
              value={product}
              onChange={(e) => {
                const i = +e.target.value;
                set([
                  i < 0
                    ? category
                    : items.findIndex(
                        (p) => !p.own && p.name === items[i].category,
                      ),
                  i,
                ]);
              }}
            >
              <option value={-1}>カテゴリ全体</option>
              <ItemOptions
                items={items}
                options={items.map((p) =>
                  p.own ? p.name + " / " + p.category : null,
                )}
              />
            </select>
          </label>
          <button type="button" onClick={() => go("productMarket", category)}>
            市場分析へ
          </button>
          <button onClick={() => go("contracts")}>契約一覧</button>
          <button onClick={() => go("units")}>
            <Boxes />
            組織へ
          </button>
        </section>
        <div className="chainSummary">
          <div>
            <small>対象</small>
            <b>{items[target].name}</b>
          </div>
          <div>
            <small>自社製品在庫（個）</small>
            <b>{ownStock}</b>
          </div>
          <div>
            <small>仕入完成品在庫（個）</small>
            <b>{specific ? "—" : (cat.qty ?? 0)}</b>
          </div>
          <div>
            <small>前週生産／販売（個）</small>
            <b>
              {lastMade} / {lastSold}
            </b>
          </div>
          <div>
            <small>1個分の材料不足</small>
            <b className={shortage.length ? "warn" : "enough"}>
              {shortage.length
                ? shortage.map((m) => m.name).join("・")
                : "なし"}
            </b>
          </div>
        </div>
        <div className="tabs stageTabs">
          {["調達", "製品化・在庫", "販売・広報"].map((t, i) => (
            <button
              key={t}
              className={stage === i ? "on" : ""}
              onClick={() => selectStage(i)}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="chainBoardActions">
          <small>
            接続線は工程関係（数量・輸送実績ではありません）・点線は未割当／広報
          </small>
          <aside />
          <button type="button" onClick={() => setAll(true)}>
            全展開
          </button>
          <button type="button" onClick={() => setAll(false)}>
            全折り畳み
          </button>
        </div>
        <div className="chain chainBoard" ref={board}>
          <SupplyConnections
            board={board}
            revision={JSON.stringify([
              target,
              expanded,
              g.week,
              g.units.length,
              stage,
              assigned(wholesale),
              assigned(retail),
              bom.map((m) => [
                m.id,
                inputQty(g, m.id) < m.count,
                gapOf(m.id) > 0,
              ]),
            ])}
          />
          {[
            raw.length ? (
              raw
            ) : (
              <section>
                <p>必要材料なし</p>
              </section>
            ),
            production,
            sales,
          ].map((node, i) => (
            <div className="stage chainStage" key={i} data-active={i === stage}>
              <h3>
                <span className="stageNumber">0{i + 1}</span>
                {["材料調達", "製品化・在庫", "販売・広報"][i]}
                {i < 2 && <StageArrow />}
              </h3>
              <div className="flow chainFlow">
                <div className="chainNodeStack">{node}</div>
              </div>
            </div>
          ))}
        </div>
        <small className="chainFooter">
          工程をクリックしてユニットを選択・編集。材料在庫と調達担当は全製品で共有します。
        </small>
      </div>
    </>
  );
}
