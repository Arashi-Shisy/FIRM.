import { useState } from "react";
import { Table } from "../components/ui";
import { roles, materials, type Game, type Role } from "../engine";
import { facility, packageFor, retail } from "../engine/facilities";
import {
  hireKey,
  planningLimits,
  type PlanningScenario,
} from "../engine/planningRoom";
import {
  uuid,
  nfmt,
  cash,
  clamp,
  roleOptions,
  ItemField,
  NumberField,
  type Mutate,
} from "./PlanningFields";

export function Investments({
  g,
  p,
  change,
}: {
  g: Game;
  p: PlanningScenario;
  change: Mutate;
}) {
  const [role, setRole] = useState<Role>(1),
    [ability, setAbility] = useState(60),
    [salary, setSalary] = useState(clamp(Math.ceil(g.economy.wage), 1, 100)),
    [count, setCount] = useState(1);
  const keys = [
    ...new Set([retail, ...g.items.flatMap((x) => (x ? [facility(x)] : []))]),
  ];
  const [key, setKey] = useState(keys[0]),
    [size, setSize] = useState<"small" | "large">("small"),
    [lots, setLots] = useState(1);
  const [category, setCategory] = useState(
    g.items.findIndex((x) => x && !x.mat && !x.own),
  );
  function hire() {
    change((d) => {
      const length = Math.min(count, planningLimits.hires - d.hires.length);
      for (let i = 0; i < length; i++)
        d.hires.push({
          key: uuid(),
          name: roles[role] + " 仮" + (d.hires.length + 1),
          role,
          ability,
          salary,
        });
    });
  }
  return (
    <div className="planInvestments">
      <section>
        <h3>仮採用</h3>
        <article>
          <div className="planFormRow">
            <label>
              職種
              <select
                aria-label="仮採用職種"
                value={role}
                onChange={(e) => setRole(+e.target.value as Role)}
              >
                {roleOptions}
              </select>
            </label>
            <NumberField
              label="想定能力"
              value={ability}
              max={100}
              onChange={setAbility}
            />
            <NumberField
              label="週給（万円）"
              value={salary}
              min={1}
              max={100}
              onChange={setSalary}
            />
            <NumberField
              label="人数"
              value={count}
              min={1}
              max={100}
              onChange={setCount}
            />
            <button
              disabled={p.hires.length >= planningLimits.hires}
              onClick={hire}
            >
              ＋ 仮人員を追加
            </button>
          </div>
          <p>
            現実の採用・能力評価は行いません。仮人員は未配置でも給与試算に含みます。
          </p>
          <Table
            titles="仮人員 職種 能力 週給 配置 操作"
            rows={p.hires.map((h) => [
              h.name,
              roles[h.role],
              h.ability,
              cash(h.salary),
              p.units.find((u) => u.staff.includes(hireKey(h.key)))?.name ??
                "未配置",
              <button
                onClick={() =>
                  change((d) => {
                    d.hires = d.hires.filter((x) => x.key !== h.key);
                    d.units.forEach(
                      (u) =>
                        (u.staff = u.staff.filter((x) => x !== hireKey(h.key))),
                    );
                  })
                }
              >
                解除
              </button>,
            ])}
          />
        </article>
      </section>
      <section>
        <h3>設備投資案</h3>
        <article>
          <div className="planFormRow">
            <label>
              設備
              <select
                aria-label="仮設備"
                value={key}
                onChange={(e) => setKey(e.target.value)}
              >
                {keys.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <label>
              規模
              <select
                value={size}
                onChange={(e) => setSize(e.target.value as typeof size)}
              >
                <option value="small">小型 10pt</option>
                <option value="large">大型 30pt</option>
              </select>
            </label>
            <NumberField
              label="設備数"
              value={lots}
              min={1}
              max={99}
              onChange={setLots}
            />
            <button
              disabled={p.additions.length >= planningLimits.equipmentRows}
              onClick={() =>
                change((d) => d.additions.push({ key, size, count: lots }))
              }
            >
              ＋ 設備追加
            </button>
          </div>
          <Table
            titles="追加設備 数 能力 取得費 維持費/週 操作"
            rows={p.additions.map((a, i) => {
              const f = packageFor(a.key, a.size === "large");
              return [
                a.key,
                a.count,
                nfmt(f.capacity * a.count) + "pt",
                cash(f.cost * a.count),
                cash(f.fee * a.count),
                <button onClick={() => change((d) => d.additions.splice(i, 1))}>
                  解除
                </button>,
              ];
            })}
          />
          <small>
            実際の設備購入は行いません。取得費・維持費を別々に試算。
          </small>
        </article>
      </section>
      <section>
        <h3>新製品・事業の構想</h3>
        <article>
          <div className="planFormRow">
            <ItemField
              g={g}
              label="新製品カテゴリ"
              value={category}
              allow={(i) => !g.items[i].mat && !g.items[i].own}
              onChange={setCategory}
            />
            <button
              disabled={p.ideas.length >= planningLimits.ideas}
              onClick={() =>
                change((d) =>
                  d.ideas.push({
                    key: uuid(),
                    category,
                    name: g.items[category].name + "案",
                    price: g.items[category].price,
                    launchWeek: g.week + 13,
                    notes: "",
                  }),
                )
              }
            >
              ＋ 製品案
            </button>
          </div>
          {p.ideas.map((x, i) => (
            <div className="planIdea" key={x.key}>
              <div className="planFormRow">
                <label>
                  {g.items[x.category]?.name} 製品案
                  <input
                    aria-label="仮製品名"
                    value={x.name}
                    onChange={(e) =>
                      change((d) => {
                        d.ideas[i].name = e.target.value;
                      })
                    }
                  />
                </label>
                <NumberField
                  label="想定単価（万円）"
                  value={x.price ?? 1}
                  min={1}
                  max={999999}
                  onChange={(price) =>
                    change((d) => {
                      d.ideas[i].price = price;
                    })
                  }
                />
                <NumberField
                  label="発売予定（通算週）"
                  value={x.launchWeek ?? g.week}
                  min={1}
                  max={999999}
                  onChange={(launchWeek) =>
                    change((d) => {
                      d.ideas[i].launchWeek = launchWeek;
                    })
                  }
                />
                <button onClick={() => change((d) => d.ideas.splice(i, 1))}>
                  解除
                </button>
              </div>
              <label>
                構想メモ
                <textarea
                  aria-label="製品構想メモ"
                  value={x.notes ?? ""}
                  maxLength={2000}
                  onChange={(e) =>
                    change((d) => {
                      d.ideas[i].notes = e.target.value;
                    })
                  }
                />
              </label>
              <small>
                参考BOM：
                {g.items[x.category]
                  ? materials(g.items[x.category])
                      .map((m) => m.name + "×" + m.count)
                      .join("、") || "なし"
                  : "対象不明"}
              </small>
            </div>
          ))}
          <small>
            未開発の製品案は構想メモです。存在しないSKU・販売・売上は生成しません。
          </small>
        </article>
      </section>
    </div>
  );
}
