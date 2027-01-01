import { useState } from "react";
import { ItemOptions } from "../components/ItemSelect";
import { RoleIcon } from "../components/Visual";
import { roles, type Game, type Role, type Task, type Trade } from "../engine";
import { isTrade } from "../engine/types";
import { lines, pack } from "../engine/portfolio";
import { canTrade } from "../engine/partners";
import {
  employeeKey,
  hireKey,
  type PlanningScenario,
  type PlanningUnit,
  type PlanningEstimate,
} from "../engine/planningRoom";
import {
  roleOptions,
  ItemField,
  NumberField,
  nfmt,
  unitTask,
  type Mutate,
} from "./PlanningFields";

function TradeEditor({
  g,
  p,
  u,
  update,
}: {
  g: Game;
  p: PlanningScenario;
  u: PlanningUnit;
  update: (patch: Partial<PlanningUnit>) => void;
}) {
  const confirmed = lines(u.task);
  const memos = u.unconfirmedTrade ?? [];
  const rows = [
    ...confirmed.map((t) => ({
      item: t.item,
      count: t.count,
      company: t.company,
      confirmed: t,
    })),
    ...memos.map((t) => ({ ...t, company: -1, confirmed: undefined })),
  ];
  const buy = u.role === 6;
  function setRows(next: typeof rows) {
    if (u.role !== 2 && u.role !== 6) return;
    const role = u.role;
    const real: Trade[] = next
      .filter((t) => t.company >= 0)
      .map((t) => {
        const old = t.confirmed;
        // Preserve exact current contract & product selection only when the actual
        // route is unchanged. Editing a memo never creates a real contract.
        const base =
          old?.item === t.item && old.company === t.company ? old : undefined;
        return {
          ...base,
          role,
          buy,
          company: t.company,
          item: t.item,
          label: g.items[t.item].name,
          count: t.count,
        };
      });
    update({
      task: pack(real),
      unconfirmedTrade: next
        .filter((t) => t.company < 0)
        .map(({ item, count }) => ({ item, count })),
    });
  }
  const edit = (i: number, delta: Partial<(typeof rows)[number]>) =>
    setRows(rows.map((r, k) => (i === k ? { ...r, ...delta } : r)));
  function add() {
    const id = g.items.findIndex(
      (p, i) => p && (!buy || !p.own) && !rows.some((r) => r.item === i),
    );
    if (id >= 0)
      setRows([
        ...rows,
        { item: id, count: 10, company: -1, confirmed: undefined },
      ]);
  }
  return (
    <div className="planTradeEditor">
      {rows.map((t, i) => (
        <div className="planFormRow" key={i}>
          <ItemField
            g={g}
            label="取扱品目"
            value={t.item}
            allow={(id) =>
              (!buy || !g.items[id].own) &&
              !rows.some((r, k) => k !== i && r.item === id)
            }
            onChange={(item) =>
              edit(i, { item, company: -1, confirmed: undefined })
            }
          />
          <label>
            取引先（未定可）
            <select
              aria-label="取引先"
              value={t.company}
              onChange={(e) => edit(i, { company: +e.target.value })}
            >
              <option value={-1}>取引先未定</option>
              {g.companies.flatMap((c, k) =>
                k < p.peerNames.length - 1 &&
                c.name === p.peerNames[k] &&
                (k === t.company ||
                  (k !== g.controlledId && canTrade(g, t.item, k, buy)))
                  ? [
                      <option key={k} value={k}>
                        {c.name}
                      </option>,
                    ]
                  : [],
              )}
              {t.company === p.peerNames.length - 1 && (
                <option value={t.company}>本社</option>
              )}
            </select>
          </label>
          <NumberField
            label="週次目標（個）"
            value={t.count}
            min={1}
            onChange={(count) => edit(i, { count })}
          />
          {t.company < 0 && <small>未確定の構想のみ</small>}
          {t.confirmed?.contractId != null && <small>現行の既契約を保持</small>}
          <button
            aria-label="取扱品目を外す"
            onClick={() => setRows(rows.filter((_, k) => k !== i))}
          >
            解除
          </button>
        </div>
      ))}
      <button onClick={add}>＋ 取扱品目</button>
    </div>
  );
}

function UnitEditor({
  g,
  p,
  e,
  unit,
  change,
}: {
  g: Game;
  p: PlanningScenario;
  e?: PlanningEstimate;
  unit: PlanningUnit;
  change: Mutate;
}) {
  const u = unit,
    t = u.task;
  const update = (patch: Partial<PlanningUnit>) =>
    change((d) =>
      Object.assign(
        d.units.find((x) => x.key === u.key)!,
        patch,
      ),
    );
  const patchTask = (patch: Partial<Task>) =>
    update({ task: { ...t, ...patch } as Task });
  const staffName = (key: string) =>
    p.employees.find((x) => employeeKey(x.id) === key)?.name ??
    p.hires.find((x) => hireKey(x.key) === key)?.name ??
    key;
  const managers = new Set(p.groups.map((a) => a.manager));
  const eligible = [
    ...p.employees
      .filter((x) => !managers.has(x.id))
      .map((x) => ({ key: employeeKey(x.id), name: x.name })),
    ...p.hires
      .filter((x) => x.role === u.role)
      .map((x) => ({ key: hireKey(x.key), name: x.name + "（仮）" })),
  ].filter((x) => !u.staff.includes(x.key));
  function move(key: string) {
    if (!key) return;
    change((d) => {
      d.units.forEach((x) => (x.staff = x.staff.filter((k) => k !== key)));
      d.units.find((x) => x.key === u.key)!.staff.push(key);
    });
  }
  const est = e?.units.find((x) => x.key === u.key);
  return (
    <section className="planUnitDetail">
      <h3>
        <RoleIcon role={u.role} />
        {u.name}
      </h3>
      <article>
        <div className="planFormRow">
          <label>
            ユニット名
            <input
              aria-label="ユニット名"
              value={u.name}
              maxLength={120}
              onChange={(x) => update({ name: x.target.value })}
            />
          </label>
          <label>
            所属部署
            <select
              aria-label="所属部署"
              value={u.department ?? -1}
              onChange={(e) =>
                update({
                  department: +e.target.value < 0 ? undefined : +e.target.value,
                })
              }
            >
              <option value={-1}>本社直轄</option>
              {p.groups.flatMap((a, i) =>
                a.division
                  ? []
                  : [
                      <option key={i} value={i}>
                        {a.name}
                      </option>,
                    ],
              )}
            </select>
          </label>
        </div>
        <div className="planInline">
          <b>
            {roles[u.role]}　{u.staff.length}人
          </b>
          <span>実効能力 {nfmt(est?.ability)}</span>
          {(u.role === 2 || u.role === 6) && (
            <span>管理枠 {nfmt(est?.tradePoints)}pt/週</span>
          )}
        </div>
        <div className="planStaffList">
          {u.staff.map((k) => (
            <span key={k}>
              {staffName(k)}{" "}
              <button
                aria-label={staffName(k) + "を未配置へ"}
                onClick={() =>
                  update({ staff: u.staff.filter((x) => x !== k) })
                }
              >
                ×
              </button>
            </span>
          ))}
          {!u.staff.length && <small>担当者未配置</small>}
        </div>
        <label>
          人員の追加・再配置
          <select
            aria-label="人員の追加・再配置"
            value=""
            onChange={(e) => move(e.target.value)}
          >
            <option value="">社員・仮人員を選択</option>
            {eligible.map((x) => (
              <option key={x.key} value={x.key}>
                {x.name}{" "}
                {p.units.find((v) => v.staff.includes(x.key))?.name ?? "未配置"}
              </option>
            ))}
          </select>
        </label>
        {(u.role === 1 || u.role === 3) && (
          <label>
            設備ライン
            <select
              aria-label="設備ライン"
              value={u.facilityLine ?? ""}
              onChange={(e) =>
                update({
                  facilityLine: (e.target.value ||
                    undefined) as PlanningUnit["facilityLine"],
                })
              }
            >
              <option value="">共有枠（旧方式）</option>
              <option value="small">専用小型 10pt</option>
              <option value="large">専用大型 30pt</option>
            </select>
          </label>
        )}
        {u.role === 2 || u.role === 6 ? (
          <TradeEditor g={g} p={p} u={u} update={update} />
        ) : !t ? (
          <button onClick={() => update({ task: unitTask(g, u.role) })}>
            業務を計画
          </button>
        ) : null}
        {t?.role === 1 && (
          <div className="planFormRow">
            <ItemField
              g={g}
              label="生産品目"
              value={t.item}
              allow={(i) => !!(g.items[i].mat || g.items[i].own)}
              onChange={(item) =>
                patchTask({ item, label: g.items[item].name })
              }
            />
            <NumberField
              label="週産上限（個）"
              value={t.target ?? est?.capacity ?? 0}
              onChange={(target) => patchTask({ target })}
            />
            <NumberField
              label="目標在庫（個）"
              value={t.stock ?? 0}
              onChange={(stock) => patchTask({ stock })}
            />
            <small>
              能力 {nfmt(est?.capacity)}・計画 {nfmt(est?.production)}個/週
            </small>
          </div>
        )}
        {t?.role === 0 && (
          <div className="planFormRow">
            <ItemField
              g={g}
              label="開発カテゴリ・製品"
              value={t.item}
              allow={(i) => !g.items[i].mat}
              onChange={(item) =>
                patchTask({ item, label: g.items[item].name })
              }
            />
            <label>
              製品名（案）
              <input
                aria-label="製品名（案）"
                value={t.name ?? g.items[t.item]?.name ?? ""}
                onChange={(e) => patchTask({ name: e.target.value })}
              />
            </label>
            <label>
              開発方針
              <select
                value={t.effort ?? 1}
                onChange={(e) =>
                  patchTask({ effort: +e.target.value as 0 | 1 | 2 })
                }
              >
                <option value={0}>慎重</option>
                <option value={1}>標準</option>
                <option value={2}>重点</option>
              </select>
            </label>
            <NumberField
              label="開発投資（万円/週）"
              value={t.investment ?? 12}
              min={4}
              max={100}
              onChange={(investment) => patchTask({ investment })}
            />
          </div>
        )}
        {t?.role === 3 && (
          <>
            <NumberField
              label="販売価格倍率（%）"
              value={t.rate}
              min={1}
              max={300}
              onChange={(rate) => patchTask({ rate })}
            />
            <div className="planStaffList">
              {t.list.map((id) => (
                <span key={id}>
                  {g.items[id]?.name}：{nfmt(est?.retailCapacity[id])}個/週
                  <button
                    aria-label={g.items[id]?.name + "を品揃えから外す"}
                    onClick={() => {
                      const selections = { ...t.selections };
                      delete selections[id];
                      patchTask({
                        list: t.list.filter((x) => x !== id),
                        selections,
                      });
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <ItemField
              g={g}
              label="取扱商品を追加"
              value={-1}
              allow={(i) => !g.items[i].mat && !t.list.includes(i)}
              onChange={(i) => patchTask({ list: [...t.list, i] })}
            />
          </>
        )}
        {t?.role === 5 && (
          <div className="planFormRow">
            <label>
              広報対象
              <select
                value={t.mode === 0 ? t.item : -1}
                onChange={(e) =>
                  update({
                    task:
                      +e.target.value < 0
                        ? {
                            role: 5,
                            mode: 1,
                            label: "企業広告案",
                            budget: t.budget,
                            duration: t.duration,
                          }
                        : {
                            role: 5,
                            mode: 0,
                            item: +e.target.value,
                            label: g.items[+e.target.value].name,
                            budget: t.budget,
                            duration: t.duration,
                          },
                  })
                }
              >
                <option value={-1}>企業広告</option>
                <ItemOptions
                  items={g.items}
                  options={g.items.map((p) => (p && !p.mat ? p.name : null))}
                />
              </select>
            </label>
            <NumberField
              label="広報予算（万円/週）"
              value={t.budget ?? 3}
              min={1}
              max={100}
              onChange={(budget) => patchTask({ budget })}
            />
            <NumberField
              label="広報期間（週）"
              value={t.duration ?? 6}
              min={1}
              max={52}
              onChange={(duration) => patchTask({ duration })}
            />
          </div>
        )}
        {t?.role === 4 && (
          <p>
            採用人数・仮能力・給与は「採用・設備・構想」で計画します。採用成立は保証しません。
          </p>
        )}
        <div className="planInline">
          {t && !isTrade(t) && (
            <button onClick={() => update({ task: null })}>業務を解除</button>
          )}
          <button
            onClick={() =>
              change((d) => {
                d.units = d.units.filter((x) => x.key !== u.key);
              })
            }
          >
            計画ユニットを削除
          </button>
        </div>
      </article>
    </section>
  );
}

export function Organization({
  g,
  p,
  e,
  selected,
  setSelected,
  change,
  addUnit,
}: {
  g: Game;
  p: PlanningScenario;
  e?: PlanningEstimate;
  selected: string;
  setSelected: (k: string) => void;
  change: Mutate;
  addUnit: (role: Role) => void;
}) {
  const [role, setRole] = useState<Role>(1);
  const u = p.units.find((x) => x.key === selected) ?? p.units[0];
  const placed = new Set(p.units.flatMap((x) => x.staff));
  const managers = new Set(p.groups.map((a) => a.manager));
  const pool = p.employees.filter(
    (x) => !placed.has(employeeKey(x.id)) && !managers.has(x.id),
  );
  const empty = p.hires.filter((x) => !placed.has(hireKey(x.key)));
  const sections = [
    { name: "本社直轄", index: undefined },
    ...p.groups.flatMap((a, index) =>
      a.division ? [] : [{ name: a.name, index }],
    ),
  ];
  return (
    <div className="planOrg">
      <div className="planOrgList">
        <section>
          <h3>計画組織</h3>
          <article className="planFormRow">
            <select
              aria-label="追加ユニット職種"
              value={role}
              onChange={(e) => setRole(+e.target.value as Role)}
            >
              {roleOptions}
            </select>
            <button onClick={() => addUnit(role)}>＋ ユニット</button>
            <button
              onClick={() =>
                change((d) =>
                  d.groups.push({
                    name: "部署案 " + (d.groups.length + 1),
                    division: false,
                    manager: null,
                    children: [],
                  }),
                )
              }
            >
              ＋ 部署
            </button>
          </article>
        </section>
        {sections.map((a) => (
          <section key={a.index ?? "home"}>
            <h3>{a.name}</h3>
            {p.units
              .filter((x) => x.department === a.index)
              .map((x) => (
                <button
                  key={x.key}
                  className={"planOrgUnit " + (u?.key === x.key ? "on" : "")}
                  onClick={() => setSelected(x.key)}
                >
                  <RoleIcon role={x.role} /> {x.name}
                  <small>
                    {x.staff.length}人　{roles[x.role]}
                  </small>
                </button>
              ))}
            {!p.units.some((x) => x.department === a.index) && (
              <small className="planEmpty">ユニットなし</small>
            )}
          </section>
        ))}
        <section>
          <h3>未配置人員</h3>
          <article>
            <small>
              在籍 {pool.length}人・仮 {empty.length}人
            </small>
            <div className="planStaffList">
              {pool.map((x) => (
                <span key={x.id}>{x.name}</span>
              ))}
              {empty.map((x) => (
                <span key={x.key}>{x.name}（仮）</span>
              ))}
            </div>
          </article>
        </section>
      </div>
      {u ? (
        <UnitEditor key={u.key} g={g} p={p} e={e} unit={u} change={change} />
      ) : (
        <section>
          <h3>ユニットを作成</h3>
          <article>左の職種を選んで、計画ユニットを追加してください。</article>
        </section>
      )}
    </div>
  );
}
