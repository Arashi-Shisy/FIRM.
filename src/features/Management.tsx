import { awareness, fame, releases } from "../engine/publicity";
import { Recruitment } from "./Recruitment";
import { equipmentFor } from "../engine/planning";
import { CompanyLink } from "./Connections";
import {
  forecast,
  stage,
  difficulty,
  direction,
  budgets,
  type Effort,
  throughput,
} from "../engine/design";
import { Directory } from "../components/Directory";
import { visible, managerOf } from "../engine/economy";
import { useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { groups, roles, skill, type Task, type Role } from "../engine";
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
              <Directory
                data={offers(g, step.target, !!step.buy)}
                titles="取引先 単価"
                search={(c) => c.name}
                row={(c) => [
                  <CompanyLink id={c.company} />,
                  money(c.price) + " / 個",
                ]}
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
              {step.test(u.task!) &&
                u.task &&
                u.task.role !== 4 &&
                !(u.task.role === 0 && u.task.done) && (
                  <button
                    type="button"
                    onClick={() => open({ kind: "task", index: i })}
                  >
                    割当編集
                  </button>
                )}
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
  const { g, open, dispatch } = useGame();
  const { kind, index, step } = popup,
    close = () => open(null);
  if (kind === "pick") return <Pick step={step!} />;
  if (kind === "task" && g.units[index!].role === 4)
    return <Recruitment index={index!} target={popup.recruitTarget} />;
  if (kind === "task") return <Assignment index={index!} step={step} />;
  if (kind === "deleteTeam") {
    const u = g.units[index!];
    return (
      <Modal
        title="ユニット削除"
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
        close={close}
        ok="解除する"
        submit={() => {
          dispatch({ type: "release", index: index! });
          close();
        }}
      >
        {u.name} ／ {u.task?.label}
        <p>
          {u.task?.role === 4
            ? "募集を終了し、応募・交渉の進捗を破棄します。採用済みの社員は残ります。"
            : "この仕事を停止します。進行中の開発は進捗を失います。"}
        </p>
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
    return (
      <Modal
        title={
          u?.name ||
          (popup.parent == null
            ? "ユニット新設"
            : g.economy.groups[popup.parent].name + " に新設")
        }
        close={close}
        ok={u ? "編成を更新" : "新設"}
        submit={(f) => {
          const role = u?.role ?? step?.role ?? (Number(f.get("role")) as Role);
          dispatch({
            type: "team",
            parent: popup.parent,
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
        <p>
          0人でも保存できます。全員を外すと割当が解除され、進行中の開発は進捗を失います。
        </p>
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
  const current = unit.task;
  const trade = current?.role === 2 ? current : undefined;
  const store = current?.role === 3 ? current : undefined;
  const ad = current?.role === 5 ? current : undefined;
  const dev = current?.role === 0 ? current : undefined;
  const predecessor = dev?.predecessor ?? step?.predecessor;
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
  const [buy, setBuy] = useState(Number(trade?.buy ?? step?.buy ?? false)),
    [chosenCompany, setCompany] = useState<number | undefined>(trade?.company),
    [mode, setMode] = useState<number>(ad?.mode ?? (step?.shared ? 1 : 0));
  const [selected, setSelected] = useState<number | undefined>(current?.item);
  const matches = (i: number) =>
    !step ||
    i === step.target ||
    (!step.specific && items[i].category === items[step.category].name);
  const options = items.map((p, i) => {
    const label = p.name + "　(" + (p.qty || 0) + " 個)";
    if (
      p.life?.salesEnd != null ||
      ((role === 1 || role === 0) && p.life?.productionEnd != null)
    )
      return null;
    if (role === 3) return p.mat ? null : label;
    if (role === 0)
      return (predecessor == null || p.name === items[predecessor].category) &&
        (!step || i === step.target) &&
        (groupList[group] ? groupList[group].includes(p.name) : p.own)
        ? p.name
        : null;
    if (role === 1)
      return (p.mat || p.own) &&
        (!step || (items[step.target].mat ? i === step.target : matches(i)))
        ? p.name + " ← " + (p.mat && !p.component ? "2 万円" : bill(p))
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
    role === 0 && p ? forecast(g, proposal, skill(g, unit)) : undefined;
  const weeks = spec?.weeks ?? 0;
  const ir = role === 5 && mode === 2 ? releases(g) : [];
  const [count, setCount] = useState(trade?.count ?? 10),
    [margin, setMargin] = useState(trade?.margin ?? 20);
  const candidates =
    role === 2 ? offers(g, item, !!buy, skill(g, unit), count, margin) : [];
  const company =
    candidates.find((c) => c.company === chosenCompany)?.company ??
    candidates.find((c) => c.accepted)?.company ??
    candidates[0]?.company;
  const first = Math.max(
    0,
    Math.floor(candidates.findIndex((c) => c.company === company) / 15) * 15,
  );
  const deal = candidates.find((c) => c.company === company);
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
      case 2:
        return {
          role,
          item,
          company,
          buy: !!buy,
          count,
          margin,
          credit: f.get("settle") === "credit",
          label:
            companies[company].name +
            " / " +
            p.name +
            (buy ? " 仕入" : " 売却") +
            (f.get("settle") === "credit" ? "（翌週決済）" : ""),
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
      title={unit.name + (current ? "　割当編集" : "　タスク割当")}
      close={() => open(null)}
      ok={current ? "変更を保存" : "割り当てる"}
      submit={(f) => {
        const task = build(f);
        if (step && !step.test(task)) throw Error("工程と割当が一致しません");
        dispatch({ type: current ? "editTask" : "assign", task, index });
        open(null);
      }}
    >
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
                {spec.kind} ・ {stage(keep ? dev?.progress : 0)}　難易度{" "}
                {difficulty(p)}　技術 {Math.round(spec.tech)}
                <br />
                必要工数 {spec.required} ・ 週 {spec.pace} 進行
              </p>
              <div className="design-focus">
                <div>
                  <span>
                    生産効率 <b>{Math.round(spec.efficiency * 100)}%</b>
                  </span>
                  <span>{direction(focus)}</span>
                  <span>
                    性能 <Rating value={spec.q} />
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
                label="開発方針（初期予算）"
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
                  週次投資（万円）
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
                  目標性能
                  <input
                    type="number"
                    name="goal"
                    min={1}
                    max={200}
                    value={goal ?? ""}
                    placeholder="標準"
                    onChange={(e) =>
                      targetQ(e.target.value ? +e.target.value : undefined)
                    }
                  />
                </label>
              </div>
              <small>
                高い目標には追加の試作が必要です。実績分の配分は変更されません。
              </small>
              {goal != null && spec.q < goal && (
                <p className="warn">予測性能が目標を下回ります。</p>
              )}
              <p>
                残り約 <b>{weeks} 週</b>　開発費見込{" "}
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
                  　生産効率 {Math.round(spec.efficiency * 100)}%
                </p>
              ) : (
                <p>
                  基準価格 <b>{money(spec.price)}</b>　標準比{" "}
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
            週産目標（個）
            <input
              name="target"
              type="number"
              min="0"
              max="999"
              placeholder="自動・能力上限"
              defaultValue={current?.role === 1 ? current.target : undefined}
            />
          </label>
          <label>
            目標在庫（個）
            <input
              name="stock"
              type="number"
              min="0"
              max="999"
              placeholder="自動・週産能力の2週分"
              defaultValue={current?.role === 1 ? current.stock : undefined}
            />
          </label>
          <p>
            生産時点の全社在庫が目標に届くまで補充します。0で休止、空欄で自動に戻ります。
          </p>
          {p && (
            <p>
              生産効率 {Math.round((p.efficiency ?? 1) * 100)}%　材料充足時{" "}
              {throughput(
                p,
                skill(g, unit),
                equipmentFor(g, unit).get(unit) ?? 0,
              )}{" "}
              個 / 週
            </p>
          )}
        </>
      )}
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
          <label>
            {buy ? "仕入先（生産企業）" : "売却先（買取企業）"}　
            {candidates.length}社
            <select
              required
              name="company"
              value={company}
              onChange={(e) => setCompany(+e.target.value)}
            >
              {candidates.slice(first, first + 15).map((c) => (
                <option key={c.company} value={c.company}>
                  {c.name}　{money(c.price)} / 個{" "}
                  {!c.accepted && "（条件不一致）"}
                </option>
              ))}
            </select>
          </label>
          {candidates.length > 15 && (
            <div>
              <button
                type="button"
                disabled={!first}
                onClick={() => setCompany(candidates[first - 15].company)}
              >
                前へ
              </button>{" "}
              {first + 1}–{Math.min(first + 15, candidates.length)} /{" "}
              {candidates.length}{" "}
              <button
                type="button"
                disabled={first + 15 >= candidates.length}
                onClick={() => setCompany(candidates[first + 15].company)}
              >
                次へ
              </button>
            </div>
          )}
          <label>
            週あたりの上限（個）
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
          {!buy && (
            <label>
              希望利益率（原価に対する上乗せ %）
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
            <p>
              交渉見込 {money(deal.price)} / 個　
              {deal.accepted ? "合意見込" : "条件不一致"}
              <br />
              取引枠 {deal.capacity} 個　信用 {deal.credit}　過去 {deal.history}{" "}
              件
              {buy ? (
                <>
                  　品質 {deal.quality}　納期 {deal.delivery} 日
                </>
              ) : (
                <>
                  　原価 {money(p.cost ?? p.price)}
                  。先方の生産計画・販売実績・在庫・資金で取引枠が変わります。
                </>
              )}
            </p>
          )}
        </>
      )}
      {role === 3 && (
        <>
          <Field label="店舗名" initial={store?.name} />
          <label>
            販売価格（基準価格と原価の高い方に対する %）
            <input
              name="rate"
              type="number"
              required
              min={100}
              max={160}
              defaultValue={store?.rate ?? 130}
            />
          </label>
          <p>
            店舗全体で週{3 + Math.floor(skill(g, unit) / 12)}
            個まで。在庫のある商品に販売枠を均等に配分します。
          </p>
          <p>取扱商品（複数選択可）</p>
          <Checks
            options={options}
            chosen={store?.list ?? (step ? [step.target] : [])}
          />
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
              期間売上 {money(ad.sales ?? 0)}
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
              <p>現在の認知度 {p ? awareness(p) : "—"}</p>
            </>
          ) : mode === 1 ? (
            <p>
              企業知名度 {Math.round(fame(g))} ・ 採用や企業間取引に影響します。
            </p>
          ) : (
            <>
              <label>
                発信する経営イベント
                <select required name="message">
                  {ir.length ? (
                    ir.map((r) => (
                      <option key={r.key} value={r.key}>
                        第{r.week}週 {r.text}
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
                発信は各イベント1回。業績や市場の期待に応じて反応が変わります。IRの予算効果は5万円で上限です。
              </small>
            </>
          )}
          <label>
            週次予算（万円）
            <input
              name="budget"
              type="number"
              min={1}
              max={100}
              required
              defaultValue={ad?.budget ?? 5}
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
                defaultValue={ad?.duration ?? 13}
              />
            </label>
          )}
        </>
      )}
    </Modal>
  );
}
