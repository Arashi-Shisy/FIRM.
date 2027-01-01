import {
  employeeRoleObservation,
  observationLabel,
  observationValue,
  viewerCompany,
} from "../engine/personnelKnowledge";
import { retailCoefficient } from "../engine/retailCoefficients";
import {
  selectableProducts,
  selectionKey,
  selectionLabel,
  type ProductSelection,
} from "../engine/productTrade";
import { productionCoefficient } from "../engine/productionCoefficients";
import {
  automaticSize,
  laborOutput,
  lineChoice,
  spareLots,
} from "../engine/facilities";
import { lines } from "../engine/portfolio";
import { ItemSelect } from "../components/ItemSelect";
import { field } from "../engine/catalog";
import { isTrade, tradePoints } from "../engine/types";
import { bankTip, assignmentTip, productTip } from "./advice";
import { Desk } from "./Guide";
import { useContext } from "react";
import { Hint } from "./Guide";
import { itemAt } from "../engine/lifecycle";
import { awareness, fame, releases } from "../engine/publicity";
import { Recruitment } from "./Recruitment";
import { facility, retail, operatingCost } from "../engine/facilities";
import { InvestmentChoice } from "./TradeAssets";
import {
  forecast,
  maxPerformance,
  stage,
  difficulty,
  direction,
  budgets,
  type Effort,
} from "../engine/design";
import { ChoiceTable } from "../components/Comparison";
import { OfferComparison, OfferDetails } from "./OfferComparison";
import { managerOf } from "../engine/economy";
import { useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import {
  groups,
  roles,
  roleOrder,
  skill,
  type Task,
  type Role,
} from "../engine";
import {
  useGame,
  Modal,
  Select,
  Rating,
  Table,
  Field,
  money,
  type Popup,
  type Step,
} from "../components/ui";
import { bill } from "./Screens";
import { contractTargetLabel, offers } from "../engine/partners";
function ids(f: FormData) {
  return f.getAll("ids").map(Number);
}
function Pick({ step }: { step: Step }) {
  const { g, open, go } = useGame();
  const pool = g.units
    .map((u, i) => ({ u, i }))
    .filter(({ u }) => u.role === step.role);
  const idle = pool.filter(({ u }) => !u.task && u.ids.length),
    busy = pool.filter(({ u }) => u.task);
  const needsProduct =
    step.role === 1 &&
    !g.items[step.target].mat &&
    !g.items.some((p) => p.own && p.category === g.items[step.category].name);
  return (
    <Modal
      title={
        (step.shared ? "全社" : g.items[step.target].name) + "　" + step.label
      }
      close={() => open(null)}
    >
      <Hint text={productTip(g, step.target)} />
      {needsProduct ? (
        <>
          <p>先にこのカテゴリの自社製品を開発してください。</p>
          <button
            type="button"
            onClick={() =>
              open({
                kind: "pick",
                step: {
                  ...step,
                  role: 0,
                  label: "開発・改良",
                  test: (t) => t.role === 0 && t.item === step.category,
                },
              })
            }
          >
            開発ユニットを選択
          </button>
        </>
      ) : (
        <>
          {(step.role === 2 || step.role === 6) && (
            <div>
              <b>
                {step.buy ? "仕入先（生産・卸売企業）" : "卸売先（買取企業）"}
              </b>
              <OfferComparison
                rows={offers(g, step.target, !!step.buy)}
                buy={!!step.buy}
              />
            </div>
          )}
          <p>{roles[step.role]}ユニットを選択</p>
          {idle.length ? (
            idle.map(({ u, i }) => (
              <button
                type="button"
                className="candidate"
                key={i}
                onClick={() => open({ kind: "task", index: i, step })}
              >
                <b>{u.name}</b>
                <small>
                  実効能力(点) <Rating value={skill(g, u)} />　{u.ids.length} 名
                </small>
                <ChevronRight />
              </button>
            ))
          ) : (
            <p>待機中のユニットはありません。</p>
          )}
          <button type="button" onClick={() => open({ kind: "team", step })}>
            <Plus />
            ユニット新設
          </button>
          {busy.length > 0 && <p>割当中</p>}
          {busy.map(({ u, i }) => {
            const rows = lines(u.task);
            const pos = rows.findIndex((t) => step.test(t));
            const target = pos < 0 ? u.task : rows[pos];
            return (
              <div className="busy" key={i}>
                <div>
                  <b>{u.name}</b>
                  <small>{target?.label}</small>
                </div>
                {rows.length > 0 && pos < 0 ? (
                  <button
                    type="button"
                    onClick={() =>
                      open({ kind: "task", index: i, line: rows.length, step })
                    }
                  >
                    品目追加
                  </button>
                ) : isTrade(target) && target.contractId ? (
                  <button
                    type="button"
                    onClick={() => {
                      open(null);
                      go("contracts");
                    }}
                  >
                    契約一覧
                  </button>
                ) : (
                  <>
                    {step.test(target!) &&
                      u.task &&
                      u.task.role !== 4 &&
                      !(u.task.role === 0 && u.task.done) && (
                        <button
                          type="button"
                          onClick={() =>
                            open({
                              kind: "task",
                              index: i,
                              line: pos < 0 ? undefined : pos,
                            })
                          }
                        >
                          割当編集
                        </button>
                      )}
                    {step.test(target!) ? (
                      <button
                        type="button"
                        onClick={() =>
                          open({
                            kind: "release",
                            index: i,
                            line: pos < 0 ? undefined : pos,
                          })
                        }
                      >
                        解除
                      </button>
                    ) : (
                      <small>他の工程</small>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </>
      )}
    </Modal>
  );
}
export function Management({ popup }: { popup: Popup }) {
  const { g, open, dispatch } = useGame();
  const { kind, index, step } = popup,
    close = () => open(null);
  if (kind === "pick") return <Pick step={step!} />;
  if (kind === "task" && g.units[index!].role === 4)
    return <Recruitment index={index!} target={popup.recruitTarget} />;
  if (kind === "task")
    return (
      <Assignment
        key={index + "/" + popup.line}
        index={index!}
        step={step}
        line={popup.line ?? 0}
      />
    );
  if (kind === "deleteTeam") {
    const u = g.units[index!];
    return (
      <Modal
        title="ユニット削除"
        size="compact"
        close={close}
        ok="削除する"
        submit={() => {
          dispatch({ type: "deleteTeam", index: index! });
          close();
        }}
      >
        「{u.name}
        」を削除します。所属する従業員は未配属になり、雇用は継続します。
        {u.task && (
          <p>
            「{u.task.label}」の割当を解除します。進行中の開発は進捗を失います。
          </p>
        )}
      </Modal>
    );
  }
  if (kind === "release") {
    const u = g.units[index!];
    return (
      <Modal
        title="割当解除"
        size="compact"
        close={close}
        ok="解除する"
        submit={() => {
          dispatch({ type: "release", index: index!, line: popup.line });
          close();
        }}
      >
        {u.name} ／{" "}
        {popup.line == null
          ? lines(u.task).length > 1
            ? "全担当品目"
            : u.task?.label
          : lines(u.task)[popup.line]?.label}
        <p>
          {u.task?.role === 4
            ? "募集を終了し、応募・交渉の進捗を破棄します。採用済みの社員は残ります。"
            : "この仕事を停止します。進行中の開発は進捗を失います。"}
        </p>
      </Modal>
    );
  }
  if (kind === "team") {
    const source = popup.copyLine == null ? undefined : g.units[popup.copyLine];
    const copy = source && { ...source, ids: [] };
    const quote =
      copy &&
      lineChoice(
        { ...g, units: [...g.units, copy] },
        copy,
        copy.facilityLine ?? "small",
      );
    const u = index == null ? undefined : g.units[index];
    return (
      <Modal
        title={
          (source ? source.name + "を複製" : u?.name) ||
          (popup.parent == null
            ? "ユニット新設"
            : g.economy.groups[popup.parent].name + " に新設")
        }
        close={close}
        ok={u ? "編成を更新" : "新設"}
        submit={(f) => {
          const role =
            source?.role ??
            u?.role ??
            step?.role ??
            (Number(f.get("role")) as Role);
          dispatch({
            type: "team",
            parent: popup.parent,
            copyLine: popup.copyLine,
            buy: !!quote && !quote.available,
            index,
            role,
            name: String(f.get("unitName")),
            ids: ids(f),
          });
          if (step && ids(f).length)
            open({ kind: "task", index: g.units.length, step });
          else close();
        }}
      >
        <label>
          ユニット名（空欄で自動命名）
          <input name="unitName" maxLength={30} defaultValue={u?.name} />
        </label>
        {quote ? (
          <p>
            生産品目・週産上限・在庫目標を引き継ぎます。未配属の社員を選択してください。設備{" "}
            {quote.capacity}pt/週 ・{" "}
            {quote.available
              ? "保有設備を割当（0万円）"
              : quote.cost + "万円で購入・割当"}
          </p>
        ) : (
          <p>
            0人でも保存できます。全員を外すと割当が解除され、進行中の開発は進捗を失います。
          </p>
        )}
        <TeamMembers unit={u} step={step} copying={!!source} />
      </Modal>
    );
  }
  const loan = kind === "loan",
    max = loan ? 5000 - g.debt : Math.min(g.debt, g.cash);
  return (
    <Modal
      title={loan ? "借入" : "返済"}
      size="compact"
      close={close}
      ok={max > 0 ? "確定" : undefined}
      submit={(f) => {
        dispatch({
          type: "bank",
          amount: Number(f.get("amount")) * (loan ? 1 : -1),
        });
        close();
      }}
    >
      {max > 0 ? (
        <BankAmount loan={loan} max={max} />
      ) : loan ? (
        "限度額に達しました"
      ) : (
        "返済できる残高がありません"
      )}
    </Modal>
  );
}
function TeamMembers({
  copying,
  unit,
  step,
}: {
  copying?: boolean;
  unit?: import("../engine").Unit;
  step?: Step;
}) {
  const { g } = useGame();
  const [role, setRole] = useState(
    copying ? 1 : (unit?.role ?? step?.role ?? 0),
  );
  const rows = g.people.flatMap((p, id) =>
    p.hired && !managerOf(g, id) && (!p.unit || p.unit === unit?.name)
      ? [{ p, id }]
      : [],
  );
  return (
    <>
      {!unit &&
        !copying &&
        (step ? (
          <p>{roles[step.role]}部門</p>
        ) : (
          <Select
            name="role"
            label="部門"
            options={roles}
            value={role}
            onChange={(n) => setRole(n as Role)}
          />
        ))}
      <ChoiceTable
        rows={rows}
        keyOf={(r) => r.id}
        search={(r) => r.p.name}
        label="メンバー"
        name="ids"
        initial={unit?.ids}
        multiple
        columns={[
          { label: "氏名", left: true, value: (r) => r.p.name },
          ...roleOrder.map((i) => ({
            label: roles[i],
            value: (r: (typeof rows)[number]) =>
              observationValue(
                employeeRoleObservation(g, viewerCompany(g), r.id, i),
              ),
            cell: (r: (typeof rows)[number]) =>
              observationLabel(
                employeeRoleObservation(g, viewerCompany(g), r.id, i),
              ),
            emphasis: i === role,
          })),
          { label: "年収(万円)", value: (r) => r.p.salary * 52 },
        ]}
      />
    </>
  );
}
function storePrices(
  p: import("../engine").Item,
  rate: number,
  g: import("../engine").Game,
) {
  if (p.life?.price) return [p.life.price, p.life.price];
  const prices = p.origins?.length
    ? p.origins.map((l) => itemAt(g, l)?.price ?? p.price)
    : [p.price];
  const applied = prices.map((base) =>
    Math.max(1, Math.round((Math.max(base, p.cost ?? 0) * rate) / 100)),
  );
  return [Math.min(...applied), Math.max(...applied)];
}
function Assignment({
  index,
  step,
  line,
}: {
  index: number;
  step?: Step;
  line: number;
}) {
  const { g, open, dispatch } = useGame();
  const { items, companies } = g,
    unit = g.units[index],
    role = unit.role;
  const rows = lines(unit.task);
  const current = rows.length ? rows[line] : unit.task;
  const [reserve, setReserve] = useState<number | "auto" | undefined>(
    rows[line]?.safety ?? (rows[line] ? undefined : "auto"),
  );
  const { go } = useGame();
  const [agreed, setAgreed] = useState<number>();
  const [term, changeTerm] = useState(0);
  const [limit, cap] = useState(
    current?.role === 1 ? current.target : undefined,
  );
  const [stock, setStock] = useState(
    current?.role === 1 ? current.stock : undefined,
  );
  const [install, setInstall] = useState<"small" | "large" | "">();
  const trade = isTrade(current) ? current : undefined;
  const [selection, setSelection] = useState<ProductSelection | undefined>(
    trade?.selection,
  );
  const store = current?.role === 3 ? current : undefined;
  const [storeRate, setStoreRate] = useState(String(store?.rate ?? 130));
  const [storeItems, setStoreItems] = useState<number[]>(
    store?.list ?? (step ? [step.target] : []),
  );
  const [storeSelections, setStoreSelections] = useState<
    Record<number, ProductSelection[]>
  >(store?.selections ?? {});
  const ad = current?.role === 5 ? current : undefined;
  const dev = current?.role === 0 ? current : undefined;
  const predecessor = dev?.predecessor ?? step?.predecessor;
  const [prepareLaunch, setPrepareLaunch] = useState(
    dev ? !!dev.prepareLaunch : true,
  );
  const [focus, aim] = useState(dev?.focus ?? 0),
    [effort, choose] = useState<Effort>(dev?.effort ?? 1);
  const groupList = Object.entries(groups).map(([key, s]) => [
    ...s.split(" "),
    ...items.filter((p) => !p.own && p.group === key).map((p) => p.name),
  ]);
  const [group, setGroup] = useState(
    dev
      ? items[dev.item].own
        ? groupList.length
        : groupList.findIndex((a) => a.includes(items[dev.item].name))
      : step?.specific
        ? groupList.length
        : step
          ? groupList.findIndex((a) => a.includes(items[step.category].name))
          : 0,
  );
  const buy = Number(role === 6),
    [chosenCompany, setCompany] = useState<number | undefined>(trade?.company),
    [mode, setMode] = useState<number>(ad?.mode ?? (step?.shared ? 1 : 0));
  const [selected, setSelected] = useState<number | undefined>(current?.item);
  const matches = (i: number) =>
    !step ||
    i === step.target ||
    (!step.specific && items[i].category === items[step.category].name);
  const options = items.map((p, i) => {
    if (
      p.life?.launch &&
      p.launched == null &&
      (role === 0 || (role === 5 && p.life.launch.announced == null))
    )
      return null;
    const label = p.name + "　(" + (p.qty || 0) + " 個)";
    if (
      p.life?.salesEnd != null ||
      ((role === 1 || role === 0) && p.life?.productionEnd != null)
    )
      return null;
    if (role === 3) {
      if (p.mat) return null;
      return p.name; // price and stock are shown in separate comparison columns.
    }
    if (role === 0)
      return (predecessor == null || p.name === items[predecessor].category) &&
        (!step || i === step.target) &&
        (groupList[group] ? groupList[group].includes(p.name) : p.own)
        ? p.name
        : null;
    if (role === 1)
      return (p.mat || p.own) &&
        (!step || (items[step.target].mat ? i === step.target : matches(i)))
        ? p.name +
            " ← " +
            (p.mat && !p.component ? money(operatingCost(p)) : bill(p))
        : null;
    if (role === 2 || role === 6)
      return !rows.some((t, j) => j !== line && t.item === i) &&
        (step && buy ? i === step.target : matches(i)) &&
        !(buy && p.own)
        ? label
        : null;
    return !p.mat && matches(i) ? label : null;
  });
  const item =
    selected != null && options[selected] != null
      ? selected
      : options.findIndex(Boolean);
  const p = items[item];
  const productionUnit =
    role === 1 && p
      ? {
          ...unit,
          facilityLine:
            install ||
            (current ? unit.facilityLine : automaticSize(g, unit, facility(p))),
        }
      : unit;
  const [investment, fund] = useState(dev?.investment ?? budgets[effort].fee);
  const [goal, targetQ] = useState(dev?.goal);
  const keep = dev?.item === item;
  const proposal = {
    ...(keep ? dev : {}),
    role: 0 as const,
    label: "開発",
    item,
    predecessor,
    focus,
    effort,
    investment: investment || budgets[effort].fee,
    goal,
  };
  const spec =
    role === 0 && p
      ? forecast(g, proposal, skill(g, unit, item), unit.ids.length)
      : undefined;
  const weeks = spec?.weeks ?? 0;
  const ir = role === 5 && mode === 2 ? releases(g) : [];
  const [count, setCount] = useState(trade?.count ?? 10),
    [margin, setMargin] = useState(trade?.margin ?? 20);
  const candidates =
    role === 2 || role === 6
      ? offers(g, item, !!buy, skill(g, unit, item), count, margin, selection)
      : [];
  const productChoices =
    (role === 2 || role === 6) && p && !p.mat && !p.own
      ? selectableProducts(g, item, !!buy, selection)
      : [];
  const [backups, setBackups] = useState<(number | undefined)[]>(
    trade?.backups ?? [],
  );
  const [priceLimit, setPriceLimit] = useState(trade?.priceLimit);
  const company =
    candidates.find((c) => c.company === chosenCompany)?.company ??
    candidates.find(
      (c) => c.accepted && c.capacity >= count && c.staffing.candidates > 0,
    )?.company ??
    candidates.find(
      (c) => c.accepted && c.capacity > 0 && c.staffing.candidates > 0,
    )?.company ??
    candidates.find((c) => c.accepted && c.capacity >= count)?.company ??
    candidates.find((c) => c.accepted && c.capacity)?.company ??
    candidates[0]?.company;
  const secondary = backups.filter(
    (id): id is number =>
      id != null && id !== company && candidates.some((c) => c.company === id),
  );
  const deal = candidates.find((c) => c.company === company);
  const desk = useContext(Desk);
  const [price, setPrice] = useState<{ key: string; n: number }>();
  const key = item + "/" + company + "/" + buy;
  const [budget, spend] = useState(ad?.budget ?? 5),
    [duration, runFor] = useState(ad?.duration ?? 13);
  const modes = ["製品広告", "企業広告", "IR発信"];
  function build(f: FormData): Task {
    const name = String(f.get("name") || "").trim();
    switch (role) {
      case 0:
        if (!p) throw Error("更新できる自社製品がありません");
        return p.own
          ? {
              role,
              item,
              effort,
              focus,
              investment,
              goal,
              label: p.name + " 改良",
            }
          : {
              role,
              item,
              name,
              ...(predecessor == null ? {} : { predecessor }),
              ...(prepareLaunch ? { prepareLaunch: true } : {}),
              focus,
              investment,
              goal,
              effort,
              label: name + " 開発・" + direction(focus),
            };
      case 1:
        return {
          role,
          item,
          label: p.name + " 生産",
          ...(f.get("target") ? { target: Number(f.get("target")) } : {}),
          ...(f.get("stock") ? { stock: Number(f.get("stock")) } : {}),
        };
      case 6:
      case 2:
        return {
          role,
          item,
          company,
          backups: secondary,
          priceLimit,
          safety: buy ? reserve : undefined,
          buy: !!buy,
          count,
          margin,
          ...(selection ? { selection } : {}),
          credit: f.get("settle") === "credit",
          label:
            (companies[company]?.name ?? "本社") +
            " / " +
            p.name +
            (selection ? "（" + selectionLabel(g, selection) + "）" : "") +
            (buy ? " 仕入" : " 売却") +
            (f.get("settle") === "credit" ? "（翌週決済）" : ""),
        };
      case 3: {
        const list = ids(f);
        if (!list.some(matches)) throw Error("対象商品を選択してください");
        const selections = Object.fromEntries(
          list
            .filter((i) => !items[i].own && storeSelections[i]?.length)
            .map((i) => [i, storeSelections[i]]),
        );
        return {
          role,
          name,
          list,
          ...(Object.keys(selections).length ? { selections } : {}),
          rate: Number(f.get("rate")),
          label:
            name +
            " / " +
            list.map((i) => items[i].name).join("・") +
            (Object.keys(selections).length ? "（製品指定あり）" : ""),
        };
      }
      case 4:
        throw Error("採用活動を設定してください");
      case 5: {
        const budget = Number(f.get("budget")),
          duration = Number(f.get("duration"));
        if (mode === 0 && !p) throw Error("対象製品を選択してください");
        if (mode === 0)
          return {
            role,
            mode,
            budget,
            duration,
            item,
            label: modes[0] + " " + p.name,
          };
        if (mode === 1)
          return { role, mode, budget, duration, label: modes[1] };
        const message = String(f.get("message"));
        const event = ir.find((r) => r.key === message);
        if (!event) throw Error("未発信の経営イベントがありません");
        return {
          role,
          mode: 2,
          budget,
          message,
          label: modes[2] + " " + event.text,
        };
      }
    }
  }
  const itemSelect = (label: string) => {
    const Choice = role === 0 ? Select : ItemSelect;
    const select = (
      <Choice
        items={items}
        name="item"
        label={label}
        options={options}
        value={item}
        onChange={(id) => {
          setSelected(id);
          setSelection(undefined);
          setBackups([]);
          setPriceLimit(undefined);
          if (role === 1 && facility(p) !== facility(items[id]))
            setInstall(undefined);
          setCompany(undefined);
        }}
      />
    );
    return role === 0 ? select : <div className="grid">{select}</div>;
  };
  return (
    <Modal
      title={unit.name + (current ? "　割当編集" : "　タスク割当")}
      close={() => open(null)}
      ok={current ? "変更を保存" : "割り当てる"}
      submit={(f) => {
        const task = build(f);
        if (step && !step.test(task)) throw Error("工程と割当が一致しません");
        const size = f.get("install");
        dispatch({
          type: unit.task ? "editTask" : "assign",
          ...(rows.length ? { line } : {}),
          task,
          index,
          ...(size === "small" || size === "large" ? { install: size } : {}),
          ...((role === 2 || role === 6) && term
            ? {
                terms: {
                  term,
                  count: agreed ?? count,
                  price: Number(f.get("price")),
                },
              }
            : {}),
        });
        open(null);
      }}
    >
      {rows.length > 0 && (
        <>
          <p>
            全品目共有　週{tradePoints(skill(g, unit))}pt ・ 前週使用
            {unit.managed ?? 0}pt ・ 残り
            {Math.max(0, tradePoints(skill(g, unit)) - (unit.managed ?? 0))}pt
          </p>
          <div className="tabs">
            {rows.map((r, j) => (
              <button
                key={r.item}
                type="button"
                aria-pressed={line === j}
                onClick={() => {
                  if (r.contractId) {
                    open(null);
                    go("contracts");
                  } else open({ kind: "task", index, line: j });
                }}
              >
                {items[r.item].name}{" "}
                {unit.usage?.[r.item] ??
                  (rows.length === 1 ? (unit.managed ?? 0) : 0)}
                pt{r.contractId ? " 契約" : ""}
              </button>
            ))}
            {line < rows.length && (
              <button
                type="button"
                onClick={() => open({ kind: "task", index, line: rows.length })}
              >
                品目追加
              </button>
            )}
            {current && rows.length > 1 && (
              <button
                type="button"
                onClick={() => open({ kind: "release", index, line })}
              >
                この品目を解除
              </button>
            )}
          </div>
        </>
      )}
      {desk && (
        <Hint
          text={assignmentTip(
            g,
            item,
            role,
            role === 1 ? (limit ?? (p?.weekly?.made || 8)) : count,
            term && price?.key === key ? price.n : (deal?.price ?? 0),
            term,
            !!buy,
            budget,
            duration,
            mode,
            spec,
            role === 0
              ? { index, task: proposal }
              : role === 1 && p
                ? {
                    index,
                    task: {
                      role: 1,
                      label: p.name,
                      item,
                      target: limit,
                      stock,
                    },
                    install:
                      install ??
                      (spareLots(g, facility(p), unit) || current
                        ? ""
                        : "small"),
                  }
                : (role === 2 || role === 6) && deal
                  ? {
                      index,
                      line,
                      contractCount: term ? (agreed ?? count) : 0,
                      task: {
                        role,
                        label: p.name,
                        item,
                        company,
                        buy: !!buy,
                        safety: buy ? reserve : undefined,
                        backups: secondary,
                        priceLimit,
                        count,
                        margin,
                        ...(selection ? { selection } : {}),
                      },
                    }
                  : undefined,
            index,
          )}
        />
      )}
      {role === 0 && (
        <>
          <Select
            name="group"
            label="大カテゴリ"
            options={[...Object.keys(groups), "自社製品の更新"].map((s, i) =>
              (!step && predecessor == null) || i === group ? s : null,
            )}
            value={group}
            onChange={setGroup}
          />
          {predecessor != null && (
            <p>
              後継元　<b>{items[predecessor].name}</b>
            </p>
          )}
          {itemSelect(groupList[group] ? "製品カテゴリ" : "改良対象")}
          {groupList[group] && <Field label="製品名" initial={dev?.name} />}
          {p && !p.own && (
            <label>
              <input
                type="checkbox"
                checked={prepareLaunch}
                onChange={(e) => setPrepareLaunch(e.target.checked)}
              />{" "}
              開発後に発売準備を行う（発表は任意。外すと完成時に即発売）
            </label>
          )}
          <p>
            {p
              ? "生産1個分の材料　" + bill(p)
              : "先に自社製品を開発してください"}
          </p>
          {dev && !!dev.progress && (
            <p className={!keep ? "warn" : ""}>
              {keep
                ? "進捗 " + dev.progress + "% を引き継ぎます。"
                : "対象を変えると開発進捗はリセットされます。"}
            </p>
          )}
          {spec && (
            <>
              <p>
                {spec.kind} ・ {stage(keep ? dev?.progress : 0)}
              </p>
              <Table
                titles="開発指標 値"
                rows={[
                  ["進捗", (keep ? (dev?.progress ?? 0) : 0) + "%"],
                  ["難易度(点)", difficulty(p)],
                  ["実効技術(関連込み・0〜100点)", Math.round(spec.tech)],
                  ["必要開発工数(pt)", spec.required],
                  ["処理能力(pt/週)", spec.pace],
                  [
                    "設計能力（平均専門能力・0〜100点）",
                    Math.round(spec.qualityAbility),
                  ],
                ]}
              />
              <small>
                人数は主に処理速度、専門性は性能・設計効率に影響します。ptは内部ポイントです。
              </small>
              <div className="design-focus">
                <div>
                  <span>
                    予測生産数量倍率 <b>{Math.round(spec.efficiency * 100)}%</b>
                  </span>
                  <span>{direction(focus)}</span>
                  <span>
                    予測性能(点) <Rating value={spec.q} />
                  </span>
                </div>
                <input
                  aria-label="生産効率と性能の配分"
                  aria-valuetext={direction(focus) + " " + Math.abs(focus)}
                  type="range"
                  name="focus"
                  min="-5"
                  max="5"
                  value={focus}
                  onChange={(e) => aim(e.target.valueAsNumber)}
                />
              </div>
              <Select
                name="effort"
                label="開発方針（速度・完成性能）"
                options={budgets.map(
                  (d) => d.name + "　" + money(d.fee) + " / 週",
                )}
                value={effort}
                onChange={(i) => {
                  choose(i as Effort);
                  fund(budgets[i].fee);
                }}
              />
              <div className="grid">
                <label>
                  週次開発投資（万円/週・人件費別）
                  <input
                    name="investment"
                    type="number"
                    required
                    min={4}
                    max={100}
                    value={investment || ""}
                    onChange={(e) => fund(+e.target.value)}
                  />
                </label>
                <label>
                  努力目標性能（点）
                  <input
                    type="number"
                    name="goal"
                    min={1}
                    max={maxPerformance}
                    value={goal ?? ""}
                    placeholder="標準"
                    onChange={(e) =>
                      targetQ(e.target.value ? +e.target.value : undefined)
                    }
                  />
                </label>
              </div>
              <small>
                進捗率でフェーズが変わります。目標未達でも100%で開発完了します。
              </small>
              {goal != null && spec.q < goal && (
                <p className="warn">予測性能が目標を下回ります。</p>
              )}
              <p>
                残り約 <b>{weeks} 週</b>　直接開発費合計見込（人件費別）{" "}
                <b>{money(weeks * spec.fee + (proposal.project?.cost ?? 0))}</b>
                （支出済 {money(proposal.project?.cost ?? 0)}）
              </p>
              {p.own ? (
                <p>
                  性能 <Rating value={p.q} /> → <Rating value={spec.q} />
                  {spec.q === p.q && spec.efficiency <= (p.efficiency ?? 1) && (
                    <strong className="warn">
                      {" "}
                      この条件では改良できません。後継開発を検討してください。
                    </strong>
                  )}
                  　予測生産数量倍率 {Math.round(spec.efficiency * 100)}%
                </p>
              ) : (
                <p>
                  設計基準単価(万円/個) <b>{money(spec.price)}</b>　標準比{" "}
                  {Math.round((spec.price / p.price) * 100)}%
                </p>
              )}
            </>
          )}
        </>
      )}
      {role === 1 && (
        <>
          {itemSelect("生産品目")}
          <label>
            設定週産上限（個/週）
            <input
              name="target"
              onChange={(e) =>
                cap(e.target.value ? +e.target.value : undefined)
              }
              type="number"
              min="0"
              max="999"
              placeholder="自動・能力上限"
              defaultValue={current?.role === 1 ? current.target : undefined}
            />
          </label>
          <label>
            全社在庫目標（対象品目・個）
            <input
              name="stock"
              onChange={(e) =>
                setStock(e.target.value ? +e.target.value : undefined)
              }
              type="number"
              min="0"
              max="999"
              placeholder="自動・能力と需要から補充"
              defaultValue={current?.role === 1 ? current.stock : undefined}
            />
          </label>
          <p>
            全社在庫が目標に届くまで補充します。0で休止、空欄で自動。量産品は販売実績と社内需要に応じて初期在庫を抑えます。
          </p>
          {p && (
            <>
              <Table
                titles="生産指標 値"
                rows={[
                  ["生産数量倍率", Math.round((p.efficiency ?? 1) * 100) + "%"],
                  ["生産係数(個/pt)", productionCoefficient(p)],
                  ...(productionUnit.facilityLine
                    ? [
                        [
                          "設備上限(個/週)",
                          Math.floor(
                            (productionUnit.facilityLine === "large"
                              ? 30
                              : 10) * productionCoefficient(p),
                          ),
                        ],
                      ]
                    : []),
                  ["人員上限(個/週)", laborOutput(g, productionUnit, p)],
                  ["操業費(万円/個)", operatingCost(p)],
                ]}
              />
              <InvestmentChoice
                name={facility(p)}
                onInstall={setInstall}
                unit={unit}
                load={Math.ceil(
                  Math.min(
                    limit ?? Infinity,
                    laborOutput(g, productionUnit, p),
                  ) / productionCoefficient(p),
                )}
              />
            </>
          )}
        </>
      )}
      {(role === 2 || role === 6) && (
        <>
          <input type="hidden" name="buy" value={buy} />
          <p>{buy ? "調達・仕入" : "営業・法人向け卸売"}</p>
          {itemSelect("品目")}
          {p && !p.mat && !p.own && (
            <label>
              取扱製品の指定
              <select
                name="productSelection"
                value={selectionKey(selection)}
                onChange={(e) => {
                  setSelection(
                    productChoices.find((o) => o.key === e.target.value)
                      ?.selection,
                  );
                  setPrice(undefined);
                }}
              >
                <option value="">品目指定（製品を問わない）</option>
                {productChoices.map((o) => (
                  <option value={o.key} key={o.key}>
                    {o.selection.kind === "maker" ? "製造元：" : "製品："}
                    {o.label}
                  </option>
                ))}
              </select>
              <small>
                指定時は同じ製造元・製品の在庫だけを対象とし、欠品時に別製品で補完しません。
              </small>
            </label>
          )}
          <label>
            取引方式
            <select
              name="term"
              value={term}
              onChange={(e) => {
                changeTerm(+e.target.value);
                setPrice(undefined);
              }}
            >
              <option value="0">スポット（毎週交渉）</option>
              {[13, 26, 52].map((n) => (
                <option value={n} key={n}>
                  継続契約 ・ {n}週
                </option>
              ))}
            </select>
          </label>
          {term > 0 && (
            <>
              <label>
                提示単価（万円/個）
                <input
                  key={item + "/" + company + "/" + buy}
                  name="price"
                  type="number"
                  min={1}
                  max={99999}
                  required
                  value={
                    price?.key === key ? price.n || "" : (deal?.price ?? "")
                  }
                  onChange={(e) => setPrice({ key, n: +e.target.value })}
                />
              </label>
              <p>
                回答は翌週〜翌々週の決算時。回答と更新は「市場情報 →
                契約一覧」で確認できます。成立後は担当ユニットが自動履行します。
              </p>
            </>
          )}
          <label>
            決済条件
            <select
              name="settle"
              defaultValue={trade?.credit ? "credit" : "cash"}
            >
              <option value="cash">即時決済</option>
              <option value="credit">
                翌週決済（{buy ? "買掛金" : "売掛金"}）
              </option>
            </select>
          </label>
          <OfferComparison
            rows={candidates}
            buy={!!buy}
            company={company}
            backups={secondary}
            onMain={(id) => {
              setCompany(id);
              setBackups(secondary.filter((i) => i !== id));
            }}
            onBackups={setBackups}
          />
          <label>
            スポット{buy ? "仕入上限" : "販売下限"}（万円/個）
            <input
              name="priceLimit"
              type="number"
              min={1}
              placeholder="制限なし"
              value={priceLimit ?? ""}
              onChange={(e) =>
                setPriceLimit(e.target.value ? +e.target.value : undefined)
              }
            />
          </label>
          <small>
            主力の不足分を上から順に補完します。処理枠・数量は登録先で共有。契約は主力のみで、補完にはスポット条件が適用されます。
          </small>
          <label>
            {buy ? "週次仕入上限" : "週次総取引目標"}（個/週）
            <input
              name="count"
              required
              type="number"
              min={1}
              max={999}
              value={count || ""}
              onChange={(e) => setCount(+e.target.value)}
            />
          </label>
          {!!buy && (
            <>
              <label>
                安全在庫目標
                <select
                  name="safetyMode"
                  value={
                    reserve == null
                      ? "legacy"
                      : reserve === "auto"
                        ? "auto"
                        : "manual"
                  }
                  onChange={(e) =>
                    setReserve(
                      e.target.value === "legacy"
                        ? undefined
                        : e.target.value === "auto"
                          ? "auto"
                          : 0,
                    )
                  }
                >
                  <option value="auto">自動（予定使用量の半週分）</option>
                  <option value="manual">数量指定</option>
                  <option value="legacy">未設定（従来の補充）</option>
                </select>
              </label>
              {typeof reserve === "number" && (
                <label>
                  安全在庫（個）
                  <input
                    key={line}
                    name="safety"
                    type="number"
                    min={0}
                    max={9999}
                    required
                    defaultValue={reserve}
                    onChange={(e) => setReserve(+e.target.value)}
                  />
                </label>
              )}
            </>
          )}
          {term > 0 && (
            <label>
              契約数量（個/週）
              <input
                name="contractCount"
                type="number"
                required
                min={1}
                max={count}
                value={agreed ?? count}
                onChange={(e) => setAgreed(+e.target.value)}
              />
              スポット目標 {Math.max(0, count - (agreed ?? count))}
              個/週＋契約未履行分
            </label>
          )}
          {!buy && (
            <label>
              希望上乗せ率（原価比%・交渉により変動）
              <input
                type="number"
                min="0"
                max="200"
                required
                defaultValue={margin}
                onChange={(e) => setMargin(+e.target.value)}
              />
            </label>
          )}
          {deal && (
            <>
              <p>
                見込成約単価 {money(deal.price)} / 個　
                {!deal.accepted
                  ? "条件不一致"
                  : deal.capacity <= 0
                    ? "数量余力未確認"
                    : deal.staffing.candidates
                      ? "数量・価格条件適合"
                      : "数量・価格条件適合／先方の新規取引候補なし"}
                <br />
                管理能力 {tradePoints(skill(g, unit))}
                pt/週（商談3・契約1・スポット1社2） ・{" "}
                {buy ? "推計供給余力" : "推計購入余力"} {deal.capacity}個/週
                <br />
                新規契約の単独担当目標（既契約控除後・個/週）{" "}
                {contractTargetLabel(deal.staffing)}
                <br />
                {term > 0 && !deal.staffing.contractCandidates ? (
                  <span className="warn">
                    現在は新規契約の担当候補なし。既契約・欠員等を確認してください。
                    <br />
                  </span>
                ) : term > 0 &&
                  deal.staffing.maxContractTarget < (agreed ?? count) ? (
                  <span className="warn">
                    {deal.staffing.contractUnset
                      ? "数量未設定の担当もいますが、設定済み目標では希望約定数量に届きません。"
                      : "希望約定数量が先方の単独担当目標を超えています。対案・不成立の可能性があります。"}
                    <br />
                  </span>
                ) : null}
                数量推計と担当配置は別の指標です。新規取引候補はスポットを含み、新規契約の候補とは異なります。確約ではありません。
                {buy ? (
                  <>供給元の在庫・製品品質を参照</>
                ) : (
                  <>
                    平均在庫原価{" "}
                    {p.cost == null
                      ? "未確定"
                      : money(p.cost) +
                        "/個 ・ 見込粗利 " +
                        money(deal.price - p.cost) +
                        "/個（" +
                        (((deal.price - p.cost) * 100) / deal.price).toFixed(
                          1,
                        ) +
                        "%）"}
                    。先方の生産計画・販売実績・在庫・資金で取引枠が変わります。
                  </>
                )}
              </p>
              <details>
                <summary>選択中の取引先：{deal.name} の評価・担当配置</summary>
                <OfferDetails offer={deal} />
              </details>
            </>
          )}
        </>
      )}
      {role === 3 && (
        <>
          <Field label="店舗名" initial={store?.name} />
          <InvestmentChoice
            name={retail}
            unit={unit}
            load={3 + Math.floor(skill(g, unit, storeItems) / 12)}
          />
          <label>
            店舗価格倍率（基準価格と原価の高い方に対する %）
            <input
              name="rate"
              type="number"
              required
              min={100}
              max={160}
              value={storeRate}
              onChange={(e) => setStoreRate(e.target.value)}
            />
          </label>
          <p>
            店舗販売能力（全商品合計）
            {3 + Math.floor(skill(g, unit, storeItems) / 12)}
            pt/週。品目ごとに販売作業量を配分し、余りは在庫のある商品に回します。
          </p>
          <p>取扱商品と適用売価（複数選択可・製品の直販価格優先）</p>
          <ChoiceTable
            rows={items.flatMap((p, i) =>
              options[i] != null ? [{ p, i }] : [],
            )}
            keyOf={(r) => r.i}
            search={(r) => r.p.name + " " + (r.p.category ?? "")}
            name="ids"
            label="取扱商品"
            own={(r) => !!r.p.own}
            ownLabel="自社製品のみ"
            groupBy={(r) => field(r.p)}
            multiple
            selected={storeItems}
            onChange={(ids) => setStoreItems(ids.map(Number))}
            columns={[
              { label: "商品", left: true, value: (r) => r.p.name },
              { label: "個/pt", value: (r) => retailCoefficient(r.p) },
              { label: "在庫(個)", value: (r) => r.p.qty || 0 },
              {
                label: "適用売価(万円/個)",
                value: (r) => storePrices(r.p, Number(storeRate), g)[0],
                cell: (r) => {
                  const [low, high] = storePrices(r.p, Number(storeRate), g);
                  return low === high ? low : low + "〜" + high;
                },
              },
              { label: "平均原価(万円/個)", value: (r) => r.p.cost },
            ]}
          />
          {storeItems.some(
            (i) => items[i] && !items[i].own && !items[i].mat,
          ) && (
            <details>
              <summary>製品別の品揃え（任意）</summary>
              <p>
                指定なしは品目全体。製造元・製品を複数選べます。指定した実在庫のみ販売します。調達の指定も合わせてください。
              </p>
              {storeItems
                .filter((i) => items[i] && !items[i].own && !items[i].mat)
                .map((i) => (
                  <StoreAssortment
                    key={i}
                    g={g}
                    item={i}
                    selected={storeSelections[i] ?? []}
                    onChange={(filters) =>
                      setStoreSelections((prev) => ({ ...prev, [i]: filters }))
                    }
                  />
                ))}
            </details>
          )}
        </>
      )}

      {role === 5 && (
        <>
          <Select
            name="mode"
            label="広報活動"
            options={modes.map((m, i) =>
              !step || step.shared === (i !== 0) || (!step.shared && !i)
                ? m
                : null,
            )}
            value={mode}
            onChange={setMode}
          />
          {ad && (
            <p>
              実施 {ad.elapsed ?? 0}週 ・ 支出 {money(ad.spent ?? 0)} ・
              {ad.mode === 0 ? "対象製品" : "全社"}の実施期間売上{" "}
              {money(ad.sales ?? 0)}
              {ad.initial != null && (
                <>
                  {" "}
                  ・ {ad.mode === 0 ? "認知度" : "知名度"} {ad.initial} →{" "}
                  {ad.mode === 0
                    ? awareness(g.items[ad.item])
                    : Math.round(fame(g))}
                </>
              )}
              <br />
              変更を保存すると新しい活動を開始します。
            </p>
          )}
          {mode === 0 ? (
            <>
              {itemSelect("宣伝する製品")}
              <p>製品認知度(0〜100点) {p ? awareness(p) : "—"}</p>
            </>
          ) : mode === 1 ? (
            <p>
              企業知名度(0〜100点) {Math.round(fame(g))} ・
              採用や企業間取引に影響します。
            </p>
          ) : (
            <>
              <label>
                発信する経営イベント
                <select required name="message">
                  {ir.length ? (
                    ir.map((r) => (
                      <option key={r.key} value={r.key}>
                        通算{r.week}週 {r.text}
                      </option>
                    ))
                  ) : (
                    <option value="">
                      直近13週に未発信の出来事がありません
                    </option>
                  )}
                </select>
              </label>
              <small>
                発信は各イベント1回。業績や市場の期待に応じて反応が変わります。IRの予算効果は5万円/回が上限。未上場時は株価への反映なし。
              </small>
            </>
          )}
          <label>
            {mode === 2 ? "IR発信費（万円/回）" : "広告予算（万円/週）"}
            <input
              name="budget"
              type="number"
              min={1}
              max={100}
              required
              value={budget || ""}
              onChange={(e) => spend(+e.target.value)}
            />
          </label>
          {mode !== 2 && (
            <label>
              実施期間（週）
              <input
                name="duration"
                type="number"
                min={1}
                max={52}
                required
                value={duration || ""}
                onChange={(e) => runFor(+e.target.value)}
              />
            </label>
          )}
        </>
      )}
    </Modal>
  );
}

function BankAmount({ loan, max }: { loan: boolean; max: number }) {
  const { g } = useGame();
  const [amount, set] = useState(0);
  return (
    <div onChange={(e) => set(Number((e.target as HTMLInputElement).value))}>
      <Hint text={bankTip(g, loan ? amount : -amount)} />
      <Field label={"金額（万円） 上限 " + max} name="amount" max={max} />
    </div>
  );
}

function StoreAssortment({
  g,
  item,
  selected,
  onChange,
}: {
  g: import("../engine/types").Game;
  item: number;
  selected: ProductSelection[];
  onChange: (v: ProductSelection[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const choices = open
    ? [
        ...new Map(
          [
            ...selectableProducts(g, item, true),
            ...selectableProducts(g, item, false),
            ...selected.map((selection) => ({
              key: selectionKey(selection),
              selection,
              label: selectionLabel(g, selection),
            })),
          ].map((r) => [r.key, r]),
        ).values(),
      ]
    : [];
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {g.items[item].name}：
        {selected.length ? selected.length + "件指定" : "品目全体"}
      </summary>
      {open && (
        <>
          <button type="button" onClick={() => onChange([])}>
            指定なし（品目全体）
          </button>
          <ChoiceTable
            rows={choices}
            keyOf={(r) => r.key}
            search={(r) => r.label}
            label={g.items[item].name + "の品揃え"}
            multiple
            selected={selected.map(selectionKey)}
            onChange={(keys) =>
              onChange(
                choices
                  .filter((r) => keys.includes(r.key))
                  .map((r) => r.selection),
              )
            }
            columns={[
              { label: "指定対象", left: true, value: (r) => r.label },
              {
                label: "種類",
                value: (r) =>
                  r.selection.kind === "maker" ? "製造元" : "製品",
              },
            ]}
          />
        </>
      )}
    </details>
  );
}
