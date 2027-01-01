import { isCareerAchievement } from "../engine/careerMilestones";
import {
  aspirationLabel,
  managementHistoryWeeks,
} from "../engine/careerAspiration";
import {
  salaryReviewPlan,
  salaryPolicies,
  maxWeeklySalary,
  type SalaryPolicy,
} from "../engine/salaryReview";
import { quarterReview, reviewLabels } from "../engine/personnelReview";
import {
  applicantAssessment,
  directoryObservation,
  employeeRoleObservation,
  employeeDiligenceObservation,
  employeeManagementObservation,
  observedWorkWeeks,
  observationLabel,
  observationValue,
  recruiterAbility,
  viewerCompany,
} from "../engine/personnelKnowledge";
import { hiring } from "./advice";
import { Hint } from "./Guide";
import { useView } from "../components/navigation";
import { RelatedNews } from "./News";
import { CompanyLink } from "./Connections";
import { createPortal } from "react-dom";
import { ProductLinks } from "./ProductDetails";
import { Mix, Portrait, Gauge } from "../components/Visual";
import { ChoiceTable } from "../components/Comparison";
import { Directory } from "../components/Directory";
import { useState } from "react";
import { roles, roleOrder } from "../engine";
import { minimum } from "../engine/careers";
import { cashPlan } from "../engine/accounting";
import { managerOf, limit, multiplier, calendar } from "../engine/economy";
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
  const [tab, setTab] = useView("peopleTab", 0),
    [person, inspect] = useState<number>(),
    [edit, setEdit] = useState<number>();
  const e = g.economy;
  const company = viewerCompany(g),
    hr = recruiterAbility(g, company);
  function employer(id: number) {
    const p = e.profiles[id];
    if (g.people[id].hired)
      return managerOf(g, id)?.name || g.people[id].unit || "未配属";
    if (p.executive != null) return g.companies[p.executive].name + " 代表";
    return p.retired
      ? "引退"
      : p.founder ||
          (p.employer == null ? "求職中" : g.companies[p.employer].name);
  }
  const [free, setFree] = useView("free", false);
  const [view, change] = useView(
    "peopleView",
    g.people.some((p) => p.hired) ? 0 : 1,
  );
  const [setting, configure] = useState(false);
  const [salaryOpen, setSalaryOpen] = useState(false);
  const [policyIndex, setPolicyIndex] = useState(0);
  const salaryPolicy: SalaryPolicy = (["market", "merit", "all"] as const)[
    policyIndex
  ];
  const salaryPlan = salaryOpen ? salaryReviewPlan(g, salaryPolicy) : [];
  const increase = salaryPlan.reduce((n, r) => n + r.after - r.before, 0);
  const cashForecast = salaryOpen ? cashPlan(g).forecast : 0;
  const storage = "firm-person-columns-v1";
  const traits = [
    "性格",
    "管理能力",
    "勤勉さ",
    "意欲",
    "忠誠度",
    "満足度",
    "志向",
    "実務経験(週)",
    "キャリア志向",
  ];
  const [hidden, hide] = useState<string[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(storage) ?? "null");
      if (Array.isArray(v))
        return v.filter((x) => x !== "氏名" && x !== "操作" && x !== "等級");
    } catch {}
    return traits;
  });
  const [warning, warn] = useState(false);
  function save(v: string[]) {
    hide(v);
    try {
      localStorage.setItem(storage, JSON.stringify(v));
      warn(false);
    } catch {
      warn(true);
    }
  }
  function attributes(i: number) {
    const a = e.profiles[i],
      p = g.people[i];
    const own = !!p.hired;
    return [
      own && observedWorkWeeks(g, company, i) >= 4 ? a.personality : undefined,
      own
        ? observationLabel(employeeManagementObservation(g, company, i))
        : undefined,
      own
        ? observationLabel(employeeDiligenceObservation(g, company, i))
        : undefined,
      own ? a.motivation : undefined,
      own ? a.loyalty : undefined,
      own ? a.satisfaction : undefined,
      roles[a.preference],
      a.experience,
      aspirationLabel(g, i),
    ];
  }
  const tabs = [
    "労働市場",
    "他社人材",
    "自社退職歴あり（再入社含む）",
    "経営者・引退・独立",
  ];
  function rows(mode: number) {
    return (
      <Directory
        key={mode === 3 && free ? "free" : mode}
        memoryKey={mode === 3 && free ? "free" : "people" + mode}
        data={g.people}
        titles={headings}
        hidden={hidden}
        values={(p, id) => [
          p.name,
          e.profiles[id].age,
          employer(id),
          p.salary * 52,
          ...roleOrder.map((r) =>
            observationValue(directoryObservation(g, id, r, hr)),
          ),
          ...attributes(id),
        ]}
        search={(p, id) => p.name + " " + employer(id)}
        order={{
          年俸が低い順: (p) => -p.salary,
          年齢が若い順: (_, id) => -e.profiles[id].age,
          ...Object.fromEntries(
            roleOrder.map((r) => [
              roles[r] + "能力順",
              (_: unknown, id: number) =>
                observationValue(directoryObservation(g, id, r, hr)) ?? -1,
            ]),
          ),
        }}
        include={(p, id) => {
          const a = e.profiles[id];
          const active =
            !a.retired && !a.founder && a.executive == null && !p.hired;
          return [
            active && a.employer == null,
            active && a.employer != null,
            a.former,
            !!p.hired && (!free || (!p.unit && !managerOf(g, id))),
            a.retired || !!a.founder || a.executive != null,
          ][mode];
        }}
        row={(p, id) => [
          <button className="entity" onClick={() => inspect(id)}>
            <Portrait person={p} id={id} />
            {p.name}
            {e.graduates?.own.includes(id) &&
              " ・ " + e.profiles[id].graduation + "年度新卒"}
          </button>,
          e.profiles[id].age,
          employer(id),
          <Salary weekly={p.salary} />,
          ...roleOrder.map((r) =>
            observationLabel(directoryObservation(g, id, r, hr)),
          ),
          ...attributes(id).map((v, i) =>
            typeof v === "number" && i >= 3 && i <= 5 ? (
              <Rating value={v} />
            ) : (
              (v ?? "—")
            ),
          ),
          mode === 0 ? (
            <button onClick={() => dispatch({ type: "hire", id })}>雇用</button>
          ) : (
            <button onClick={() => inspect(id)}>
              {mode === 1
                ? "引き抜き"
                : mode === 2 || mode === 4
                  ? "経歴"
                  : "人事"}
            </button>
          ),
        ]}
      />
    );
  }
  const headings =
    "氏名 年齢 所属 年俸(万円/年) " +
    [...roleOrder.map((i) => roles[i]), ...traits].join(" ") +
    " 操作";
  return (
    <>
      <div className="tabs workspaceTabs">
        {["従業員", "採用・経歴", "組織・管理職"].map((v, i) => (
          <button
            key={v}
            className={view === i ? "on" : ""}
            onClick={() => change(i)}
          >
            {v}
          </button>
        ))}
        <aside />
        <button onClick={() => configure(true)}>表示列</button>
      </div>
      {setting && (
        <Modal
          title="人材一覧の表示列"
          size="compact"
          close={() => configure(false)}
        >
          <div className="columns">
            {headings
              .split(" ")
              .slice(1, -1)
              .map((k) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={!hidden.includes(k)}
                    onChange={(e) =>
                      save(
                        e.target.checked
                          ? hidden.filter((x) => x !== k)
                          : [...hidden, k],
                      )
                    }
                  />
                  {k}
                </label>
              ))}
          </div>
          <div className="tabs">
            <button type="button" onClick={() => save([])}>
              全列表示
            </button>
            <button type="button" onClick={() => save(traits)}>
              初期設定
            </button>
          </div>
          <small>
            {warning
              ? "端末に保存できませんでした"
              : "変更はこの端末に自動保存されます"}
          </small>
        </Modal>
      )}
      {salaryOpen && (
        <Modal
          title="給与見直し"
          close={() => setSalaryOpen(false)}
          ok={salaryPlan.length ? "昇給を確定" : undefined}
          submit={() => {
            if (!salaryPlan.length) throw Error("対象者がいません");
            dispatch({
              type: "salaryReview",
              policy: salaryPolicy,
              expected: salaryPlan.map(({ id, before, after }) => ({
                id,
                before,
                after,
              })),
            });
            setSalaryOpen(false);
          }}
        >
          <Select
            label="見直し方針"
            name="payPolicy"
            options={[...salaryPolicies]}
            value={policyIndex}
            onChange={setPolicyIndex}
          />
          <small>
            {policyIndex === 0
              ? "基準週給を下回る社員を市場相場まで引き上げます。"
              : policyIndex === 1
                ? "直近確定四半期の期待以上の社員を週給1万円昇給します。同じ評価では1回限りです。"
                : "全従業員の週給を1万円引き上げます。"}
          </small>
          <Table
            titles="対象人数 週次給与増 年間給与増"
            rows={[
              [
                salaryPlan.length + "名",
                increase + "万円",
                increase * 52 + "万円",
              ],
            ]}
          />
          <p>
            次週の資金見通し：{cashForecast.toLocaleString("ja-JP")}万円 →{" "}
            {(cashForecast - increase).toLocaleString("ja-JP")}万円
          </p>
          {cashForecast - increase < 0 && (
            <p>資金不足の見込みです。昇給額・運転資金を確認してください。</p>
          )}
          <small>
            給与は次週の給与計算から反映。満足度は勤務環境と待遇により週次で変化し、昇給操作を繰り返しても即時には上がりません。
          </small>
          {salaryPlan.length ? (
            <Directory
              data={salaryPlan}
              limit={10}
              titles="氏名 現年俸 新年俸"
              search={(row) => g.people[row.id].name}
              row={(row) => [
                g.people[row.id].name,
                row.before * 52 + "万円",
                row.after * 52 + "万円",
              ]}
            />
          ) : (
            <p>対象となる従業員はいません。</p>
          )}
        </Modal>
      )}
      {view === 0 && (
        <Panel
          title={"従業員　" + g.people.filter((p) => p.hired).length + " 名"}
          action={
            <>
              <button onClick={() => setSalaryOpen(true)}>給与見直し</button>
              <button
                className="primary"
                onClick={() => open({ kind: "team" })}
              >
                ユニット新設
              </button>
            </>
          }
        >
          <small>
            職種能力は0〜100点、範囲は推定、—は未確認。社員は実働4〜13週で判明します。志向は本人の希望職種。キャリア志向は専門・管理職・挑戦・安定への希望です。実務経験は勤続期間とは別。部署・事業部の管理職は組織画面で任命します。
          </small>
          <Mix
            parts={[
              ...roleOrder.map((i): [string, number] => [
                roles[i],
                g.units.reduce(
                  (n, u) => n + (u.role === i ? u.ids.length : 0),
                  0,
                ),
              ]),
              [
                "専任管理職",
                g.people.filter((p, i) => p.hired && managerOf(g, i)).length,
              ],
              [
                "未配属（管理職除く）",
                g.people.filter(
                  (p, i) => p.hired && !p.unit && !managerOf(g, i),
                ).length,
              ],
            ]}
          />
          <label>
            <input
              type="checkbox"
              checked={free}
              onChange={(e) => setFree(e.target.checked)}
            />
            未配属のみ（管理職除く）
          </label>
          {rows(3)}
        </Panel>
      )}
      {view === 2 && (
        <Panel
          title="組織・管理職"
          action={
            <button onClick={() => setEdit(e.groups.length)}>組織新設</button>
          }
        >
          <small>
            推奨管理数は人数ではなく配下組織数の目安。超過すると能力倍率が下がります。部門と事業部の倍率は乗算。
          </small>
          <Table
            titles="組織 階層 配下 管理職 配下組織数/推奨管理数 組織能力倍率(%) 操作"
            rows={e.groups.map((a, i) => [
              a.name,
              a.division ? "事業部" : "部署",
              a.children
                .map((j) => (a.division ? e.groups[j].name : g.units[j].name))
                .join("・"),
              a.manager == null ? "未配置" : <PersonLink id={a.manager} />,
              a.children.length +
                " / " +
                (a.manager == null ||
                employeeManagementObservation(g, company, a.manager).kind !==
                  "observed"
                  ? "—"
                  : limit(e.profiles[a.manager])),
              Math.round(multiplier(g, a) * 100) + "%",
              <button onClick={() => setEdit(i)}>編集</button>,
            ])}
          />
        </Panel>
      )}
      {view === 1 && (
        <Panel
          title={
            <span>
              人材　｜　労働需給に基づく基準年俸 <Salary weekly={e.wage} />
              　氏名から職歴・採用査定を確認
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
          {rows(tab === 3 ? 4 : tab)}
        </Panel>
      )}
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
      <h4>専任管理職</h4>
      <ChoiceTable
        rows={[
          -1,
          ...g.people.flatMap((p, i) =>
            p.hired && (!managerOf(g, i) || current?.manager === i) ? [i] : [],
          ),
        ]}
        keyOf={(i) => i}
        search={(i) =>
          i < 0
            ? "未配置"
            : g.people[i].name + " " + (g.people[i].unit || "専任可")
        }
        label="管理職候補"
        name="manager"
        initial={[current?.manager ?? -1]}
        columns={[
          {
            label: "氏名",
            left: true,
            value: (i) => (i < 0 ? "未配置" : g.people[i].name),
          },
          {
            label: "現所属",
            left: true,
            value: (i) => (i < 0 ? "—" : g.people[i].unit || "専任可"),
          },
          {
            label: "キャリア志向",
            value: (i) => (i < 0 ? "—" : aspirationLabel(g, i)),
          },
          {
            label: "管理職経験(週)",
            value: (i) => (i < 0 ? undefined : managementHistoryWeeks(g, i)),
          },
          {
            label: "管理能力",
            value: (i) =>
              i >= 0
                ? observationValue(
                    employeeManagementObservation(g, viewerCompany(g), i),
                  )
                : undefined,
            cell: (i) =>
              i >= 0
                ? observationLabel(
                    employeeManagementObservation(g, viewerCompany(g), i),
                  )
                : "—",
          },
          {
            label: "推奨管理数",
            value: (i) =>
              i >= 0 &&
              employeeManagementObservation(g, viewerCompany(g), i).kind ===
                "observed"
                ? limit(profiles[i])
                : undefined,
          },
          {
            label: "年収(万円)",
            value: (i) => (i < 0 ? undefined : g.people[i].salary * 52),
          },
        ]}
      />
      <p>
        任命時にユニットを離れます。管理職としての実務4〜13週で管理能力が判明します。部門と事業部の倍率は乗算。推奨管理数を超えると配下1組織につき補正が12ポイント下がります。
      </p>
    </Modal>
  );
}
export function PersonLink({ id }: { id: number }) {
  const { g } = useGame();
  const [shown, show] = useState(false);
  return (
    <>
      <button type="button" className="entity" onClick={() => show(true)}>
        <Portrait id={id} person={g.people[id]} />
        {g.people[id].name}
      </button>
      {shown &&
        createPortal(
          <Profile id={id} close={() => show(false)} />,
          document.body,
        )}
    </>
  );
}
function Profile({ id, close }: { id: number; close: () => void }) {
  const { g, dispatch, open } = useGame(),
    p = g.people[id],
    a = g.economy.profiles[id];
  const [job, setJob] = useState(a.preference),
    [unit, setUnit] = useState(-1);
  const company = viewerCompany(g),
    hr = recruiterAbility(g, company);
  const required = minimum(g, id, job);
  const reviews = quarterReview(a.reviews, company, g.week);
  const recruiters = g.units.flatMap((u, i) =>
    u.role === 4 &&
    u.ids.length &&
    (!u.task || (u.task.role === 4 && u.task.campaign?.result))
      ? [i]
      : [],
  );
  const firm = a.employer == null ? undefined : g.economy.firms[a.employer];
  const units = firm?.business?.units ?? g.units;
  const groups = firm?.business?.groups ?? g.economy.groups;
  const team = units.find((u) => u.ids.includes(id));
  const department =
    team &&
    groups.find((o) => !o.division && o.children.includes(units.indexOf(team)));
  const office = groups.find((o) => o.manager === id);
  const employer =
    a.executive != null
      ? g.companies[a.executive].name + " 代表"
      : p.hired
        ? g.name
        : a.employer != null
          ? g.companies[a.employer].name
          : a.retired
            ? "引退"
            : a.founder || "求職中";
  const [section, select] = useState(
    a.retired || a.founder || a.executive != null ? 2 : 0,
  );
  return (
    <Modal title={"人物プロフィール　" + a.age + "歳"} close={close}>
      <Hint
        text={
          a.executive != null
            ? p.name +
              "さんは" +
              g.companies[a.executive].name +
              "の経営者です。"
            : p.hired || a.retired || a.founder
              ? p.name +
                "さんの実務経験は" +
                a.experience +
                "週です。志向と評価済みの技能を分けて確認しましょう。"
              : hiring(g, required, 1, id, job, required)
        }
      />
      <div className="identity personnel">
        <Portrait person={p} id={id} />
        <div>
          <strong>{p.name}</strong>
          {a.graduation && " ・ " + a.graduation + "年度新卒"}
          {a.executive != null ? (
            <CompanyLink id={a.executive} />
          ) : a.employer != null ? (
            <CompanyLink id={a.employer} />
          ) : (
            employer
          )}
          　{department?.name}
          <div>
            {a.executive != null
              ? "代表取締役"
              : office
                ? office.name + " 管理職"
                : team
                  ? roles[team.role] +
                    "　" +
                    team.name +
                    "　" +
                    (team.task?.label ?? "待機")
                  : p.hired || firm
                    ? "未配属"
                    : roles[a.job] + "職"}
          </div>
          <small>
            {a.retired || a.founder ? "最終年俸" : "年俸"}{" "}
            <Salary weekly={p.salary} />
            　職種志向 {roles[a.preference]}　キャリア志向{" "}
            {aspirationLabel(g, id)}　実務経験 {a.experience}週（営業
            {a.tradeWeeks?.[0] ?? 0}週・調達{a.tradeWeeks?.[1] ?? 0}週）
          </small>
        </div>
      </div>
      <div className="tabs">
        {["能力・習熟度", "評価・待遇", "経歴・功績"].map((label, i) => (
          <button
            type="button"
            key={label}
            className={section === i ? "on" : ""}
            onClick={() => select(i)}
          >
            {label}
          </button>
        ))}
        <RelatedNews target={{ person: id }} />
      </div>
      {section === 0 && (
        <>
          <div className="skills">
            {roleOrder.map((i) => {
              const observation = p.hired
                ? employeeRoleObservation(g, company, id, i)
                : !a.retired && !a.founder && a.executive == null && job === i
                  ? applicantAssessment(g, company, id, i, hr)
                  : ({ kind: "unknown" } as const);
              return (
                <div key={i}>
                  {roles[i]}　
                  {observation.kind === "observed" && (
                    <Gauge value={observation.value} />
                  )}
                  {observationLabel(observation)}
                </div>
              );
            })}
          </div>
          <small>
            {p.hired
              ? "職種別の実働4週で推定、13週で観測済みになります。"
              : "応募者の希望職種・選考職種の推定範囲を表示しています。"}
          </small>
          <h3>品目経験</h3>
          <Table
            titles="職種 品目 実務相当週"
            rows={[
              ...(a.priorCareer ?? [])
                .filter((r) => r.category)
                .map((r) => [
                  roles[r.role],
                  r.category,
                  Math.round(r.effectiveWeeks),
                ]),
              ...Object.entries(a.productExperience ?? {}).flatMap(
                ([r, categories]) =>
                  Object.entries(categories ?? {}).map(([name, weeks]) => [
                    roles[Number(r)],
                    name,
                    Math.round(weeks),
                  ]),
              ),
            ]}
          />
          {p.hired && (
            <Table
              titles="特性 評価"
              rows={[
                [
                  "性格",
                  observedWorkWeeks(g, company, id) >= 4 ? a.personality : "—",
                ],
                [
                  "管理能力",
                  observationLabel(
                    employeeManagementObservation(g, company, id),
                  ),
                ],
                [
                  "勤勉さ",
                  observationLabel(
                    employeeDiligenceObservation(g, company, id),
                  ),
                ],
                ["意欲", <Rating value={a.motivation} />],
                ["忠誠度", <Rating value={a.loyalty} />],
                ["満足度", <Rating value={a.satisfaction} />],
              ]}
            />
          )}
          {!p.hired &&
            !a.retired &&
            !a.founder &&
            a.executive == null &&
            (a.employer != null ? (
              <>
                {recruiters.length ? (
                  recruiters.map((index) => (
                    <button
                      key={index}
                      type="button"
                      onClick={() => {
                        close();
                        open({ kind: "task", index, recruitTarget: id });
                      }}
                    >
                      {g.units[index].name}で交渉条件を設定
                    </button>
                  ))
                ) : (
                  <p>
                    ヘッドハンティングには手の空いた採用ユニットが必要です。
                  </p>
                )}
              </>
            ) : (
              <>
                <Select
                  name="job"
                  label="採用時の希望職種（必要提示額の算定用・配属は別途）"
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
                  採用
                </button>
              </>
            ))}
        </>
      )}
      {section === 1 && (
        <>
          <h3>四半期の担当実績評価</h3>
          <small>
            自社で観測した担当チームの実績です。素材・資金・設備・市場などの制約は本人の低評価にしません。
          </small>
          {reviews.length ? (
            <Table
              titles="四半期 評価 遂行/目標達成(週) 改善余地(週) 外部制約(週)"
              rows={reviews.map((r) => [
                calendar(r.quarterEnd),
                reviewLabels[r.grade],
                r.counts.met + r.counts.exceeded,
                r.counts.below,
                <>
                  {r.counts.blocked}
                  {Object.entries(r.constraints ?? {}).length > 0 && (
                    <small>
                      {Object.entries(r.constraints ?? {})
                        .map(([reason, n]) => reason + " " + n + "週")
                        .join("・")}
                    </small>
                  )}
                </>,
              ])}
            />
          ) : (
            <p>
              判断材料不足。四半期終了後に評価が表示されます。旧セーブに存在しない実績は推測しません。
            </p>
          )}
          {p.hired && (
            <>
              <h3>待遇・配属</h3>
              <Table
                titles="項目 現在"
                rows={[
                  ["年俸", <Salary weekly={p.salary} />],
                  ["労働市場の基準年俸", <Salary weekly={g.economy.wage} />],
                  ["相場差", (p.salary - g.economy.wage) * 52 + "万円/年"],
                  ["満足度", <Rating value={a.satisfaction} />],
                  ["職種志向", roles[a.preference]],
                  ["キャリア志向", aspirationLabel(g, id)],
                ]}
              />
              <>
                <button
                  type="button"
                  disabled={p.salary >= maxWeeklySalary}
                  onClick={() =>
                    dispatch({ type: "person", id, action: "昇給" })
                  }
                >
                  昇給
                </button>
                <small>
                  週給＋1万円（年俸＋52万円）。翌週以降、待遇・配属に応じ満足度が変化します。
                </small>
                <label>
                  異動先
                  <select
                    value={unit}
                    onChange={(e) => setUnit(+e.target.value)}
                  >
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
                    dispatch({
                      type: "person",
                      id,
                      action: "異動",
                      value: unit,
                    });
                    close();
                  }}
                >
                  異動
                </button>
              </>
            </>
          )}
        </>
      )}
      {section === 2 && (
        <>
          <ProductLinks person={id} leave={close} />
          <details>
            <summary>ゲーム開始以前の職歴</summary>
            {(a.priorCareer ?? []).length ? (
              <Table
                titles="期間 職種 品目 実務相当週"
                rows={(a.priorCareer ?? []).map((r) => [
                  `${r.from}〜${r.to}週`,
                  roles[r.role],
                  r.category ?? "—",
                  r.effectiveWeeks,
                ])}
              />
            ) : (
              <small>
                {a.legacyCareer ? "以前の経歴は不明" : "以前の職歴なし"}
              </small>
            )}
          </details>
          <details open>
            <summary>担当履歴</summary>
            <Directory
              data={a.assignments.slice().reverse()}
              limit={8}
              titles="期間 所属 業務 稼働・在任"
              search={(r) =>
                r.place + r.job + (g.companies[r.company]?.name ?? g.name)
              }
              row={(r) => [
                r.from + "〜" + r.to + "週",
                <>
                  <CompanyLink id={r.company} />
                  <br />
                  {r.place}
                </>,
                r.job,
                <>
                  {r.active}週{r.size != null && "・最大" + r.size + "名"}
                </>,
              ]}
            />
          </details>
          <details open>
            <summary>業務の節目・功績</summary>
            <Directory
              limit={8}
              titles="実績・担当"
              data={a.career.filter(isCareerAchievement).slice().reverse()}
              search={(s) => s}
              row={(s) => [s.replace("［功績］", "")]}
            />
          </details>
          <details open>
            <summary>経歴</summary>
            <Directory
              limit={10}
              titles="経歴"
              data={a.career
                .filter((s) => !isCareerAchievement(s))
                .slice()
                .reverse()}
              search={(s) => s}
              row={(s) => [s]}
            />
          </details>
        </>
      )}
    </Modal>
  );
}
