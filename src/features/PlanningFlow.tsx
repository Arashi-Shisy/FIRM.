import { useRef, type ReactNode } from "react";
import { Table } from "../components/ui";
import { ProductIcon, RoleIcon } from "../components/Visual";
import { materials, type Game, type Role } from "../engine";
import { lines } from "../engine/portfolio";
import type {
  PlanningScenario,
  PlanningUnit,
  PlanningEstimate,
} from "../engine/planningRoom";
import {
  ItemField,
  NumberField,
  nfmt,
  references,
  type Mutate,
} from "./PlanningFields";
import { SupplyConnections } from "./SupplyConnections";

export function PlanFlow({
  g,
  p,
  e,
  selected,
  select,
  editUnit,
  addUnit,
  change,
}: {
  g: Game;
  p: PlanningScenario;
  e?: PlanningEstimate;
  selected: number;
  select: (id: number) => void;
  editUnit: (key: string) => void;
  addUnit: (role: Role, item?: number) => void;
  change: Mutate;
}) {
  const board = useRef<HTMLDivElement>(null);
  const target = g.items[selected];
  const row = (id: number) => e?.rows.find((r) => r.item === id);
  const current = row(selected);
  const inputs = target ? materials(target) : [];
  function editQuantity(
    unit: PlanningUnit,
    field: "target" | "count",
    id: number,
    value: number,
  ) {
    change((d) => {
      const u = d.units.find((x) => x.key === unit.key);
      if (!u) return;
      if (field === "target" && u.task?.role === 1) u.task.target = value;
      else {
        const t = lines(u.task).find((x) => x.item === id);
        if (t) t.count = value;
        const memo = u.unconfirmedTrade?.find((x) => x.item === id);
        if (memo) memo.count = value;
      }
    });
  }
  function crew(id: number, role: Role, label: string) {
    const units = p.units.filter((u) => u.role === role && references(u, id));
    return (
      <div className="planFlowCrew">
        {units.map((u) => {
          const t = u.task;
          const estimate = e?.units.find((x) => x.key === u.key);
          const trade = lines(t).find((x) => x.item === id);
          const memo = u.unconfirmedTrade?.find((x) => x.item === id);
          const qty =
            role === 1 && t?.role === 1
              ? (t.target ?? estimate?.production ?? 0)
              : (trade?.count ?? memo?.count);
          return (
            <div className="planFlowTeam" key={u.key}>
              <button
                title="ユニット計画を編集"
                onClick={() => editUnit(u.key)}
              >
                <RoleIcon role={u.role} />
                {u.name} <small>{u.staff.length}人</small>
              </button>
              {qty != null && (
                <NumberField
                  label={
                    role === 1 ? "週産目標" : memo ? "未定先の目標" : "週次目標"
                  }
                  value={qty}
                  min={role === 1 ? 0 : 1}
                  onChange={(n) =>
                    editQuantity(u, role === 1 ? "target" : "count", id, n)
                  }
                />
              )}
              {role === 3 && (
                <small>販売枠 {nfmt(estimate?.retailCapacity[id])}個/週</small>
              )}
            </div>
          );
        })}
        <button className="planAdd" onClick={() => addUnit(role, id)}>
          ＋ {label}
        </button>
      </div>
    );
  }
  function node(
    key: string,
    kind: string,
    tone: string,
    head: ReactNode,
    body: ReactNode,
  ) {
    return (
      <section
        className="chainNode"
        key={key}
        data-chain-node={key}
        data-chain-kind={kind}
        data-chain-tone={tone}
      >
        <h3>{head}</h3>
        <article>{body}</article>
      </section>
    );
  }
  if (!target) return null;
  return (
    <>
      <div className="planFlowHeader">
        <ItemField
          g={g}
          label="計画対象品目・製品"
          value={selected}
          onChange={select}
        />
        <small>
          材料 → 生産 → 販路。数値は案の週次目標・能力で、実績ではありません。
        </small>
      </div>
      <div className="planFlowScroll">
        <div className="chainBoard planFlowBoard" ref={board}>
          <div className="chainStage">
            <h3>材料・調達</h3>
            <div className="chainFlow planFlowColumn">
              {inputs.length ? (
                inputs.map(({ id, count, name }) => {
                  const r = row(id);
                  return node(
                    "material-" + id,
                    "material",
                    r?.uncoveredAfterSpot ? "risk" : "normal",
                    <>
                      <ProductIcon p={g.items[id]} />
                      {name} × {count}
                    </>,
                    <>
                      <div className="planNodeMetrics">
                        <span>
                          実在庫 <b>{nfmt(g.items[id]?.qty ?? 0)}</b>
                        </span>
                        <span>
                          全社必要量 <b>{nfmt(r?.need ?? 0)}</b>
                        </span>
                        <span>
                          仕入枠 <b>{nfmt(r?.procurement ?? 0)}</b>
                        </span>
                        <span>
                          不足見込{" "}
                          <b
                            className={r?.uncoveredAfterSpot ? "negative" : ""}
                          >
                            {nfmt(r?.uncoveredAfterSpot ?? 0)}
                          </b>
                        </span>
                      </div>
                      {!!r?.unconfirmedProcurement && (
                        <small>
                          取引先未定の構想 {r.unconfirmedProcurement}個
                        </small>
                      )}
                      {crew(id, 6, "調達担当")}
                      {(g.items[id]?.mat || g.items[id]?.own) &&
                        crew(id, 1, "生産担当")}
                    </>,
                  );
                })
              ) : (
                <p>直接の材料はありません。</p>
              )}
              {!target.own && crew(selected, 6, "製品調達担当")}
            </div>
          </div>
          <div className="chainStage">
            <h3>生産・在庫</h3>
            <div className="chainFlow planFlowColumn">
              {node(
                "product",
                "product",
                "normal",
                <>
                  <ProductIcon p={target} />
                  {target.name}
                </>,
                <>
                  <div className="planNodeMetrics">
                    <span>
                      実在庫 <b>{nfmt(target.qty ?? 0)}</b>
                    </span>
                    <span>
                      目標在庫 <b>{nfmt(current?.stockTarget ?? 0)}</b>
                    </span>
                    <span>
                      週産計画 <b>{nfmt(current?.production ?? 0)}</b>
                    </span>
                    <span>
                      週産能力 <b>{nfmt(current?.productionCapacity ?? 0)}</b>
                    </span>
                  </div>
                  {target.mat || target.own ? (
                    crew(selected, 1, "生産担当")
                  ) : (
                    <small>
                      未開発カテゴリです。素材・自社製品は生産班を計画できます。新製品は「採用・設備・構想」へ。
                    </small>
                  )}
                  {!target.mat && crew(selected, 0, "開発担当")}
                </>,
              )}
            </div>
          </div>
          <div className="chainStage">
            <h3>販売・販路</h3>
            <div className="chainFlow planFlowColumn">
              {node(
                "wholesale",
                "channel",
                "sales",
                "卸売",
                <>
                  <div className="planNodeMetrics">
                    <span>
                      担当目標 <b>{nfmt(current?.salesTarget ?? 0)}</b>
                    </span>
                    <span>
                      現行契約 <b>{nfmt(current?.contractedOut ?? 0)}</b>
                    </span>
                  </div>
                  {!!current?.unconfirmedSales && (
                    <small>取引先未定の構想 {current.unconfirmedSales}個</small>
                  )}
                  {crew(selected, 2, "営業担当")}
                </>,
              )}
              {!target.mat &&
                node(
                  "retail",
                  "channel",
                  "retail",
                  "小売",
                  <>
                    <div className="planNodeMetrics">
                      <span>
                        店舗販売枠 <b>{nfmt(current?.retailCapacity ?? 0)}</b>
                      </span>
                    </div>
                    {crew(selected, 3, "小売担当")}
                  </>,
                )}
            </div>
          </div>
          <SupplyConnections
            board={board}
            revision={selected + ":" + p.units.length + ":" + p.id}
          />
        </div>
      </div>
      <details className="planRowTable">
        <summary>品目別の週次数量・全社一覧</summary>
        <Table
          titles="品目 在庫 生産 能力 必要 既契約入 仕入枠 不足見込 卸目標 小売枠"
          rows={(e?.rows ?? []).map((r) => [
            g.items[r.item]?.name,
            nfmt(r.inventory),
            nfmt(r.production),
            nfmt(r.productionCapacity),
            nfmt(r.need),
            nfmt(r.contractedIn),
            nfmt(r.procurement),
            nfmt(r.uncoveredAfterSpot),
            nfmt(r.salesTarget),
            nfmt(r.retailCapacity),
          ])}
        />
        <small>
          個/週。在庫は現在の実数、仕入枠は計画であり納入保証ではありません。
        </small>
      </details>
    </>
  );
}
