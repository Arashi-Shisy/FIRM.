import { ProductLinks } from "./ProductDetails";
import { Mix, Portrait, Gauge, Delta } from "../components/Visual";
import { Directory } from "../components/Directory";
import { useState } from "react";
import { roles } from "../engine";
import { minimum } from "../engine/careers";
import { visible, managerOf, limit, multiplier } from "../engine/economy";
import {
  Panel,
  Modal,
  Table,
  Checks,
  Select,
  Rating,
  useGame,
  Salary,
} from "../components/ui";

export function Personnel() {
  const { g, dispatch, open } = useGame();
  const [tab, setTab] = useState(0),
    [person, inspect] = useState<number>(),
    [edit, setEdit] = useState<number>();
  const e = g.economy;
  function employer(id: number) {
    const p = e.profiles[id];
    if (g.people[id].hired)
      return managerOf(g, id)?.name || g.people[id].unit || "未配属";
    return p.retired
      ? "引退"
      : p.founder ||
          (p.employer == null ? "求職中" : g.companies[p.employer].name);
  }
  const tabs = ["労働市場", "他社人材", "退職者"];
  function rows(mode: number) {
    return (
      <Directory
        key={mode}
        data={g.people}
        titles={headings}
        search={(p, id) => p.name + " " + employer(id)}
        order={{
          年俸が低い順: (p) => -p.salary,
          年齢が若い順: (_, id) => -e.profiles[id].age,
          ...Object.fromEntries(
            roles.map((name, r) => [
              name + "能力順",
              (_: unknown, id: number) => visible(g, id, r) ?? -1,
            ]),
          ),
        }}
        include={(p, id) => {
          const a = e.profiles[id];
          const active = !a.retired && !a.founder && !p.hired;
          return [
            active && a.employer == null,
            active && a.employer != null,
            a.former,
            !!p.hired,
          ][mode];
        }}
        row={(p, id) => [
          <button className="entity" onClick={() => inspect(id)}>
            <Portrait person={p} />
            {p.name}
          </button>,
          e.profiles[id].age,
          employer(id),
          <Salary weekly={p.salary} />,
          ...p.skills.map((_, r) => (
            <>
              <Rating value={visible(g, id, r)} />
              <Delta now={visible(g, id, r)} prev={p.previousSkills?.[r]} />
            </>
          )),
          mode === 0 ? (
            <button onClick={() => dispatch({ type: "hire", id })}>雇用</button>
          ) : (
            <button onClick={() => inspect(id)}>
              {mode === 1 ? "引き抜き" : mode === 2 ? "経歴" : "人事"}
            </button>
          ),
        ]}
      />
    );
  }
  const headings = "氏名 年齢 所属 年俸 " + roles.join(" ") + " 操作";
  return (
    <>
      <Panel
        title={"従業員　" + g.people.filter((p) => p.hired).length + " 名"}
        action={
          <button className="primary" onClick={() => open({ kind: "team" })}>
            ユニット新設
          </button>
        }
      >
        <Mix
          parts={[
            ...roles.map((r, i): [string, number] => [
              r,
              g.units.reduce(
                (n, u) => n + (u.role === i ? u.ids.length : 0),
                0,
              ),
            ]),
            [
              "未配属",
              g.people.filter((p, i) => p.hired && !p.unit && !managerOf(g, i))
                .length,
            ],
          ]}
        />
        {rows(3)}
      </Panel>
      <Panel
        title="組織・管理職"
        action={
          <button onClick={() => setEdit(e.groups.length)}>組織新設</button>
        }
      >
        <Table
          titles="組織 階層 配下 管理職 管理数/上限 能力補正 操作"
          rows={e.groups.map((a, i) => [
            a.name,
            a.division ? "事業部" : "部署",
            a.children
              .map((j) => (a.division ? e.groups[j].name : g.units[j].name))
              .join("・"),
            a.manager == null ? "未配置" : g.people[a.manager].name,
            a.children.length +
              " / " +
              (a.manager == null ? "—" : limit(e.profiles[a.manager])),
            Math.round(multiplier(g, a) * 100) + "%",
            <button onClick={() => setEdit(i)}>編集</button>,
          ])}
        />
      </Panel>
      <Panel
        title={
          <span>
            人材　｜　市場年俸 <Salary weekly={e.wage} />
            　氏名から経歴・評価を確認
          </span>
        }
      >
        <div className="tabs">
          {tabs.map((t, i) => (
            <button
              key={t}
              className={tab === i ? "on" : ""}
              onClick={() => setTab(i)}
            >
              {t}
            </button>
          ))}
        </div>
        {rows(tab)}
      </Panel>
      {person != null && (
        <Profile id={person} close={() => inspect(undefined)} />
      )}
      {edit != null && (
        <Organization index={edit} close={() => setEdit(undefined)} />
      )}
    </>
  );
}
export function Organization({
  index,
  close,
}: {
  index: number;
  close: () => void;
}) {
  const { g, dispatch } = useGame(),
    { groups, profiles } = g.economy;
  const current = groups[index];
  const [division, set] = useState(current?.division ?? false);
  const children = (division ? groups : g.units).map((a, i) =>
    (division && groups[i].division) ||
    groups.some(
      (b, j) =>
        j !== index && b.division === division && b.children.includes(i),
    )
      ? null
      : a.name,
  );
  return (
    <Modal
      title="組織編成"
      close={close}
      ok="保存"
      submit={(f) => {
        const id = Number(f.get("manager"));
        dispatch({
          type: "group",
          index,
          group: {
            name: String(f.get("name")),
            division,
            children: f.getAll("ids").map(Number),
            manager: id < 0 ? null : id,
          },
        });
        close();
      }}
    >
      <label>
        組織名
        <input
          required
          name="name"
          defaultValue={current?.name}
          maxLength={30}
        />
      </label>
      {!current && (
        <Select
          name="level"
          label="階層"
          options={["部署", "事業部"]}
          value={Number(division)}
          onChange={(n) => set(!!n)}
        />
      )}
      <p>
        {division ? "部署" : "ユニット"}を選択（後から組織図で追加できます）
      </p>
      <Checks
        key={String(division)}
        options={children}
        chosen={current?.children}
      />
      <label>
        専任管理職
        <select name="manager" defaultValue={current?.manager ?? -1}>
          <option value={-1}>未配置</option>
          {g.people.map(
            (p, i) =>
              p.hired &&
              (!managerOf(g, i) || current?.manager === i) && (
                <option key={i} value={i}>
                  {p.name}　{p.unit || "専任可"}　
                  {p.known
                    ? "管理 " +
                      profiles[i].management +
                      " / 上限 " +
                      limit(profiles[i])
                    : "未評価"}
                </option>
              ),
          )}
        </select>
      </label>
      <p>
        任命時にユニットを離れます。人事の評価で管理能力と適性が判明します。上限を超えると配下1組織につき補正が12ポイント下がります。
      </p>
    </Modal>
  );
}
function Profile({ id, close }: { id: number; close: () => void }) {
  const { g, dispatch } = useGame(),
    p = g.people[id],
    a = g.economy.profiles[id];
  const [job, setJob] = useState(a.preference),
    [unit, setUnit] = useState(-1);
  const required = minimum(g, id, job);
  return (
    <Modal title={p.name + "　" + a.age + "歳　等級 " + a.rank} close={close}>
      <p>
        {managerOf(g, id)
          ? "管理職・" + managerOf(g, id)?.name
          : roles[a.job] + "職"}
        　年俸 <Salary weekly={p.salary} />
        　志向 {roles[a.preference]}　経験 {a.experience}週
      </p>
      <div className="skills">
        {roles.map((r, i) => {
          const v = visible(g, id, i);
          return (
            <div key={i}>
              {r}　{v != null && <Gauge value={v} />}
              <Rating value={v} />
              <Delta now={v} prev={p.previousSkills?.[i]} />
            </div>
          );
        })}
      </div>
      <Table
        titles="特性 評価"
        rows={[
          ["性格", p.known ? a.personality : "未評価"],
          ...Object.entries({
            専門知識: a.knowledge,
            管理能力: a.management,
            管理適性: a.aptitude,
            勤勉さ: a.diligence,
            センス: a.sense,
            成長性: a.growth,
            意欲: a.motivation,
            忠誠度: a.loyalty,
            満足度: a.satisfaction,
          }).map(([k, v]) => [
            k,
            <Rating
              value={
                p.known || (p.hired && ["意欲", "忠誠度", "満足度"].includes(k))
                  ? v
                  : undefined
              }
            />,
          ]),
        ]}
      />
      {p.hired ? (
        <>
          <div className="tabs">
            {(["評価", "昇進", "昇給", "降格"] as const).map((action) => (
              <button
                type="button"
                key={action}
                disabled={
                  (action === "昇進" && a.rank === 5) ||
                  (action === "降格" && a.rank === 1) ||
                  (action === "評価" && p.known)
                }
                onClick={() => dispatch({ type: "person", id, action })}
              >
                {action}
              </button>
            ))}
          </div>
          <label>
            異動先
            <select value={unit} onChange={(e) => setUnit(+e.target.value)}>
              <option value={-1}>未配属</option>
              {g.units.map((u, i) => (
                <option key={i} value={i}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => {
              dispatch({ type: "person", id, action: "異動", value: unit });
              close();
            }}
          >
            異動
          </button>
        </>
      ) : (
        !a.retired &&
        !a.founder && (
          <>
            <Select
              name="job"
              label="採用時の職種"
              options={roles}
              value={job}
              onChange={setJob}
            />
            <button
              type="button"
              onClick={() => {
                dispatch({ type: "hire", id, job, salary: required });
                close();
              }}
            >
              <span>
                年俸 <Salary weekly={required} /> で
              </span>
              {a.employer == null ? "採用" : "引き抜き"}
            </button>
          </>
        )
      )}
      <ProductLinks person={id} leave={close} />
      <h3>経歴</h3>
      {a.career
        .slice()
        .reverse()
        .map((s, i) => (
          <div key={i}>{s}</div>
        ))}
    </Modal>
  );
}
