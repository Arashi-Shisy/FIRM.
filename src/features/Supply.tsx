import { tradeLineReport } from "./tradeReport";
import { lines } from "../engine/portfolio";
import { ItemOptions, ItemSelect } from "../components/ItemSelect";
import { tradePoints, isTrade } from "../engine/types";
import { ChainAssets } from "./TradeAssets";
import { useView } from "../components/navigation";
import { UnitLink, CompanyLink } from "./Connections";
import { PersonLink } from "./Personnel";
import { ProductDetails } from "./ProductDetails";
import { RoleIcon, Gauge, ProductIcon } from "../components/Visual";
import { useLayoutEffect, useRef, useState } from "react";
import {
  Boxes,
  Store,
  Building2,
  TrendingUp,
  ChevronRight,
  Plus,
} from "lucide-react";
import { skill, inputQty, materials, capacity, type Task } from "../engine";
import { useGame, Modal, type Step } from "../components/ui";

function Links() {
  const ref = useRef<SVGSVGElement>(null);
  const [lines, setLines] = useState<
    { d: string; start: number; end: number; role: number }[]
  >([]);
  useLayoutEffect(() => {
    const chain = ref.current!.parentElement!;
    const observer = new ResizeObserver(() => {
      const box = chain.getBoundingClientRect();
      const [left, middle, right] = Array.from(
        chain.querySelectorAll(".flow"),
        (f) => Array.from(f.children, (c) => c.getBoundingClientRect()),
      );
      function path(a: DOMRect, b: DOMRect, role: number) {
        const x = a.right - box.left,
          end = b.left - box.left;
        const y1 = a.top - box.top + a.height / 2;
        const y2 = b.top - box.top + b.height / 2;
        const bend = (end - x) * 0.58;
        return {
          start: x,
          end,
          role,
          d: `M${x} ${y1} C${x + bend} ${y1} ${end - bend} ${y2} ${end - 4} ${y2}`,
        };
      }
      setLines([
        ...left.map((a) => path(a, middle[0], 1)),
        ...right.map((b, i) => path(middle[0], b, [2, 3, 5][i])),
      ]);
    });
    observer.observe(chain);
    chain.querySelectorAll("section").forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);
  return (
    <svg ref={ref} aria-hidden="true">
      <defs>
        {lines.map(({ start, end, role }, i) => (
          <linearGradient
            key={i}
            id={"flow-" + i}
            data-role={role}
            gradientUnits="userSpaceOnUse"
            x1={start}
            x2={end}
          >
            <stop stopColor="var(--chart)" />
            <stop offset="1" stopColor="var(--role)" />
          </linearGradient>
        ))}
        <marker
          id="arrow"
          markerWidth="6"
          markerHeight="6"
          refX="5"
          refY="3"
          orient="auto"
        >
          <path d="M0 0 L6 3 L0 6Z" fill="currentColor" />
        </marker>
      </defs>
      <g fill="none">
        {lines.map(({ d }, i) => (
          <g key={i} stroke={`url(#flow-${i})`}>
            <path d={d} strokeWidth="14" opacity=".2" />
            <path d={d} strokeWidth="2" markerEnd="url(#arrow)" />
          </g>
        ))}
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
            <span
              key={u.name + "/" + u.task?.item}
              className={
                "worker " +
                ((report ? report.issue : /不足|なし/.test(u.status || ""))
                  ? "blocked"
                  : "")
              }
            >
              <UnitLink index={index} />
              <span>
                {isTrade(u.task) ? (
                  <>
                    主力 <CompanyLink id={u.task.company} />
                    {u.task.backups?.map((id, i) => (
                      <span key={id}>
                        {" "}
                        補完{i + 1} <CompanyLink id={id} />
                      </span>
                    ))}
                  </>
                ) : (
                  u.ids.length > 0 && <PersonLink id={u.ids[0]} />
                )}
              </span>
              <small style={{ gridColumn: "1/-1" }}>
                {u.task?.label}　{u.ids.length}名
                {isTrade(u.task) &&
                  ` ・ 週次上限${u.task.count}個/週 ・ 品目${report?.points ?? 0}pt ・ 管理 前週${u.managed ?? 0}pt / 週${tradePoints(skill(g, g.units[index]))}pt`}
              </small>
              <small>
                {u.task?.role === 0 && <Gauge value={u.task.progress ?? 0} />}
                {report?.status ?? u.status}
                {isTrade(u.task) &&
                  u.trades?.map((r) => (
                    <span key={r.company + "-" + !!r.contract}>
                      　{g.companies[r.company]?.name}（
                      {r.contract ? "契約" : "スポット"}）{r.count}個・
                      {r.amount}
                      万円 {r.reason}
                    </span>
                  ))}
              </small>
            </span>
          );
        })}
      </>
    );
  }
  const raw = materials(cat).map(({ id, name, count }) => {
    const qty = inputQty(g, id);
    return (
      <section key={id}>
        <h3>
          <ProductIcon p={items[id]} />
          <button className="entity" onClick={() => show(id)}>
            {name}
          </button>{" "}
          × {count}
          <aside />
          <Gauge value={qty} max={count} />
          <span className={qty < count ? "warn" : "enough"}>
            在庫 {qty}
            {qty < count ? "・不足 " + (count - qty) : ""}
          </span>
        </h3>
        <ChainAssets id={id} />
        {items[id].component && (
          <article>
            内製に必要な素材
            {materials(items[id]).map((m) => (
              <div key={m.id}>
                <b>
                  {m.name} × {m.count}　
                </b>
                在庫 {items[m.id].qty ?? 0}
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
              </div>
            ))}
          </article>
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
      <ChainAssets id={target} />
      {crew("開発・改良", 0, dev)}
      {crew("製品生産", 1, (t) => t.role === 1 && matches(t.item))}
      <article>
        材料だけで作れる数量
        <h2>
          {cat.mat && !cat.component ? "材料不要" : capacity(g, cat) + "個"}
        </h2>
        <small>設備・人員・週産上限・他製品の消費を除く</small>
      </article>
      {items.map(
        (p, i) =>
          matches(i) && (
            <div className="crew" key={i}>
              <button className="entity" onClick={() => show(i)}>
                {p.name}
              </button>
              {p.own ? "" : "（他社）"} <b>在庫 {p.qty || 0}</b>
            </div>
          ),
      )}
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
        <ChainAssets />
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
      <section className="filters">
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
      <div className="hint">
        <ProductIcon p={items[target]} />
        <b>{items[target].name}</b>　
        {cat.mat && !cat.component
          ? "材料不要"
          : "材料のみで " + capacity(g, cat) + "個"}{" "}
        <aside />
        {materials(cat)
          .filter((m) => inputQty(g, m.id) < m.count)
          .map((m) => (
            <button
              className="warn"
              key={m.id}
              onClick={() =>
                open({
                  kind: "pick",
                  step: {
                    target: m.id,
                    category,
                    specific: false,
                    role: 6,
                    buy: true,
                    label: "仕入先",
                    test: (t) => isTrade(t) && t.buy && t.item === m.id,
                  },
                })
              }
            >
              {m.name} 不足　仕入先
            </button>
          ))}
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
      <div className="chain">
        <Links />
        {[raw, production, sales].map((node, i) => (
          <div className="stage" key={i} data-active={i === stage}>
            <h3>
              <span className="stageNumber">0{i + 1}</span>
              {["材料調達 / 1個分", "製品化・在庫", "販売・広報"][i]}
            </h3>
            <div className="flow">{node}</div>
          </div>
        ))}
      </div>
      <p>
        工程をクリックしてユニットを選択・解除できます。材料在庫と調達担当は全製品で共有します。
      </p>
    </>
  );
}
