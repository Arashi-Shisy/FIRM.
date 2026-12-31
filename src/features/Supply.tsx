import { productionPlan } from "../engine/planning";
import { tradeLineReport } from "./tradeReport";
import { lines } from "../engine/portfolio";
import { ItemOptions, ItemSelect } from "../components/ItemSelect";
import { tradePoints, isTrade } from "../engine/types";
import { ChainAssets, CostComparison } from "./TradeAssets";
import { useView } from "../components/navigation";
import { UnitLink, CompanyLink } from "./Connections";
import { PersonLink } from "./Personnel";
import { ProductDetails } from "./ProductDetails";
import { RoleIcon, Gauge, ProductIcon } from "../components/Visual";
import { useState } from "react";
import {
  Boxes,
  Store,
  Building2,
  TrendingUp,
  ChevronRight,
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
    const units = g.units.flatMap((unit, index) => {
      if (!isTrade(unit.task))
        return unit.task && test(unit.task) ? [{ u: unit, index }] : [];
      return lines(unit.task)
        .filter(test)
        .map((task) => ({
          index,
          u: {
            ...unit,
            task,
            trades: unit.trades?.filter(
              (r) => (r.item ?? unit.task?.item) === task.item,
            ),
          },
        }));
    });
    return (
      <>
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
        {units.map(({ u, index }) => {
          const report = isTrade(u.task)
            ? tradeLineReport(g.units[index], u.task)
            : undefined;
          return (
            <div
              key={u.name + "/" + u.task?.item}
              className={
                "worker chainWorker " +
                ((report ? report.issue : /不足|なし/.test(u.status || ""))
                  ? "blocked"
                  : "")
              }
            >
              <div className="chainWorkerTop">
                <UnitLink index={index} />
                <small>{u.ids.length}名</small>
                {isTrade(u.task) ? (
                  <CompanyLink id={u.task.company} />
                ) : (
                  u.ids.length > 0 && <PersonLink id={u.ids[0]} />
                )}
              </div>
              <div className="chainWorkerResult">
                {u.task?.role === 0 && <Gauge value={u.task.progress ?? 0} />}
                <span title={report?.status ?? u.status}>
                  {report?.status ?? u.status ?? "未稼働"}
                </span>
                {isTrade(u.task) && (
                  <small>
                    {report?.points ?? 0}/
                    {tradePoints(skill(g, g.units[index]))}pt
                  </small>
                )}
              </div>
              {isTrade(u.task) && (
                <details className="chainBreakdown">
                  <summary>取引条件・実績</summary>
                  <small>
                    週次上限 {u.task.count}個 ・ 品目{report?.points ?? 0}pt ・
                    全品目使用{u.managed ?? 0}pt
                  </small>
                  {u.task.backups?.map((id, i) => (
                    <div key={id}>
                      補完{i + 1} <CompanyLink id={id} />
                    </div>
                  ))}
                  {u.trades?.map((r, i) => (
                    <div key={r.company + "-" + !!r.contract + "-" + i}>
                      <CompanyLink id={r.company} />{" "}
                      {r.contract ? "契約" : "スポット"} {r.count}個・{r.amount}
                      万円 {r.reason}
                    </div>
                  ))}
                </details>
              )}
            </div>
          );
        })}
      </>
    );
  }
  const raw = bom.map(({ id, name, count }) => {
    const qty = inputQty(g, id);
    return (
      <section key={id}>
        <h3 className="chainMaterialHead">
          <ProductIcon p={items[id]} />
          <button className="entity" onClick={() => show(id)}>
            {name}
          </button>
          <small>×{count}</small>
          <aside />
          <b className={qty < count ? "warn" : "enough"}>在庫 {qty}個</b>
        </h3>
        <div className="chainFactRow">
          <span>
            全社計画必要 <b>{plan.needs.get(id) ?? 0}個</b>
          </span>
          <span className={gapOf(id) ? "warn" : ""}>
            計画上の残不足（目安） <b>{gapOf(id)}個</b>
          </span>
        </div>
        <button
          className="chainCostLink"
          type="button"
          onClick={() => setCostDetail(id)}
        >
          内製／外製比較 <ChevronRight />
        </button>
        <details className="chainBreakdown">
          <summary>設備・在庫計画・内製／外製比較</summary>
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
      </section>
    );
  });
  const dev = (t: Task) =>
    t.role === 0 &&
    (matches(t.item) ||
      (specific && t.item === category && t.name === items[target].name));
  const production = (
    <section className="focus">
      <h3>
        <Boxes />
        {items[target].name}
      </h3>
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
      <div className="chainFactRow">
        <span>材料のみの生産可能数</span>
        <b>{bom.length ? capacity(g, items[target]) + "個" : "材料不要"}</b>
      </div>
      <small className="chainNote">
        設備・人員・週産上限・他製品の消費を除く
      </small>
      <button
        className="chainCostLink"
        type="button"
        onClick={() => setCostDetail(target)}
      >
        内製／外製比較 <ChevronRight />
      </button>
      <details className="chainBreakdown">
        <summary>設備・取引計画・内製／外製比較</summary>
        <ChainAssets id={target} />
      </details>
      {crew("開発・改良", 0, dev)}
      {crew("製品生産", 1, (t) => t.role === 1 && matches(t.item))}
      {!specific &&
        crew(
          "完成品仕入 / 調達",
          6,
          (t) => isTrade(t) && t.buy && t.item === category,
          { buy: true },
        )}
    </section>
  );
  const sales = (
    <>
      <section>
        <h3>
          <Building2 />
          法人向け卸売
        </h3>
        {crew(
          "法人向け卸売 / 営業",
          2,
          (t) => isTrade(t) && !t.buy && matches(t.item),
          { buy: false },
        )}
      </section>
      <section>
        <h3>
          <Store />
          消費者向け店頭販売
        </h3>
        <details className="chainBreakdown">
          <summary>店舗設備・取引詳細</summary>
          <ChainAssets />
        </details>
        {crew("店舗 / 小売", 3, (t) => t.role === 3 && t.list.some(matches))}
      </section>
      <section>
        <h3>
          <TrendingUp />
          販売促進
        </h3>
        {crew(
          "製品広告 / 広報",
          5,
          (t) => t.role === 5 && t.mode === 0 && matches(t.item),
        )}
        {crew("企業広告・IR（共通）", 5, (t) => t.role === 5 && t.mode !== 0, {
          shared: true,
        })}
      </section>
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
        <div className="chain chainBoard">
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
              <div className="flow chainFlow">{node}</div>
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
