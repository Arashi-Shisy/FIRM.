import { selectionLabel } from "../engine/productTrade";
import { lines } from "../engine/portfolio";
import { isTrade } from "../engine/types";
import { ContractFocus } from "./Guide";
import { useContext } from "react";
import { adviceText, assignmentTip, investmentTip } from "./advice";
import { Hint } from "./Guide";
import { useState } from "react";
import { Panel, Modal, Table, money, useGame } from "../components/ui";
import { ChoiceTable, Comparison } from "../components/Comparison";
import { Directory } from "../components/Directory";
import { CompanyLink } from "./Connections";
import { A, earnings } from "../engine/accounting";
import { sourcingCost, sourcingRecommendation } from "../engine/sourcing";
import { productionPlan } from "../engine/planning";
import { inputQty, type Game, type Unit } from "../engine";
import {
  spareLots,
  automaticSize,
  facility,
  retail,
  holdings,
  requirement,
  packageFor,
  upkeep,
  facilityAllocation,
} from "../engine/facilities";
import { rateOf, type Contract } from "../engine/contracts";

function revisionDraft(g: Game, d: Contract) {
  const index = g.units.findIndex((u) =>
    lines(u.task).some((r) => r.contractId === d.id),
  );
  const task = lines(g.units[index]?.task).find((r) => r.contractId === d.id);
  if (isTrade(task)) return { index, task, contractCount: d.count };
}
export function InvestmentChoice({
  name,
  unit,
  load,
  onInstall,
}: {
  name: string;
  unit: Unit;
  load: number;
  onInstall?: (size: "small" | "large" | "") => void;
}) {
  const { g } = useGame();
  const owned = holdings(g.book).get(name)?.capacity ?? 0;
  const available = spareLots(g, name, unit);
  const size = automaticSize(g, unit, name);
  const gap = Math.max(0, requirement(g, name, unit) + load - owned);
  const choices = [
    {
      size: "" as const,
      label:
        "追加なし" +
        (unit.task
          ? ""
          : available
            ? size === "large"
              ? "（大型を割当）"
              : "（小型を割当）"
            : "（取得まで休止）"),
      capacity: 0,
      cost: 0,
      fee: 0,
      life: undefined,
    },
    ...([false, true] as const).map((large) => ({
      ...packageFor(name, large),
      size: large ? ("large" as const) : ("small" as const),
      label: large ? "大規模" : "小規模",
    })),
  ];
  return (
    <div>
      <h4>
        {name}　保有 {owned}pt/週 ・ 全社不足 {gap}pt/週
      </h4>
      {gap > 0 && (
        <small>
          小規模で不足分を補う場合{" "}
          {money(Math.ceil(gap / 10) * packageFor(name).cost)}
        </small>
      )}
      <ChoiceTable
        key={name}
        rows={choices}
        keyOf={(s) => s.size}
        search={(s) => s.label}
        label="設備取得"
        name="install"
        initial={[available || unit.task ? "" : "small"]}
        onChange={(ids) => onInstall?.(ids[0] as "small" | "large" | "")}
        columns={[
          { label: "規模", left: true, value: (s) => s.label },
          { label: "追加能力(pt/週)", value: (s) => s.capacity },
          { label: "投資額(万円)", value: (s) => s.cost },
          { label: "維持費(万円/週)", value: (s) => s.fee },
          { label: "償却(週)", value: (s) => s.life },
        ]}
      />
    </div>
  );
}

function Purchase({ name }: { name: string }) {
  const { g, dispatch } = useGame();
  const owned = holdings(g.book).get(name);
  const gap = Math.max(0, requirement(g, name) - (owned?.capacity ?? 0));
  return (
    <>
      <p>
        <b>{name}</b>　週 {owned?.capacity ?? 0}pt ・ 不足 {gap}pt
      </p>
      <Comparison
        rows={[false, true].map((large) => ({
          ...packageFor(name, large),
          large,
        }))}
        keyOf={(s) => Number(s.large)}
        search={(s) => (s.large ? "大規模" : "小規模")}
        label="設備投資"
        columns={[
          {
            label: "規模",
            left: true,
            value: (s) => (s.large ? "大規模" : "小規模"),
          },
          { label: "追加能力(pt/週)", value: (s) => s.capacity },
          { label: "投資額(万円)", value: (s) => s.cost },
          { label: "維持費(万円/週)", value: (s) => s.fee },
          { label: "償却(週)", value: (s) => s.life },
          {
            label: "操作",
            cell: (s) => (
              <button
                type="button"
                disabled={
                  !!g.book?.failed ||
                  g.cash < s.cost ||
                  (owned?.capacity ?? 0) + s.capacity > 999
                }
                onClick={() =>
                  dispatch({ type: "invest", key: name, large: s.large })
                }
              >
                ＋{s.capacity}pt/週　{money(s.cost)}で取得
              </button>
            ),
          },
        ]}
      />
    </>
  );
}
export function ChainAssets({ id }: { id?: number }) {
  const { g } = useGame();
  const name = id == null ? retail : facility(g.items[id]);
  const pool = holdings(g.book).get(name);
  const mine = g.controlledId ?? g.companies.length;
  const contracts = g.economy.contracts.filter(
    (d) =>
      (d.buyer === mine || d.seller === mine) &&
      ["active", "pending"].includes(d.status),
  );
  const plan = productionPlan(g, contracts);
  const need = id == null ? 0 : (plan.needs.get(id) ?? 0);
  const incoming = contracts.filter((d) => d.buyer === mine && d.item === id);
  const outgoing = contracts.filter(
    (d) => d.seller === mine && (d.sku === id || d.item === id),
  );
  const total = (ds: Contract[]) => ds.reduce((n, d) => n + d.count, 0);
  const made =
    id == null
      ? 0
      : g.units.reduce(
          (n, u) => n + (u.task?.item === id ? (plan.limits.get(u) ?? 0) : 0),
          0,
        );
  const shipments =
    id == null
      ? 0
      : total(outgoing) -
        (plan.sales.has(id) &&
        !g.units.some((u) => u.task?.role === 1 && u.task.item === id)
          ? plan.sales.get(id)!
          : 0);
  const gap =
    id == null
      ? 0
      : Math.max(
          0,
          need + shipments - inputQty(g, id) - total(incoming) - made,
        );
  const [compare, setCompare] = useState(false);
  const purchases = g.units.flatMap((u) =>
    u.ids.length ? lines(u.task).filter((t) => t.buy && t.item === id) : [],
  );
  const spot = g.units.flatMap((u) =>
    (u.trades ?? []).filter(
      (r) => !r.contract && (r.item ?? u.task?.item) === id,
    ),
  );
  const missing =
    id == null
      ? 0
      : Math.max(
          0,
          (plan.consumption.get(id) ?? 0) -
            inputQty(g, id) -
            made -
            total(incoming) -
            (plan.orders.get(id) ?? 0),
        );
  return (
    <article>
      <details>
        <summary>
          {name}　{pool?.capacity ?? 0}pt/週 ・ 投資
        </summary>
        <Purchase name={name} />
      </details>
      {id != null && (
        <small>
          {!!purchases.length && (
            <>
              実在庫 {inputQty(g, id)}個 ・ 安全在庫{" "}
              {plan.safety.get(id) ?? "未設定"}
              {plan.safety.has(id) ? "個" : ""} ・ 週次仕入上限{" "}
              {purchases.reduce((s, t) => s + t.count, 0)}個/週
              <br />
              契約入荷予定 {total(incoming)}個 ・ 必要仕入（契約控除後）{gap}個
              ・ スポット計画 {plan.orders.get(id) ?? 0}個 ・
              計画通り入荷時の欠品見込み {missing}個<br />
            </>
          )}
          契約 仕入 {total(incoming)} ・ 卸売 {total(outgoing)}個/週　計画不足{" "}
          {gap}個 　直近スポット計 {spot.reduce((n, r) => n + r.count, 0)}個・
          {spot.reduce((n, r) => n + r.amount, 0)}万円
        </small>
      )}
      {id != null && (
        <details onToggle={(e) => setCompare(e.currentTarget.open)}>
          <summary>内製・仕入の単価比較</summary>
          {compare && <CostComparison key={id} id={id} compact />}
        </details>
      )}
      {[...incoming, ...outgoing].map((d) => (
        <div key={d.id}>
          <CompanyLink id={d.buyer === mine ? d.seller : d.buyer} />　{d.count}
          個/週
        </div>
      ))}
    </article>
  );
}
export function CostComparison({
  id,
  compact = false,
}: {
  id: number;
  compact?: boolean;
}) {
  const { g } = useGame(),
    p = g.items[id];
  const [volume, set] = useState(p.weekly?.made || 8);
  const n = Math.max(1, volume);
  const comparison = sourcingCost(g, id, n);
  const { make, buy } = comparison;
  const value = (n?: number) => (n == null ? "—" : n.toFixed(2));
  return (
    <>
      <h3>内製と外部調達　｜　万円 / 個</h3>
      <label>
        試算数量（個/週）
        <input
          type="number"
          min={1}
          max={999}
          value={volume || ""}
          onChange={(e) =>
            set(Math.min(999, Math.max(0, Math.floor(+e.target.value))))
          }
        />
      </label>
      <Table
        titles="比較項目 内製 外部調達"
        rows={[
          ["材料・操業／仕入", value(make.direct), value(buy?.direct)],
          [
            "担当人件費",
            value(make.labor),
            value(buy?.full ? buy.labor : undefined),
          ],
          ["維持・償却", value(make.fixed), "0.00"],
          [
            "総コスト（万円/個）",
            <b>{value(make.total)}</b>,
            <b>{value(buy?.total)}</b>,
          ],
          [
            "追加負担（万円/個）",
            value(make.additional),
            value(buy?.additional),
          ],
          [
            "追加採用",
            make.newWorkers + "人",
            buy ? buy.newWorkers + "人" : "—",
          ],
          [
            "新規設備取得",
            money(make.investment) + (make.feasible ? "" : "（設備上限超過）"),
            "不要",
          ],
          [
            "週次取引可能数量（推計）",
            "—",
            buy ? buy.covered + " / " + n + "個" : "—",
          ],
        ]}
      />
      {buy && buy.lines.length > 0 && (
        <small>
          参考仕入先：
          {buy.lines.map((q, i) => (
            <span key={q.company}>
              {i > 0 && " ・ "}
              <CompanyLink id={q.company} /> {q.count}個×{q.price}万円
            </span>
          ))}
          （試算で使用 {buy.usedPoints}pt）
        </small>
      )}
      {buy && (
        <div className="chainFactRow">
          <span>
            {buy.unitName ?? "新規人員"}　管理枠{" "}
            <b>
              {buy.points}/{buy.totalPoints}pt/週
            </b>
          </span>
          <span>
            他品目 {buy.reservedPoints}pt ・ 対象 {buy.usedPoints}pt
          </span>
          <span>
            給与配賦{" "}
            <b>
              {value(buy.full ? buy.wages : undefined)} / {value(buy.teamWages)}
              万円/週
            </b>
          </span>
        </div>
      )}
      <p>{sourcingRecommendation(comparison, g.cash)}</p>
      <small>
        総コストは対象人員の給与と設備の維持・償却を含む管理会計上の試算です。追加負担は既存人員の給与・既存設備の固定費を除きます。
        既存設備は他製品の計画使用枠を差し引き、追加分は小型設備で試算。材料は在庫原価または市場価格（材料の調達人件費は別）。
        調達の管理枠は他品目の予定負荷・直近実績を確保し、対象品目に使う管理ptに応じて給与を配賦。既存の対象・待機ユニットを利用し、新規人員は技能60・平均賃金で試算。外部は新規取引候補のある最大3社の参考スポット見積で、全量見込めない場合は総単価を表示しません。
        設備取得額は別途必要、実際の契約・供給を保証するものではありません。既存給与・固定費が自動的に減るわけではありません。
      </small>
      {!compact && (
        <>
          <Purchase name={facility(p)} />
          {!p.mat && <Purchase name={retail} />}
        </>
      )}
    </>
  );
}
export function AssetLedger() {
  const { g, dispatch } = useGame(),
    b = g.book;
  const rows = b?.weeks.slice(-13) ?? [];
  const cash =
    rows.reduce((v, r) => v + earnings(r).operating + r[A.Depreciation], 0) /
    Math.max(1, rows.length);
  const groups = [...holdings(b)];
  const allocation = facilityAllocation(g);
  const invested = groups.reduce((n, [, a]) => n + a.cost, 0);
  const [choice, set] = useState(retail),
    [assetTab, setAssetTab] = useState(0);
  return (
    <>
      <h3>設備・店舗　簿価 {money(b?.balance[A.Plant] ?? 0)}</h3>
      <p>
        維持費 {money(upkeep(b))}/週　前週操業費 {money(b?.running ?? 0)}
        （在庫原価に算入）　回収目安{" "}
        {cash > 0 && invested ? Math.ceil(invested / cash) + "週" : "—"}
      </p>
      <details className="assetNotes">
        <summary>維持費・回収目安の前提</summary>
        <small>
          保有分の取得額 ÷ 直近{rows.length}
          週の全社平均（営業利益＋償却費）。遊休中も維持費がかかります。
        </small>
      </details>
      <div className="tabs" aria-label="設備・店舗の表示切替">
        {["保有設備", "新規取得"].map((label, i) => (
          <button
            type="button"
            key={label}
            className={assetTab === i ? "on" : ""}
            aria-pressed={assetTab === i}
            onClick={() => setAssetTab(i)}
          >
            {label}
          </button>
        ))}
      </div>
      {assetTab === 0 && (
        <Table
          titles="区分 能力(pt/週) 前週稼働率 簿価(万円) 維持費/週 縮小・売却"
          rows={groups.map(([key, a]) => [
            key,
            a.capacity,
            Math.round((100 * a.used) / a.capacity) + "%",
            a.value,
            a.fee,
            [false, true].map((large) => {
              const matches = (x: NonNullable<typeof b>["equipment"][number]) =>
                x[2]?.key === key && x[2].capacity > 10 === large;
              const lot = b?.equipment.find(
                (x, i) =>
                  matches(x) &&
                  (allocation.shared == null || allocation.shared.includes(i)),
              );
              if (!lot)
                return b?.equipment.some(matches) ? (
                  <button key={String(large)} disabled>
                    {large ? "大型" : "小型"} 専用割当中
                  </button>
                ) : null;
              const price = Math.floor(lot[0] * 0.7);
              return (
                <button
                  key={String(large)}
                  disabled={!!b?.failed}
                  onClick={() => {
                    if (
                      confirm(
                        key +
                          "の能力を週" +
                          lot[2]!.capacity +
                          "pt縮小し、" +
                          money(price) +
                          "で売却しますか？",
                      )
                    )
                      dispatch({ type: "dispose", key, large });
                  }}
                >
                  −{lot[2]!.capacity}pt　{money(price)}
                </button>
              );
            }),
          ])}
        />
      )}
      {assetTab === 1 && (
        <div className="financeAssetPurchase">
          <label>
            投資対象
            <select value={choice} onChange={(e) => set(e.target.value)}>
              {[...new Set([retail, ...g.items.map(facility)])].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <Hint text={investmentTip(g, choice)} />
          <Purchase name={choice} />
        </div>
      )}
    </>
  );
}
const labels = {
  talk: "商談中",
  counter: "対案あり",
  pending: "成立",
  active: "履行中",
  expired: "満了",
  closed: "終了",
  rejected: "拒否",
};
export function Contracts() {
  const { g, dispatch, go } = useGame();
  const focus = useContext(ContractFocus);
  const [edit, set] = useState<Contract>();
  const [draft, revise] = useState<Contract>();
  const mine = g.controlledId ?? g.companies.length;
  const rows = g.economy.contracts
    .filter((d) => d.buyer === mine || d.seller === mine)
    .reverse()
    .sort((a, b) => Number(b.id === focus) - Number(a.id === focus));
  const [message, notice] = useState("");
  const partner = (d: Contract) => (d.buyer === mine ? d.seller : d.buyer);
  const product = (d: Contract) =>
    d.selection && d.selection.kind !== "category"
      ? selectionLabel(g, d.selection)
      : d.seller === mine
        ? (g.items[d.sku]?.name ?? g.items[d.item]?.name ?? "旧製品")
        : (g.economy.firms[d.seller]?.business?.inventory[d.sku]?.name ??
          (d.seller === g.companies.length
            ? g.homeView?.items[d.sku]?.name
            : undefined) ??
          g.items[d.item].name);
  return (
    <Panel title="継続契約・商談">
      {rows[0] && (
        <Hint
          text={adviceText(
            "契約先の信用・履行率と資金余力を比較しましょう。",
            product(rows[0]) +
              "は週" +
              rows[0].count +
              "個、" +
              rows[0].term +
              "週で総額" +
              rows[0].price * rows[0].term * rows[0].count +
              "万円の条件です。" +
              (rows[0].due
                ? "履行率は" + Math.round(100 * rateOf(rows[0])) + "%。"
                : "まだ履行実績がありません。"),
          )}
        />
      )}
      {message && (
        <article className="warn" role="alert">
          {message}
        </article>
      )}
      <article>
        調達・営業ユニットの仕入・卸売で期間を選ぶと、翌週〜翌々週の決算で回答が届きます。成立の翌週から自動履行します。　
        <button onClick={() => go("units")}>組織へ</button>
      </article>
      {rows.length ? (
        <Directory
          data={rows}
          limit={10}
          search={(d) =>
            (g.companies[partner(d)]?.name ?? g.homeView?.name ?? g.name) +
            product(d) +
            labels[d.status]
          }
          titles="取引先 品目 進捗 対応 単価(万円) 総目標(個/週) 契約(個/週) 直近スポット(個/週) 決済 残期間・満了 履行率 取引額(万円) 自社売上(万円) 自社粗利(万円) 未達理由・数量"
          row={(d) => {
            const action = (action: "close" | "accept" | "renew") => {
              try {
                dispatch({ type: "respond", id: d.id, action });
                notice("");
              } catch (e) {
                notice((e as Error).message);
              }
            };
            return [
              <CompanyLink id={partner(d)} />,
              (d.buyer === mine ? "仕入 " : "卸売 ") + product(d),
              labels[d.status],
              <>
                {d.status === "counter" && (
                  <button onClick={() => action("accept")}>対案承諾</button>
                )}
                {d.status === "expired" && (
                  <button onClick={() => action("renew")}>更新交渉</button>
                )}
                {["counter", "expired", "rejected"].includes(d.status) && (
                  <button
                    onClick={() => {
                      revise(d);
                      set(d);
                    }}
                  >
                    再交渉
                  </button>
                )}
                {["counter", "expired", "rejected", "talk"].includes(
                  d.status,
                ) && <button onClick={() => action("close")}>終了</button>}
              </>,
              d.price,
              revisionDraft(g, d)?.task.count ?? "—",
              d.count,
              (() => {
                const link = revisionDraft(g, d);
                return link
                  ? (g.units[link.index].trades?.reduce(
                      (n, r) =>
                        n +
                        (r.contract ||
                        (r.item ?? link.task.item) !== link.task.item
                          ? 0
                          : r.count),
                      0,
                    ) ?? 0)
                  : "—";
              })(),
              d.credit ? "翌週" : "即時",
              d.end
                ? Math.max(0, d.end - g.week + 1) + "週 / 第" + d.end + "週"
                : d.term + "週",
              d.due
                ? Math.round(rateOf(d) * 100) +
                  "% (" +
                  d.delivered +
                  "/" +
                  d.due +
                  ")"
                : "—",
              d.amount,
              d.seller === mine ? d.amount : "—",
              d.seller === mine ? d.profit : "—",
              <>
                {Object.entries(d.misses)
                  .map(([k, n]) => k + n + "個")
                  .join("・") ||
                  d.reason ||
                  "—"}
                {d.history?.some((h) => h.missing > 0) && (
                  <details>
                    <summary>直近の未達</summary>
                    {d.history
                      .filter((h) => h.missing > 0)
                      .map((h) => (
                        <div key={h.week}>
                          第{h.week}週 {h.missing}個 {h.reason}
                        </div>
                      ))}
                  </details>
                )}
              </>,
            ];
          }}
        />
      ) : (
        <article>商談・契約はまだありません。</article>
      )}
      {edit && (
        <Modal
          title={product(edit) + "　再交渉"}
          close={() => set(undefined)}
          ok="条件を提示"
          submit={(f) => {
            dispatch({
              type: "respond",
              id: edit.id,
              action: "revise",
              terms: {
                price: Number(f.get("price")),
                term: Number(f.get("term")),
              },
              count: Number(f.get("count")),
              credit: f.get("credit") === "1",
            });
            set(undefined);
          }}
        >
          {draft && (
            <Hint
              text={assignmentTip(
                g,
                draft.seller === mine ? draft.sku : draft.item,
                draft.buyer === mine ? 6 : 2,
                revisionDraft(g, draft)?.task.count ?? draft.count,
                draft.price,
                draft.term,
                draft.buyer === mine,
                0,
                0,
                0,
                undefined,
                revisionDraft(g, draft),
              )}
            />
          )}
          <label>
            単価（万円）
            <input
              name="price"
              type="number"
              min="1"
              required
              defaultValue={edit.price}
              onChange={(e) => revise({ ...draft!, price: +e.target.value })}
            />
          </label>
          <label>
            契約数量（総目標 {revisionDraft(g, edit)?.task.count}個/週）
            <input
              name="count"
              type="number"
              min="1"
              max={revisionDraft(g, edit)?.task.count ?? 999}
              required
              defaultValue={edit.count}
              onChange={(e) => revise({ ...draft!, count: +e.target.value })}
            />
          </label>
          <label>
            期間
            <select
              name="term"
              defaultValue={edit.term}
              onChange={(e) => revise({ ...draft!, term: +e.target.value })}
            >
              {[13, 26, 52].map((n) => (
                <option key={n} value={n}>
                  {n}週
                </option>
              ))}
            </select>
          </label>
          <label>
            決済
            <select name="credit" defaultValue={Number(edit.credit)}>
              <option value="0">即時</option>
              <option value="1">翌週</option>
            </select>
          </label>
        </Modal>
      )}
    </Panel>
  );
}
