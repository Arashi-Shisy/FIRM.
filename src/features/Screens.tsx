import { Overview, Tree, important, state } from "./Overview";
import { Delta, Gauge, ProductIcon, Mix, Crest } from "../components/Visual";
import { carrying } from "../engine/accounting";
import { Financials, Capital } from "./Financials";
import { useState } from "react";
import { Directory } from "../components/Directory";
import { ProductMarkets } from "./ProductMarkets";
import { Personnel } from "./Personnel";
import { banks } from "../engine/economy";
import {
  Activity,
  Building2,
  ChartNoAxesCombined,
  Landmark,
  Users,
  Plus,
  ArrowRight,
} from "lucide-react";
import { roles, materials, skill, type Item } from "../engine";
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
function Prices({ data }: { data: ReturnType<typeof offers> }) {
  const [start, move] = useState(0);
  return (
    <>
      {data.slice(start, start + 8).map((c) => (
        <div key={c.company}>
          <Crest name={c.name} />
          {c.name}　<b>{c.price}</b>
        </div>
      ))}
      {data.length > 8 && (
        <div>
          <button disabled={!start} onClick={() => move(start - 8)}>
            前へ
          </button>{" "}
          {start + 1}–{Math.min(start + 8, data.length)} / {data.length}{" "}
          <button
            disabled={start + 8 >= data.length}
            onClick={() => move(start + 8)}
          >
            次へ
          </button>
        </div>
      )}
    </>
  );
}
export const bill = (p: Item) =>
  materials(p)
    .map((x) => x.name + " × " + x.count)
    .join("、");
function Units() {
  const { g, open } = useGame();
  return (
    <Panel
      title="ユニット稼働状況"
      action={
        <button className="primary" onClick={() => open({ kind: "team" })}>
          <Plus />
          ユニット新設
        </button>
      }
    >
      <Directory
        data={g.units}
        search={(u) =>
          u.name + " " + roles[u.role] + " " + (u.task?.label ?? "")
        }
        titles="ユニット 部門 人数 能力 割当 直近の結果 操作"
        row={(u, index) => [
          <button
            className="entity"
            onClick={() => open({ kind: "team", index })}
          >
            {u.name}
          </button>,
          <RoleBadge role={u.role} />,
          u.ids.length,
          <Rating value={skill(g, u)} />,
          u.task?.role === 2
            ? u.task.label + "　週" + u.task.count + "個まで"
            : u.task?.label || "未割当",
          <span
            className={state(u) === 2 ? "warn" : state(u) === 0 ? "enough" : ""}
          >
            {u.task?.role === 0 && !u.task.done && (
              <Gauge value={u.task.progress ?? 0} />
            )}
            {u.status || "待機中"}
          </span>,
          <>
            <button
              disabled={!u.ids.length}
              className={u.task || !u.ids.length ? "" : "primary"}
              onClick={() => open({ kind: u.task ? "release" : "task", index })}
            >
              {u.task ? "解除" : "割当"}
            </button>
            {u.task &&
              u.task.role !== 4 &&
              !(u.task.role === 0 && u.task.done) && (
                <button onClick={() => open({ kind: "task", index })}>
                  割当編集
                </button>
              )}
            {u.task?.role === 0 && u.task.done && (
              <button
                onClick={() => {
                  const t = u.task;
                  if (t?.role !== 0) return;
                  const id = g.items[t.item].own
                    ? t.item
                    : g.items.findIndex((x) => x.own && x.name === t.name);
                  if (id >= 0)
                    open({
                      kind: "pick",
                      step: {
                        label: "製品生産",
                        role: 1,
                        target: id,
                        category: g.items.findIndex(
                          (x) => x.name === g.items[id].category,
                        ),
                        specific: true,
                        test: (a) => a.role === 1 && a.item === id,
                      },
                    });
                }}
              >
                生産へ
              </button>
            )}
            <button onClick={() => open({ kind: "team", index })}>編成</button>
            <button onClick={() => open({ kind: "deleteTeam", index })}>
              削除
            </button>
          </>,
        ]}
      />
    </Panel>
  );
}
export function Screens({ page, next }: { page: number; next: () => void }) {
  const { g, open, go, dispatch } = useGame();
  const [detail, show] = useState<number>();
  const selected = detail == null ? undefined : g.items[detail];
  const prior = g.history.at(-2);
  const staff = g.people.filter((p) => p.hired),
    last = g.history.at(-1),
    recent = g.history.slice(-13),
    history = g.history.slice().reverse();
  switch (page) {
    case 0: {
      const needs = !staff.length
        ? 0
        : !g.units.length
          ? 1
          : g.units.some((u) => !u.task)
            ? 2
            : 3;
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
          {needs < 3 ? (
            <div className="hint">
              <ArrowRight />
              {
                [
                  "労働市場で最初の従業員を雇いましょう。",
                  "従業員を選んでユニットを新設しましょう。",
                  "未割当のユニットに仕事を割り当てましょう。",
                  "次週に進むと、割り当てた仕事が実行されます。",
                ][needs]
              }
              <aside />
              <button
                disabled={!!g.book?.failed}
                onClick={
                  [
                    () => go(1),
                    () => open({ kind: "team" }),
                    () => go(2),
                    next,
                  ][needs]
                }
              >
                {["採用へ", "新設へ", "ユニットへ", "次週へ"][needs]}
              </button>
            </div>
          ) : (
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
              第{((g.week - 1) % 13) + 1}週 / 13
            </div>
          )}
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
          <Overview />
          <Units />
        </>
      );
    }
    case 1:
      return <Personnel />;
    case 2:
      return (
        <>
          <Units />
          <Tree />
          <Panel
            title="仕事の種類"
            action={<button onClick={() => go(1)}>従業員を雇う</button>}
          >
            <Table
              titles="部門 担当範囲"
              rows={roles.map((_, i) => [
                <RoleBadge role={i} />,
                [
                  "自社製品の開発・改良",
                  "素材・製品の生産",
                  "1社から仕入れ、または1社へ売却",
                  "複数の商品を扱う1店舗の運営",
                  "労働市場の調査",
                  "製品広告・企業広告・IR",
                ][i],
              ])}
            />
          </Panel>
        </>
      );
    case 3:
      return (
        <Panel title="製品・在庫">
          <Mix
            parts={["素材", "部品", "自社製品", "仕入製品"].map((label, i) => [
              label + "（個）",
              g.items.reduce(
                (n, p) =>
                  n +
                  ((p.component ? 1 : p.mat ? 0 : p.own ? 2 : 3) === i
                    ? (p.qty ?? 0)
                    : 0),
                0,
              ),
            ])}
          />
          {selected && detail != null && (
            <Modal
              title={selected.name + "　取引先"}
              close={() => show(undefined)}
            >
              <p>
                在庫 {selected.qty ?? 0} 個　評価額 {money(carrying(selected))}
              </p>
              {selected.weekly && (
                <p>
                  前週販売 {selected.weekly.sold} 個　売上{" "}
                  {money(selected.weekly.revenue)}
                </p>
              )}
              {!selected.own && (
                <>
                  <h3>仕入先・単価（万円）</h3>
                  <Prices data={offers(g, detail, true)} />
                </>
              )}
              <div className="directory">
                {[true, false].map((buy) =>
                  buy && selected.own ? null : (
                    <button
                      type="button"
                      key={String(buy)}
                      onClick={() => {
                        show(undefined);
                        open({
                          kind: "pick",
                          step: {
                            label: buy ? "仕入" : "売却",
                            target: detail,
                            category: detail,
                            role: 2,
                            buy,
                            specific: true,
                            test: (t) =>
                              t.role === 2 &&
                              t.item === detail &&
                              t.buy === buy,
                          },
                        });
                      }}
                    >
                      {buy ? "仕入" : "売却"}を割当
                    </button>
                  ),
                )}
              </div>
              <h3>売却先・単価（万円）</h3>
              <Prices data={offers(g, detail, false)} />
            </Modal>
          )}
          <Directory
            data={g.items}
            search={(p) => p.name + " " + (p.category ?? "")}
            order={{ 在庫順: (p) => p.qty ?? 0, 品質順: (p) => p.q }}
            titles="品目 区分 在庫 前週販売 前週売上 基準価格 原価/個 在庫評価額 品質 在庫品質 生産技能 広告効果 生産に必要なもの"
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
                    ? p.category + " v" + p.version
                    : "他社製品",
              p.qty || 0,
              p.weekly?.sold ?? "—",
              p.weekly ? money(p.weekly.revenue) : "—",
              money(p.price),
              p.cost ? money(p.cost) : "—",
              money(carrying(p)),
              <Rating value={p.q} />,
              <Rating value={p.qty ? p.quality : undefined} />,
              <Rating value={p.batch} />,
              p.ad || 0,
              p.component || p.own ? bill(p) : p.mat ? "2 万円" : "仕入のみ",
            ]}
          />
        </Panel>
      );
    case 4:
      return (
        <>
          <ProductMarkets />
          <Panel title="品目別の取引先　｜　今週の単価（万円 / 個）">
            <div className="partner-list">
              <Directory
                data={g.items}
                limit={6}
                search={(p) => p.name}
                titles="品目 仕入先（生産企業・安い順） 売却先（買取企業・高い順）"
                row={(p, i) => [
                  <>
                    <ProductIcon p={p} />
                    {p.name}
                  </>,
                  ...[true, false].map((buy) =>
                    p.own && buy ? (
                      "自社生産"
                    ) : (
                      <Prices key={i + "-" + buy} data={offers(g, i, buy)} />
                    ),
                  ),
                ]}
              />
            </div>
          </Panel>
          <Panel title="取引先　｜　基準価格に対する今週の相場">
            <Directory
              data={g.companies}
              search={(c) => c.name}
              titles="企業名 価格倍率"
              row={(c) => [
                <>
                  <Crest name={c.name} />
                  {c.name}
                </>,
                c.rate + "%",
              ]}
            />
          </Panel>
          <Panel title={"株式市場　｜　自社株価指数 " + g.stock}>
            {recent.length > 1 ? (
              <Chart
                data={recent.map((r) => r.stock)}
                labels={["第" + recent[0].week + "週", "前週"]}
              />
            ) : (
              <article>決算後に推移を表示</article>
            )}
          </Panel>
          <Panel title="市場への発信">
            <Table
              titles="週 IR"
              rows={history.flatMap((x) =>
                x.log
                  .filter((l) => l.includes("市場に発信"))
                  .map((l) => [x.week, l]),
              )}
            />
          </Panel>
        </>
      );
    case 5:
      return (
        <>
          <Financials />
          <Capital />
          <Panel title="銀行">
            <article>
              現預金　{money(g.cash)}　借入残高　{money(g.debt)}　週利
              {((g.economy.rate - 3 * g.economy.bank) / 100).toFixed(2)}
              %（万円単位で切り上げ）<p>借入限度額 5,000 万円</p>
              <label>
                借入先（完済後に変更可）
                <select
                  disabled={g.debt > 0 || !!g.book?.failed}
                  value={g.economy.bank}
                  onChange={(e) =>
                    dispatch({ type: "lender", id: +e.target.value })
                  }
                >
                  {banks.map((b, i) => (
                    <option key={b} value={i}>
                      {b}　週利 {((g.economy.rate - 3 * i) / 100).toFixed(2)}%
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="primary"
                disabled={!!g.book?.failed}
                onClick={() => open({ kind: "loan" })}
              >
                借り入れる
              </button>
              <button
                disabled={!!g.book?.failed}
                onClick={() => open({ kind: "repay" })}
              >
                返済する
              </button>
            </article>
          </Panel>
          <Panel
            title={
              <span>
                資金繰り　｜　年俸総額{" "}
                <Salary weekly={staff.reduce((a, p) => a + p.salary, 0)} />
              </span>
            }
          >
            <Table
              titles="週 売上 給与支払額 利息 純利益 期末現金"
              rows={history.map((x) => [
                x.week,
                ...[x.sales, x.wages, x.interest].map(money),
                x.accrual ? money(x.net) : "—",
                money(x.cash),
              ])}
            />
          </Panel>
        </>
      );
    default:
      return history.length
        ? history.map((x) => (
            <Panel
              key={x.week}
              title={
                "第 " +
                x.week +
                " 週　売上 " +
                money(x.sales) +
                (x.accrual ? "　純利益 " : "　収支 ") +
                money(x.net)
              }
            >
              <article>
                {x.log.filter(important).map((l, i) => (
                  <div
                    className={l.includes("完了") ? "enough" : "warn"}
                    key={i}
                  >
                    {l}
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
                        <div key={i}>{l}</div>
                      ))}
                  </details>
                )}
              </article>
            </Panel>
          ))
        : "次週に進むと報告が届きます。";
  }
}
