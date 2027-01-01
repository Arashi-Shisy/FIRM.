import { useDeferredValue, useMemo, useState } from "react";
import { useView } from "../components/navigation";
import { useGame } from "../components/ui";
import type { Role } from "../engine";
import {
  capturePlanningScenario,
  clonePlanningScenario,
  estimatePlanningScenario,
  planningScope,
  planningLimits,
  type PlanningScenario,
  type PlanIssue,
} from "../engine/planningRoom";
import {
  loadPlanningScenarios,
  savePlanningScenarios,
} from "../storage/planningRoom";
import { Hint } from "./Guide";
import { uuid, cash, newUnit, type Mutate } from "./PlanningFields";
import { PlanFlow } from "./PlanningFlow";
import { Organization } from "./PlanningOrganization";
import { Investments } from "./PlanningInvestments";
import { Comparison } from "./PlanningComparison";
import { ProductBriefs } from "./ProductBriefs";

function Issues({ issues }: { issues: PlanIssue[] }) {
  if (!issues.length) return null;
  return (
    <details
      className="planIssues"
      open={issues.some((i) => i.severity === "error")}
    >
      <summary
        className={issues.some((i) => i.severity === "error") ? "negative" : ""}
      >
        計画上の注意 {issues.length}件
      </summary>
      <ul>
        {issues.map((i, k) => (
          <li key={k}>{i.message}</li>
        ))}
      </ul>
    </details>
  );
}
export function PlanningRoom({ owner = "" }: { owner?: string }) {
  const { g } = useGame(),
    scope = planningScope(g);
  const [initial] = useState(() =>
    typeof localStorage === "undefined"
      ? { scenarios: [], warning: undefined }
      : loadPlanningScenarios(owner, scope),
  );
  const [plans, setPlans] = useState<PlanningScenario[]>(() =>
    initial.scenarios.length
      ? initial.scenarios
      : [capturePlanningScenario(g, uuid(), "計画 1")],
  );
  const [id, setId] = useView("planningActive", plans[0].id);
  const [tab, setTab] = useView("planningTab", 0);
  const [item, setItem] = useView(
    "planningItem",
    g.items.findIndex((p) => p?.own) >= 0
      ? g.items.findIndex((p) => p?.own)
      : g.items.findIndex((p) => p && !p.mat && !p.own),
  );
  const [unit, setUnit] = useView("planningUnit", "");
  const [status, setStatus] = useState(
    initial.warning ??
      (initial.scenarios.length ? "端末保存済み" : "未保存の案"),
  );
  const active = plans.find((p) => p.id === id) ?? plans[0];
  const deferred = useDeferredValue(active);
  const result = useMemo(
    () => estimatePlanningScenario(g, deferred),
    [g, deferred],
  );
  const e = result.ok ? result.estimate : undefined;
  const issues = result.ok ? result.estimate.issues : result.issues;
  const selectItem = g.items[item]
    ? item
    : g.items.findIndex((p) => p && !p.mat && !p.own);
  function persist(next: PlanningScenario[]) {
    setPlans(next);
    try {
      savePlanningScenarios(owner, scope, next);
      setStatus("端末保存済み");
    } catch (e) {
      setStatus("未保存： " + (e instanceof Error ? e.message : String(e)));
    }
  }
  const change: Mutate = (edit) => {
    const draft = structuredClone(active);
    edit(draft);
    persist(plans.map((p) => (p.id === active.id ? draft : p)));
  };
  function addScenario(copy: boolean) {
    if (plans.length >= planningLimits.scenarios) return;
    const p = copy
      ? clonePlanningScenario(active, uuid(), active.name + " 複製")
      : capturePlanningScenario(g, uuid(), "計画 " + (plans.length + 1));
    persist([...plans, p]);
    setId(p.id);
  }
  function removeScenario() {
    if (
      !confirm(
        "計画案「" +
          active.name +
          "」を削除しますか？ 現実の経営データは変更されません。",
      )
    )
      return;
    const next = plans.filter((p) => p.id !== active.id);
    if (!next.length) next.push(capturePlanningScenario(g, uuid(), "計画 1"));
    persist(next);
    setId(next[0].id);
  }
  function addUnit(role: Role, target?: number) {
    if (active.units.length >= planningLimits.units) return;
    const next = newUnit(g, active, role, target);
    change((d) => d.units.push(next));
    setUnit(next.key);
    setTab(1);
  }
  const advice = issues.some((i) => i.severity === "error")
    ? "計画参照を確認してください。\n" + issues[0]?.message
    : e && e.cashAfterInvestment < 0
      ? "設備投資の初期資金を確保しましょう。\n設備取得後は " +
        cash(e.cashAfterInvestment) +
        " の見込みです。"
      : e && e.finance.forecast < 0
        ? "週次の資金不足を解消しましょう。\n週末予測 " +
          cash(e.finance.forecast) +
          "。現実の会社には未反映です。"
        : "計画を比較して、無理のない編成を選びましょう。\nここでの変更は実際の経営に反映されません。";
  return (
    <div className="planningRoom">
      <Hint
        text={
          tab === 4
            ? "商品企画書は独立した机上試算です。市場情報と仮定を比較してから実際の経営を判断しましょう。"
            : advice
        }
      />
      {tab !== 4 && (
        <div className="planTop">
          <div className="planInline">
            <b>机上計画・本編未反映</b>
            <small>端末のみ保存　{status}</small>
          </div>
          <div className="planToolbar">
            <label>
              計画案
              <select
                aria-label="計画案"
                value={active.id}
                onChange={(x) => setId(x.target.value)}
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              案の名称
              <input
                aria-label="案の名称"
                value={active.name}
                maxLength={90}
                onChange={(e) =>
                  change((d) => {
                    d.name = e.target.value;
                  })
                }
              />
            </label>
            <button
              disabled={plans.length >= planningLimits.scenarios}
              onClick={() => addScenario(false)}
            >
              現状から新規
            </button>
            <button
              disabled={plans.length >= planningLimits.scenarios}
              onClick={() => addScenario(true)}
            >
              複製
            </button>
            <button onClick={() => persist(plans)}>案を保存</button>
            <button onClick={removeScenario}>案を削除</button>
          </div>
          <small>
            基準 第{active.baselineWeek}週 / 現在 第{g.week}週　
            {deferred !== active ? "試算更新中" : ""}
            　本編への反映機能はありません。
          </small>
          <div className="chainSummary planSummary">
            {(
              [
                ["計画人員", e?.employees],
                ["初期投資", cash(e?.investment)],
                ["週次人件費", cash(e?.finance.wages)],
                ["設備維持費", cash(e?.finance.maintenance)],
                ["週末資金見込", cash(e?.finance.forecast)],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <small>{label}</small>
                <b
                  className={
                    label === "週末資金見込" && (e?.finance.forecast ?? 0) < 0
                      ? "negative"
                      : ""
                  }
                >
                  {value ?? "—"}
                </b>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="tabs planTabs" aria-label="経営計画室の表示切替">
        {[
          "生産・販売計画",
          "組織・ユニット",
          "採用・設備・構想",
          "案比較・資金",
          "商品企画",
        ].map((name, i) => (
          <button
            key={i}
            className={tab === i ? "on" : ""}
            aria-pressed={tab === i}
            onClick={() => setTab(i)}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="planBody">
        {tab !== 4 && <Issues issues={issues} />}
        {tab === 4 && (
          <ProductBriefs
            key={JSON.stringify([owner, scope.world, scope.company])}
            g={g}
            owner={owner}
          />
        )}
        {tab === 0 && (
          <PlanFlow
            g={g}
            p={active}
            e={e}
            selected={selectItem}
            select={setItem}
            editUnit={(key) => {
              setUnit(key);
              setTab(1);
            }}
            addUnit={addUnit}
            change={change}
          />
        )}
        {tab === 1 && (
          <Organization
            g={g}
            p={active}
            e={e}
            selected={unit}
            setSelected={setUnit}
            change={change}
            addUnit={addUnit}
          />
        )}
        {tab === 2 && <Investments g={g} p={active} change={change} />}
        {tab === 3 && (
          <Comparison
            g={g}
            plans={plans}
            active={active}
            e={e}
            item={selectItem}
            setItem={setItem}
            change={change}
          />
        )}
      </div>
    </div>
  );
}
