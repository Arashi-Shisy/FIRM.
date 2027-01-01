import { Delegation } from "./Delegation";
import { useState } from "react";
import { Modal, Table, money, useGame } from "../components/ui";
import {
  contribution,
  orgForecast,
  orgProducts,
  orgUnits,
  previewOrgAllocation,
  type OrgActual,
  type OrgPlan,
  type ProductionGoal,
} from "../engine/orgManagement";
import { productionPlan } from "../engine/planning";

const amount = (n: number | undefined) => (n === undefined ? "—" : money(n));
const number = (n: number | undefined) =>
  n === undefined ? "—" : n.toLocaleString();
function ActualRows({ actual }: { actual?: OrgActual }) {
  if (!actual)
    return (
      <p>
        組織を設定した次週の決算から実績を記録します。過去実績は推定しません。
      </p>
    );
  return (
    <>
      <h4>第{actual.week}週の実績（当時の所属）</h4>
      <Table
        titles="売上 売上原価 粗利 人件費 活動費 貢献利益"
        rows={[
          [
            money(actual.sales),
            money(actual.cost),
            money(actual.sales - actual.cost),
            money(actual.wages),
            money(actual.activity),
            <b className={contribution(actual) < 0 ? "warn" : "enough"}>
              {money(contribution(actual))}
            </b>,
          ],
        ]}
      />
      <p>
        仕入額 {money(actual.purchases)} ・ 所属 {number(actual.people)}
        名。仕入は資産取得のため貢献利益に再控除しません。
      </p>
      <p className="muted">
        貢献利益＝売上−売上原価−人件費−実際の開発・広報・採用活動費。共通設備費、償却、金融費用等は全社で管理します。
      </p>
    </>
  );
}
function Reconciliation() {
  const { g } = useGame(),
    r = g.orgWeek;
  return r ? (
    <>
      <h4>第{r.week}週の組織別管理会計</h4>
      <Table
        titles="区分 売上 売上原価 人件費 活動費 貢献利益"
        rows={(
          [
            ["全社", r.company],
            ["事業部・独立部署", r.allocated],
            ["本社直轄・未配賦", r.unallocated],
          ] as const
        ).map(([name, a]) => [
          name,
          money(a.sales),
          money(a.cost),
          money(a.wages),
          money(a.activity),
          money(contribution(a)),
        ])}
      />
      <Table
        titles="全社の貢献利益 その他未配賦費用等 全社営業利益"
        rows={[
          [
            money(contribution(r.company)),
            money(contribution(r.company) - r.operating),
            money(r.operating),
          ],
        ]}
      />
      <p>
        重複を避けるため事業部内の部署は事業部に含めています。法定財務の総額を変更せず、内部管理用に区分した実績です。
      </p>
    </>
  ) : (
    <p>部署・事業部を作成して週を進めると、全社との照合結果が表示されます。</p>
  );
}
export function OrganizationManagement({
  index,
  close,
}: {
  index?: number;
  close: () => void;
}) {
  const { g, dispatch } = useGame();
  const group = index === undefined ? undefined : g.economy.groups[index];
  const items = group && !group.division ? orgProducts(g, index!) : [];
  const [tab, setTab] = useState(0);
  const [draft, setDraft] = useState<OrgPlan>(() => ({
    ...group?.plan,
    production:
      group?.plan?.production?.filter((x) => items.includes(x.item)) ?? [],
  }));
  const [allocate, setAllocate] = useState(false);
  const now = group ? orgForecast(g, index!) : undefined;
  const plan = productionPlan(g);
  const current = (item: number) =>
    orgUnits(g, index!).reduce((sum, i) => {
      const u = g.units[i];
      return (
        sum +
        (u.task?.role === 1 && u.task.item === item
          ? (plan.limits.get(u) ?? 0)
          : 0)
      );
    }, 0);
  const preview =
    group && !group.division
      ? previewOrgAllocation(g, index!, draft.production ?? [])
      : [];
  const prior = group?.actual;
  const update = (k: "people" | "budget" | "revenue", v: string) =>
    setDraft((p) => ({ ...p, [k]: v === "" ? undefined : Number(v) }));
  const goal = (item: number, field: "quantity" | "stock", value: string) =>
    setDraft((p) => {
      const list = p.production ?? [],
        old = list.find((x) => x.item === item);
      if (field === "quantity" && value === "")
        return { ...p, production: list.filter((x) => x.item !== item) };
      const next: ProductionGoal = {
        ...(old ?? { item, quantity: current(item) }),
        [field]: value === "" ? undefined : Number(value),
      };
      return {
        ...p,
        production: [...list.filter((x) => x.item !== item), next],
      };
    });
  return (
    <Modal
      size="wide"
      title={group ? group.name + " の経営管理" : "全社・組織収益の照合"}
      close={close}
      ok={group && tab === 1 ? "目標を保存" : undefined}
      submit={
        group && tab === 1
          ? () => {
              dispatch({
                type: "orgPlan",
                index: index!,
                plan: draft,
                allocate,
              });
              close();
            }
          : undefined
      }
    >
      {!group ? (
        <Reconciliation />
      ) : (
        <>
          <div className="tabs">
            <button
              type="button"
              className={tab === 0 ? "on" : ""}
              onClick={() => setTab(0)}
            >
              稼働・収益実績
            </button>
            <button
              type="button"
              className={tab === 1 ? "on" : ""}
              onClick={() => setTab(1)}
            >
              目標・予算
            </button>
            {!group.division && (
              <button
                type="button"
                className={tab === 2 ? "on" : ""}
                onClick={() => setTab(2)}
              >
                生産計画
              </button>
            )}
            <button
              type="button"
              className={tab === 3 ? "on" : ""}
              onClick={() => setTab(3)}
            >
              委任・提案{group.proposal ? " (1)" : ""}
            </button>
          </div>
          {tab === 3 && <Delegation index={index!} close={close} />}
          {tab === 0 && (
            <>
              <Table
                titles="指標 目標・上限 現在計画 前週実績"
                rows={[
                  [
                    "人数",
                    number(group.plan?.people),
                    number(now?.people),
                    number(prior?.people),
                  ],
                  [
                    "週次運営予算",
                    amount(group.plan?.budget),
                    amount(now ? now.wages + now.activity : undefined),
                    amount(prior ? prior.wages + prior.activity : undefined),
                  ],
                  [
                    "週次売上",
                    amount(group.plan?.revenue),
                    "—",
                    amount(prior?.sales),
                  ],
                ]}
              />
              <ActualRows actual={prior} />
              {group.division && (
                <>
                  <h4>配下部署の実績</h4>
                  <Table
                    titles="部署 人員 売上 貢献利益"
                    rows={group.children.flatMap((i) => {
                      const a = g.economy.groups[i];
                      if (!a) return [];
                      const r = a.actual;
                      return [
                        [
                          a.name,
                          number(r?.people),
                          amount(r?.sales),
                          amount(r ? contribution(r) : undefined),
                        ],
                      ];
                    })}
                  />
                </>
              )}
            </>
          )}
          {tab === 1 && (
            <>
              <p>
                目標・予算は判断基準です。まだ自動支出・採用・配置変更は行いません。
              </p>
              <div className="orgGoalFields">
                <label>
                  目標人員（名）
                  <input
                    aria-label="目標人員（名）"
                    type="number"
                    min={0}
                    max={100000}
                    value={draft.people ?? ""}
                    placeholder="未設定"
                    onChange={(e) => update("people", e.target.value)}
                  />
                </label>
                <label>
                  週次運営予算（万円）
                  <input
                    aria-label="週次運営予算（万円）"
                    type="number"
                    min={0}
                    max={1e9}
                    value={draft.budget ?? ""}
                    placeholder="未設定"
                    onChange={(e) => update("budget", e.target.value)}
                  />
                </label>
                <label>
                  週次売上目標（万円）
                  <input
                    aria-label="週次売上目標（万円）"
                    type="number"
                    min={0}
                    max={1e9}
                    value={draft.revenue ?? ""}
                    placeholder="未設定"
                    onChange={(e) => update("revenue", e.target.value)}
                  />
                </label>
              </div>
              <p>
                運営予算は人件費＋開発費・広告費・採用活動費。原材料仕入・設備投資・借入等を含まず、全社の資金計画とは別の管理目安です。
              </p>
              {!group.division && items.length > 0 && (
                <>
                  <h4>品目別の部署目標</h4>
                  <Table
                    titles="品目 部署週産目標(個/週) 共通在庫目標(個) 配分可能(個/週)"
                    rows={items.map((item) => {
                      const itemName = g.items[item].name,
                        d = draft.production?.find((x) => x.item === item),
                        p = preview.find((x) => x.item === item);
                      return [
                        itemName,
                        <input
                          aria-label={`${itemName} 部署週産目標`}
                          type="number"
                          min={0}
                          max={99999}
                          value={d?.quantity ?? ""}
                          placeholder="未設定"
                          onChange={(e) =>
                            goal(item, "quantity", e.target.value)
                          }
                        />,
                        <input
                          aria-label={`${itemName} 共通在庫目標`}
                          type="number"
                          min={0}
                          max={999}
                          value={d?.stock ?? ""}
                          placeholder="変更なし"
                          onChange={(e) => goal(item, "stock", e.target.value)}
                        />,
                        p ? (
                          <span className={p.shortage ? "warn" : ""}>
                            {p.allocated}/{p.quantity}
                            {p.shortage ? ` (不足${p.shortage})` : ""}
                          </span>
                        ) : (
                          "—"
                        ),
                      ];
                    })}
                  />
                  <label className="orgApply">
                    <input
                      type="checkbox"
                      checked={allocate}
                      onChange={(e) => setAllocate(e.target.checked)}
                    />{" "}
                    保存時に、現在のライン能力に応じて週産目標を配分する
                  </label>
                  <p>
                    共通在庫目標を入力して配分を確定すると、他部署を含む同じ品目の生産ラインに適用します。数量は能力の範囲内に配分し、不足を表示します。自動購入・増員はありません。
                  </p>
                </>
              )}
            </>
          )}
          {tab === 2 && !group.division && (
            <>
              {items.length === 0 ? (
                <p>生産ユニットを配属すると計画・実績を確認できます。</p>
              ) : (
                <Table
                  titles="品目 部署目標 次週計画 前週生産 全社実在庫"
                  rows={items.map((item) => [
                    g.items[item].name,
                    number(
                      group.plan?.production?.find((x) => x.item === item)
                        ?.quantity,
                    ),
                    number(current(item)),
                    number(prior ? (prior.production[item] ?? 0) : undefined),
                    number(g.items[item].qty ?? 0),
                  ])}
                />
              )}
              <p>実在庫は会社全体で共有し、部署別在庫に分割しません。</p>
              <button type="button" onClick={() => setTab(1)}>
                目標・配分を編集
              </button>
            </>
          )}
        </>
      )}
    </Modal>
  );
}
