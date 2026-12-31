import { GroupDesk, GroupFinance } from "./GroupDesk";
import { useMemo } from "react";
import { useView } from "../components/navigation";
import { Panel, money, useGame } from "../components/ui";
import { Crest } from "../components/Visual";
import { Directory } from "../components/Directory";
import {
  groupSnapshot,
  type GroupCompany,
  type GroupAccess,
} from "../engine/groupManagement";
import { fmt } from "./Stocks";
import { Reorganization } from "./Reorganization";

const accessLabel: Record<GroupAccess, string> = {
  home: "自社経営",
  supervise: "CEO自律・監督対象",
  directEligible: "完全支配・直接経営候補",
  inactive: "経営停止・権限なし",
  external: "経営権限なし",
};
const percentage = (n: number) => {
  const v = n * 100;
  // Avoid displaying 100% or 50% for a stake just below the threshold.
  const rounded = Math.round(v * 100) / 100;
  return rounded === 100 && v < 100
    ? "<100%"
    : rounded === 50 && v !== 50
      ? v < 50
        ? "<50%"
        : ">50%"
      : fmt(v) + "%";
};
const amount = (n?: number) => (n == null ? "未記録" : money(n));

interface BranchProps {
  company: GroupCompany;
  childrenOf: Map<number, GroupCompany[]>;
  collapsed: Record<number, boolean>;
  toggle: (id: number) => void;
  choose: (id: number) => void;
}
function Branch({
  company: c,
  childrenOf,
  collapsed,
  toggle,
  choose,
}: BranchProps) {
  const { g } = useGame();
  const children = childrenOf.get(c.id) ?? [];
  // Expand the first level; deeper branches can be explored on demand.
  const closed = collapsed[c.id] ?? c.authority.path.length > 1;
  return (
    <li className="groupBranch">
      <div className="groupNode" data-access={c.authority.access}>
        {children.length ? (
          <button
            type="button"
            className="groupFold"
            aria-expanded={!closed}
            aria-label={
              c.name + (closed ? "の子会社を展開" : "の子会社を折り畳む")
            }
            onClick={() => toggle(c.id)}
          >
            {closed ? "▸" : "▾"} {children.length}
          </button>
        ) : null}
        <button
          className="entity groupName"
          type="button"
          onClick={() => choose(c.id)}
        >
          <Crest name={c.name} />
          {c.name}
        </button>
        <span className="groupStake">
          {c.parent == null ? (
            "グループ本社"
          ) : (
            <>
              直接 <b>{percentage(c.directStake)}</b> · 本社持分{" "}
              {percentage(c.authority.effectiveStake)}
            </>
          )}
        </span>
        <span className="groupMode">
          {c.authority.mayDirect && g.economy.firms[c.id]?.business?.direct
            ? "直接経営中"
            : accessLabel[c.authority.access]}
        </span>
        <small>
          {c.listed ? "上場" : "非上場"}
          {c.stopped ? "・倒産" : ""}　{c.ceo ?? "経営者不明"}
        </small>
      </div>
      {children.length > 0 && !closed && (
        <ul className="groupTree">
          {children.map((child) => (
            <Branch
              key={child.id}
              company={child}
              childrenOf={childrenOf}
              collapsed={collapsed}
              toggle={toggle}
              choose={choose}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export function GroupManagement({ choose }: { choose: (id: number) => void }) {
  const { g } = useGame();
  const snapshot = useMemo(() => groupSnapshot(g), [g]);
  const { home, companies, investments } = snapshot;
  const [tab, setTab] = useView("groupTab", 0),
    [collapsed, setCollapsed] = useView<Record<number, boolean>>(
      "groupCollapsed",
      {},
    );
  const childrenOf = new Map<number, GroupCompany[]>();
  for (const c of companies) {
    if (c.parent == null) continue;
    const list = childrenOf.get(c.parent) ?? [];
    list.push(c);
    childrenOf.set(c.parent, list);
  }
  const name = (i: number) => g.companies[i]?.name ?? g.name;
  const link = (i: number) => (
    <button type="button" className="entity" onClick={() => choose(i)}>
      <Crest name={name(i)} />
      {name(i)}
    </button>
  );
  const open = companies.filter(
    (c) => c.id !== home && c.authority.maySupervise,
  );
  const full = open.filter((c) => c.authority.mayDirect).length;
  const root = companies.find((c) => c.id === home);
  const toggle = (id: number) => {
    const c = companies.find((c) => c.id === id)!;
    setCollapsed((prev) => ({
      ...prev,
      [id]: !(prev[id] ?? c.authority.path.length > 1),
    }));
  };
  return (
    <Panel title={g.name + "　｜　グループ経営"}>
      {tab !== 3 && (
        <div className="groupMetrics" aria-label="グループの概要">
          <div>
            <small>子会社（直接・間接）</small>
            <b>{companies.length ? companies.length - 1 : 0} 社</b>
          </div>
          <div>
            <small>完全支配・稼働中</small>
            <b>{full} 社</b>
          </div>
          <div>
            <small>CEO自律・監督対象</small>
            <b>
              {
                open.filter((c) => !g.economy.firms[c.id].business?.direct)
                  .length
              }{" "}
              社
            </b>
          </div>
          <div>
            <small>その他の出資関係</small>
            <b>{investments.length} 件</b>
          </div>
        </div>
      )}
      <div className="tabs">
        {[
          "資本関係図",
          "グループ企業一覧",
          "関連会社・その他出資",
          "組織再編",
          "経営指示",
          "グループ財務",
        ].map((label, i) => (
          <button
            type="button"
            key={label}
            className={tab === i ? "on" : ""}
            aria-pressed={tab === i}
            onClick={() => setTab(i)}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        className={
          "capitalGroupBody " +
          (tab === 0 || tab === 1 || tab === 2 || tab === 5
            ? "capitalList"
            : "capitalBody")
        }
      >
        {tab === 4 && <GroupDesk companies={open} />}
        {tab === 5 && <GroupFinance companies={open} />}
        {tab === 0 && (
          <>
            <small className="groupLegend">
              線は直接の過半数支配。本社持分は支配経路上の持分の積。全経路が100%の場合のみ直接経営候補です。
            </small>
            {root && (
              <div className="groupChart">
                <div className="tabs">
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsed(
                        Object.fromEntries(companies.map((c) => [c.id, false])),
                      )
                    }
                  >
                    すべて展開
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsed(
                        Object.fromEntries(
                          companies.map((c) => [c.id, c.id !== home]),
                        ),
                      )
                    }
                  >
                    第1階層のみ
                  </button>
                </div>
                <ul className="groupTree groupTreeRoot">
                  <Branch
                    company={root}
                    childrenOf={childrenOf}
                    collapsed={collapsed}
                    toggle={toggle}
                    choose={choose}
                  />
                </ul>
              </div>
            )}
            {companies.length <= 1 && (
              <p>
                子会社がまだありません。企業の議決権を50%超取得すると、ここに資本関係が表示されます。
              </p>
            )}
          </>
        )}
        {tab === 1 && (
          <>
            <small>
              各社単体。売上・純利益は前週確定分（万円）、現預金は現在（万円）、従業員数はCEOを除く。内部取引を消去した連結決算ではありません。
            </small>
            <Directory
              memoryKey="groupCompanies"
              data={companies}
              titles="企業 親会社 直接持分(%) 本社持分(%) 経営権限候補 上場区分 CEO 従業員(人) 前週売上(万円) 前週純利益(万円) 現預金(万円)"
              search={(c) =>
                [
                  c.name,
                  c.ceo,
                  accessLabel[c.authority.access],
                  c.parent == null ? "" : name(c.parent),
                ].join(" ")
              }
              values={(c) => [
                c.name,
                c.parent == null ? null : name(c.parent),
                c.parent == null ? null : c.directStake * 100,
                c.authority.effectiveStake * 100,
                accessLabel[c.authority.access],
                c.listed ? "上場" : "非上場",
                c.ceo,
                c.employees,
                c.lastSales,
                c.lastNet,
                c.cash,
              ]}
              row={(c) => [
                link(c.id),
                c.parent == null ? "—" : link(c.parent),
                c.parent == null ? "—" : percentage(c.directStake),
                percentage(c.authority.effectiveStake),
                accessLabel[c.authority.access],
                c.listed ? "上場" : "非上場",
                c.ceo ?? "—",
                c.employees ?? "—",
                amount(c.lastSales),
                amount(c.lastNet),
                amount(c.cash),
              ]}
            />
          </>
        )}
        {tab === 3 && <Reorganization />}
        {tab === 2 && (
          <>
            <small>
              支配関係以外の法人持分を保有者別に表示します。複数社の持分は合算せず、非上場・未公表の財務は表示しません。
            </small>
            <Directory
              memoryKey="groupInvestments"
              data={investments}
              search={(v) =>
                [name(v.holder), name(v.target), v.relationship].join(" ")
              }
              titles="保有企業 出資先 直接持分(%) 関係 上場区分 公表四半期売上(万円) 公表期末純資産(万円) 公表期末(通算週)"
              values={(v) => [
                name(v.holder),
                name(v.target),
                v.stake * 100,
                v.relationship,
                v.listed ? "上場" : "非上場",
                v.report?.sales,
                v.report?.equity,
                v.report?.week,
              ]}
              row={(v) => [
                link(v.holder),
                link(v.target),
                percentage(v.stake),
                v.relationship,
                v.listed ? "上場" : "非上場",
                v.report ? money(v.report.sales) : "未公表",
                v.report ? money(v.report.equity) : "未公表",
                v.report?.week ?? "—",
              ]}
            />
          </>
        )}
      </div>
    </Panel>
  );
}
