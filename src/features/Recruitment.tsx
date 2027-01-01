import { aspirationLabel } from "../engine/careerAspiration";
import { hiring } from "./advice";
import { Hint } from "./Guide";
import { useState } from "react";
import { Comparison, ChoiceTable } from "../components/Comparison";
import {
  applicantAssessment,
  observationLabel,
  viewerCompany,
} from "../engine/personnelKnowledge";
import type { Role } from "../engine/types";
import { Modal, Select, Table, useGame } from "../components/ui";
import { roles, roleOrder, skill } from "../engine";
import { minimum } from "../engine/careers";
import {
  allocate,
  methods,
  recruitment,
  seeking,
  summary,
} from "../engine/recruitment";
import {
  recruitmentCategories,
  experienceLabels,
  cvFamiliarity,
  matchesExperience,
  type ExperienceRequirement,
} from "../engine/recruitmentCriteria";
import { PersonLink } from "./Personnel";

export function Recruitment({
  index,
  target,
}: {
  index: number;
  target?: number;
}) {
  const { g, open, dispatch } = useGame();
  const u = g.units[index],
    t = u.task;
  const c = t?.role === 4 ? t.campaign : undefined;
  const e = g.economy;
  const company = viewerCompany(g);
  const assessment = (i: number, role: number, ability = skill(g, u)) =>
    applicantAssessment(g, company, i, role as Role, ability);
  const [mode, setMode] = useState(target != null ? 2 : (c?.mode ?? 0));
  const [job, setJob] = useState(
    target != null ? e.profiles[target].preference : (c?.job ?? 1),
  );
  const [category, setCategory] = useState(c?.criteria?.category ?? "");
  const [experience, setExperience] = useState<ExperienceRequirement>(
    c?.criteria?.experience ?? "any",
  );
  const categories = recruitmentCategories(g, job as Role);
  const selectedCategory = categories.includes(category) ? category : "";
  const [goal, setGoal] = useState(String(c?.goal ?? 1));
  const [shares, setShares] = useState(() =>
    (c?.shares ?? [30, 20, 25, 0, 10, 5, 10]).map(String),
  );
  const weights = shares.map(Number);
  const total = weights.reduce((a, b) => a + b, 0);
  const counts =
    total === 100 &&
    weights.every((w) => Number.isInteger(w) && w >= 0) &&
    Number.isInteger(+goal) &&
    +goal > 0 &&
    +goal <= 100
      ? allocate(+goal, weights)
      : null;
  const [chosen, choose] = useState(target ?? c?.target);
  const [annual, setAnnual] = useState(
    String(
      (target != null ? minimum(g, target, job) + 1 : (c?.pay ?? e.wage)) * 52,
    ),
  );
  const pay = Number(annual) / 52;
  const candidates =
    mode === 2
      ? e.profiles.flatMap((p, i) =>
          p.employer != null && !p.retired && !p.founder && p.executive == null
            ? [i]
            : [],
        )
      : [];
  const selected =
    chosen != null && candidates.includes(chosen) ? chosen : undefined;
  const applicants =
    c?.offers.filter(
      (i) =>
        seeking(g, i) &&
        minimum(g, i, c.job) <= c.pay &&
        matchesExperience(g, i, c.job as Role, c.criteria),
    ) ?? [];
  const close = () => open(null);
  return (
    <Modal
      title={u.name + " ・ 採用活動"}
      close={close}
      ok={t ? "新しい募集を開始" : "割り当てる"}
      submit={(f) => {
        if (mode === 2 && selected == null)
          throw Error("交渉相手を選択してください");
        const task = recruitment(
          g,
          mode,
          job,
          mode === 1 ? Number(f.get("goal")) : 1,
          pay,
          mode === 2 ? selected : undefined,
          mode === 1 ? weights : undefined,
          mode === 0
            ? {
                category: selectedCategory || undefined,
                experience: selectedCategory ? experience : "any",
              }
            : undefined,
          mode === 0,
        );
        dispatch({ type: t ? "editTask" : "assign", index, task });
        close();
      }}
    >
      <Hint
        text={hiring(
          g,
          pay,
          mode === 1 ? +goal : 1,
          mode === 2 ? selected : undefined,
          job,
        )}
      />
      {c && (
        <>
          <strong>
            {t?.label}　年収 {c.pay * 52}万円
          </strong>
          <p>
            {summary(c)}
            {c.target != null && " ・ " + g.people[c.target].name}
          </p>
          {c.mode === 1 && c.shares && (
            <Table
              titles={c.result ? "職種 入社(名) 目標(名)" : "職種 配属目標(名)"}
              rows={roleOrder
                .filter((j) => c.shares![j])
                .map((j) => [
                  roles[j],
                  ...(c.result ? [c.placements?.[j] ?? 0] : []),
                  allocate(c.goal, c.shares!)[j],
                ])}
            />
          )}
          {c.hires.map((i) => (
            <PersonLink key={i} id={i} />
          ))}
          {c.mode === 0 && !c.result && (
            <>
              <h4>応募者 ・ {applicants.length}名</h4>
              <p>
                {c.criteria?.category ?? "経験品目：不問"} ・{" "}
                {
                  experienceLabels[
                    ["any", "preferred", "required"].indexOf(
                      c.criteria?.experience ?? "any",
                    )
                  ]
                }
              </p>
              <button
                type="button"
                onClick={() => open({ kind: "release", index })}
              >
                募集を終了する
              </button>
              {applicants.length === 0 && (
                <p>
                  条件に合う応募者を探しています。他社への入社や希望条件の変更で応募を取り下げる場合があります。
                </p>
              )}
              <Comparison
                rows={applicants}
                keyOf={(i) => i}
                search={(i) => g.people[i].name}
                label="応募者"
                columns={[
                  {
                    label: "氏名",
                    left: true,
                    value: (i) => g.people[i].name,
                    cell: (i) => <PersonLink id={i} />,
                  },
                  { label: "年齢", value: (i) => e.profiles[i].age },
                  {
                    label: "志向",
                    left: true,
                    value: (i) => roles[e.profiles[i].preference],
                  },
                  {
                    label: "キャリア志向",
                    value: (i) => aspirationLabel(g, i),
                  },
                  {
                    label: roles[c.job] + "能力（推定）",
                    value: (i) => assessment(i, c.job, c.ability).value,
                    cell: (i) =>
                      observationLabel(assessment(i, c.job, c.ability)),
                    emphasis: true,
                  },
                  {
                    label: "経験品目",
                    left: true,
                    value: (i) =>
                      [
                        ...new Set([
                          ...(e.profiles[i].priorCareer ?? [])
                            .filter((r) => r.role === c.job)
                            .flatMap((r) => (r.category ? [r.category] : [])),
                          ...Object.keys(
                            e.profiles[i].productExperience?.[
                              c.job as 0 | 1 | 2 | 3 | 5 | 6
                            ] ?? {},
                          ),
                        ]),
                      ].join("・") || "—",
                  },
                  ...(c.criteria?.category
                    ? [
                        {
                          label: "品目適性（経歴推定）",
                          value: (i: number) => {
                            const v = cvFamiliarity(
                              g,
                              i,
                              c.job as Role,
                              c.criteria!.category!,
                            );
                            return v == null
                              ? "—"
                              : Math.round(70 + 0.3 * v) + "%";
                          },
                        },
                      ]
                    : []),
                  {
                    label: "操作",
                    cell: (i) => (
                      <button
                        type="button"
                        onClick={() =>
                          dispatch({ type: "hire", id: i, campaign: index })
                        }
                      >
                        採用する
                      </button>
                    ),
                  },
                ]}
              />
            </>
          )}
          <h4>次の募集条件</h4>
          {!c.result && (
            <small>
              新しい募集を開始すると、現在の活動と応募受付を終了します。
            </small>
          )}
        </>
      )}
      <Select
        label="採用方法"
        name="method"
        options={methods}
        value={mode}
        onChange={setMode}
      />
      {mode === 1 ? (
        <section>
          <h4>配属予定割合 ・ 合計 {total}%</h4>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(2,minmax(0,1fr))",
              gap: 8,
            }}
          >
            {roleOrder.map((j) => (
              <label key={j}>
                {roles[j]}（%） {counts && counts[j] + "名"}
                <input
                  type="number"
                  min={0}
                  max={100}
                  required
                  value={shares[j]}
                  onChange={(e) =>
                    setShares(
                      shares.map((v, i) => (i === j ? e.target.value : v)),
                    )
                  }
                />
              </label>
            ))}
          </div>
          <small>
            {total !== 100 ? "合計が100%になるよう調整してください。" : ""}
            目標人数の端数は自動調整。能力の推定と志向を考慮して選考します。入社後の配属は自由です。
          </small>
        </section>
      ) : (
        <Select
          label="募集職種"
          name="job"
          options={roles}
          value={job}
          onChange={setJob}
        />
      )}
      {mode === 1 ? (
        <label>
          目標人数
          <input
            name="goal"
            type="number"
            required
            min={1}
            max={100}
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
          />
        </label>
      ) : mode === 2 ? (
        <>
          <h4>交渉相手</h4>
          <ChoiceTable
            rows={candidates}
            keyOf={(i) => i}
            search={(i) =>
              g.people[i].name + " " + g.companies[e.profiles[i].employer!].name
            }
            label="引き抜き候補"
            selected={selected == null ? [] : [selected]}
            onChange={(ids) => choose(Number(ids[0]))}
            columns={[
              { label: "氏名", left: true, value: (i) => g.people[i].name },
              {
                label: "勤務先",
                left: true,
                value: (i) => g.companies[e.profiles[i].employer!].name,
              },
              { label: "年収(万円)", value: (i) => g.people[i].salary * 52 },
              {
                label: "志向",
                left: true,
                value: (i) => roles[e.profiles[i].preference],
              },
              {
                label: "キャリア志向",
                value: (i) => aspirationLabel(g, i),
              },
              {
                label: roles[job] + "能力（推定）",
                value: (i) => assessment(i, job).value,
                cell: (i) => observationLabel(assessment(i, job)),
                emphasis: true,
              },
            ]}
          />
          {selected != null && (
            <p>
              現年収 {g.people[selected].salary * 52}万円 ・{" "}
              {roles[e.profiles[selected].preference]}志向
            </p>
          )}
        </>
      ) : categories.length ? (
        <>
          <label>
            経験品目
            <select
              value={selectedCategory}
              onChange={(e) => {
                setCategory(e.target.value);
                setExperience("any");
              }}
            >
              <option value="">不問</option>
              {categories.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          {selectedCategory && (
            <label>
              経験条件
              <select
                value={experience}
                onChange={(e) =>
                  setExperience(e.target.value as ExperienceRequirement)
                }
              >
                {["any", "preferred", "required"].map((v, i) => (
                  <option key={v} value={v}>
                    {experienceLabels[i]}
                  </option>
                ))}
              </select>
            </label>
          )}
          <small>
            即戦力必須：直接・関連品目の公開職歴から推定した習熟度50以上。実能力を保証する条件ではありません。
          </small>
        </>
      ) : null}
      <label>
        提示年収（万円）
        <input
          type="number"
          required
          min={g.industrial ? 260 : 52}
          max={5200}
          step={52}
          value={annual}
          onChange={(e) => setAnnual(e.target.value)}
        />
      </label>
      <small>
        年収は52万円刻み ・ 週給 {Number(pay.toFixed(2))}万円/週 ・
        労働需給基準年俸 {e.wage * 52}万円/年 ・ 採用実効能力 {skill(g, u)}
        点（応募・調査・交渉） ・ 直接採用費（人件費別） {mode === 2 ? 4 : 2}
        万円 / 週
      </small>
      <p>
        {mode === 1
          ? "次年度第1週に一括入社。残り" +
            (52 - ((g.week - 1) % 52)) +
            "週。早く始めるほど他社との競争で有利です。"
          : mode === 2
            ? "交渉期間は4週。待遇、現職への満足度や忠誠心、企業の知名度や業績で成否が変わります。"
            : "志向一致または職種能力65点以上の求職者を毎週探索・調査します。提示待遇と経験条件に合う候補が応募します。必要な人を採用し、募集終了するまで募集が続きます。"}
      </p>
    </Modal>
  );
}
