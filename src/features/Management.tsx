import { visible, managerOf } from "../engine/economy";
import { useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { groups, quote, roles, skill, type Task, type Role } from "../engine";
import {
  useGame,
  Modal,
  Select,
  Checks,
  Rating,
  Field,
  money,
  type Popup,
  type Step,
} from "../components/ui";
import { bill } from "./Screens";
import { offers } from "../engine/partners";
function ids(f: FormData) {
  return f.getAll("ids").map(Number);
}
function Pick({ step }: { step: Step }) {
  const { g, open } = useGame();
  const pool = g.units
    .map((u, i) => ({ u, i }))
    .filter(({ u }) => u.role === step.role);
  const idle = pool.filter(({ u }) => !u.task),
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
          {step.role === 2 && (
            <div>
              <b>{step.buy ? "仕入先（生産企業）" : "売却先（買取企業）"}</b>
              {offers(g, step.target, !!step.buy).map((c) => (
                <div className="crew" key={c.company}>
                  {c.name}
                  <span>{money(c.price)} / 個</span>
                </div>
              ))}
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
                  能力 <Rating value={skill(g, u)} />　{u.ids.length} 名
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
          {busy.map(({ u, i }) => (
            <div className="busy" key={i}>
              <div>
                <b>{u.name}</b>
                <small>{u.task?.label}</small>
              </div>
              {step.test(u.task!) ? (
                <button
                  type="button"
                  onClick={() => open({ kind: "release", index: i })}
                >
                  解除
                </button>
              ) : (
                <small>他の工程</small>
              )}
            </div>
          ))}
        </>
      )}
    </Modal>
  );
}
export function Management({ popup }: { popup: Popup }) {
  const { g, open, go, dispatch } = useGame();
  const { kind, index, step } = popup,
    close = () => open(null);
  if (kind === "pick") return <Pick step={step!} />;
  if (kind === "task") return <Assignment index={index!} step={step} />;
  if (kind === "release") {
    const u = g.units[index!];
    return (
      <Modal
        title="割当解除"
        close={close}
        ok="解除する"
        submit={() => {
          dispatch({ type: "release", index: index! });
          close();
        }}
      >
        {u.name} ／ {u.task?.label}
        <p>この仕事を停止します。進行中の開発は進捗を失います。</p>
      </Modal>
    );
  }
  if (kind === "team") {
    const u = index == null ? undefined : g.units[index];
    const list = g.people.map((p, id) =>
      p.hired && !managerOf(g, id) && (!p.unit || p.unit === u?.name) ? (
        <>
          {p.name}　
          {p.skills.map((_, i) => (
            <span key={i}>
              {i > 0 && " / "}
              <Rating value={visible(g, id, i)} />
            </span>
          ))}
        </>
      ) : null,
    );
    if (!list.some(Boolean))
      return (
        <Modal title="未配属の従業員が必要です" close={close}>
          <button
            type="button"
            onClick={() => {
              close();
              go(1);
            }}
          >
            人事・採用へ
          </button>
        </Modal>
      );
    return (
      <Modal
        title={u?.name || "ユニット新設"}
        close={close}
        ok={u ? "編成を更新" : "新設"}
        submit={(f) => {
          const role = u?.role ?? step?.role ?? (Number(f.get("role")) as Role);
          dispatch({
            type: "team",
            index,
            role,
            name: String(f.get("unitName")),
            ids: ids(f),
          });
          if (step) open({ kind: "task", index: g.units.length, step });
          else {
            go(2);
            close();
          }
        }}
      >
        {!u &&
          (step ? (
            roles[step.role] + "部門"
          ) : (
            <Select name="role" label="部門" options={roles} />
          ))}
        <label>
          ユニット名（空欄で自動命名）
          <input name="unitName" maxLength={30} defaultValue={u?.name} />
        </label>
        <p>メンバー　｜　{roles.join(" / ")}</p>
        <Checks options={list} chosen={u?.ids} />
      </Modal>
    );
  }
  const loan = kind === "loan",
    max = loan ? 5000 - g.debt : Math.min(g.debt, g.cash);
  return (
    <Modal
      title={loan ? "借入" : "返済"}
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
        <Field label={"金額（万円） 上限 " + max} name="amount" max={max} />
      ) : loan ? (
        "限度額に達しました"
      ) : (
        "返済できる残高がありません"
      )}
    </Modal>
  );
}
function Assignment({ index, step }: { index: number; step?: Step }) {
  const { g, open, dispatch } = useGame();
  const { items, companies } = g,
    unit = g.units[index],
    role = unit.role;
  const groupList = Object.values(groups).map((s) => s.split(" "));
  const [group, setGroup] = useState(
    step?.specific
      ? groupList.length
      : step
        ? groupList.findIndex((a) => a.includes(items[step.category].name))
        : 0,
  );
  const [buy, setBuy] = useState(Number(step?.buy ?? false)),
    [chosenCompany, setCompany] = useState<number>(),
    [mode, setMode] = useState(step?.shared ? 1 : 0);
  const [selected, setSelected] = useState<number>();
  const matches = (i: number) =>
    !step ||
    i === step.target ||
    (!step.specific && items[i].category === items[step.category].name);
  const options = items.map((p, i) => {
    const label = p.name + "　(" + (p.qty || 0) + " 個)";
    if (role === 3) return p.mat ? null : label;
    if (role === 0)
      return (!step || i === step.target) &&
        (groupList[group] ? groupList[group].includes(p.name) : p.own)
        ? p.name
        : null;
    if (role === 1)
      return (p.mat || p.own) &&
        (!step || (items[step.target].mat ? i === step.target : matches(i)))
        ? p.name + " ← " + (p.mat ? "2 万円" : bill(p))
        : null;
    if (role === 2)
      return (step && buy ? i === step.target : matches(i)) && !(buy && p.own)
        ? label
        : null;
    return !p.mat && matches(i) ? label : null;
  });
  const item =
    selected != null && options[selected] != null
      ? selected
      : options.findIndex(Boolean);
  const p = items[item];
  const candidates = role === 2 ? offers(g, item, !!buy) : [];
  const company =
    candidates.find((c) => c.company === chosenCompany)?.company ??
    candidates[0]?.company;
  const modes = ["製品広告", "企業広告", "IR発信"];
  function build(f: FormData): Task {
    const name = String(f.get("name") || "").trim();
    switch (role) {
      case 0:
        if (!p) throw Error("更新できる自社製品がありません");
        return p.own
          ? { role, item, label: p.name + " 改良" }
          : { role, item, name, label: name + " 開発" };
      case 1:
        return { role, item, label: p.name + " 生産" };
      case 2:
        return {
          role,
          item,
          company,
          buy: !!buy,
          count: Number(f.get("count")),
          label:
            companies[company].name +
            " / " +
            p.name +
            (buy ? " 仕入" : " 売却"),
        };
      case 3: {
        const list = ids(f);
        if (!list.some(matches)) throw Error("対象商品を選択してください");
        return {
          role,
          name,
          list,
          rate: Number(f.get("rate")),
          label: name + " / " + list.map((i) => items[i].name).join("・"),
        };
      }
      case 4:
        return { role, label: "候補者調査" };
      case 5: {
        if (mode === 0)
          return { role, mode, item, label: modes[0] + " " + p.name };
        if (mode === 1) return { role, mode, label: modes[1] };
        const message = String(f.get("message"));
        return { role, mode: 2, message, label: modes[2] + " " + message };
      }
    }
  }
  const itemSelect = (label: string) => (
    <Select
      name="item"
      label={label}
      options={options}
      value={item}
      onChange={(id) => {
        setSelected(id);
        setCompany(undefined);
      }}
    />
  );
  return (
    <Modal
      title={unit.name + "　タスク割当"}
      close={() => open(null)}
      ok="割り当てる"
      submit={(f) => {
        const task = build(f);
        if (step && !step.test(task)) throw Error("工程と割当が一致しません");
        dispatch({ type: "assign", task, index });
        open(null);
      }}
    >
      {role === 0 && (
        <>
          <Select
            name="group"
            label="大カテゴリ"
            options={[...Object.keys(groups), "自社製品の更新"].map((s, i) =>
              !step || i === group ? s : null,
            )}
            value={group}
            onChange={setGroup}
          />
          {itemSelect(groupList[group] ? "製品カテゴリ" : "改良対象")}
          {groupList[group] && <Field label="製品名" />}
          <p>
            {p
              ? "生産1個分の材料　" + bill(p)
              : "先に自社製品を開発してください"}
          </p>
          <p>開発費 12 万円 / 週。進捗が100%になると完了します。</p>
        </>
      )}
      {role === 1 && itemSelect("生産品目")}
      {role === 2 && (
        <>
          <Select
            name="buy"
            label="取引"
            options={["売却", "仕入"].map((s, i) =>
              !step || i === buy ? s : null,
            )}
            value={buy}
            onChange={(v) => {
              setBuy(v);
              setCompany(undefined);
            }}
          />
          {itemSelect("品目")}
          <label>
            {buy ? "仕入先（生産企業）" : "売却先（買取企業）"}　
            {candidates.length}社
            <select
              required
              name="company"
              value={company}
              onChange={(e) => setCompany(+e.target.value)}
            >
              {candidates.map((c) => (
                <option key={c.company} value={c.company}>
                  {c.name}　{money(c.price)} / 個
                </option>
              ))}
            </select>
          </label>
          <Field
            name="count"
            label="週あたりの上限（個）"
            max={999}
            initial={10}
          />
          <p>取引単価 {money(quote(g, { item, company, buy: !!buy }))}</p>
        </>
      )}
      {role === 3 && (
        <>
          <Field label="店舗名" />
          <label>
            販売価格（基準価格の %）
            <input
              name="rate"
              type="number"
              required
              min={100}
              max={160}
              defaultValue={130}
            />
          </label>
          <p>取扱商品（複数選択可）</p>
          <Checks options={options} chosen={step ? [step.target] : []} />
        </>
      )}
      {role === 4 &&
        "未調査の採用候補者を毎週調査し、全6部門の能力を公開します。"}
      {role === 5 && (
        <>
          <Select
            name="mode"
            label="広報活動（5 万円 / 週）"
            options={modes.map((m, i) =>
              !step || step.shared === (i !== 0) || (!step.shared && !i)
                ? m
                : null,
            )}
            value={mode}
            onChange={setMode}
          />
          {mode === 0 ? (
            itemSelect("宣伝する製品")
          ) : mode === 1 ? (
            "企業ブランドを向上させます。"
          ) : (
            <Field name="message" label="市場へのメッセージ" />
          )}
        </>
      )}
    </Modal>
  );
}
