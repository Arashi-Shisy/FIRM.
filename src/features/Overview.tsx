import { useState } from "react";
import { Chart, Panel, useGame, RoleBadge, money } from "../components/ui";
import { Delta, Mix, Crest } from "../components/Visual";
import type { Unit } from "../engine";
export const important = (s: string) =>
  /不足|なし|完了|不成立|退職|転職|独立|引退|満了|流出|上場/.test(s);
export function state(u: Unit) {
  return !u.ids.length || /不足|なし|不成立/.test(u.status ?? "")
    ? 2
    : !u.task ||
        u.status === "次週から稼働" ||
        (u.task.role === 0 && u.task.done)
      ? 1
      : 0;
}
export function Overview() {
  const { g, go, open } = useGame();
  const [series, set] = useState(2);
  const rows = g.history.slice(-13).filter((r) => series !== 1 || r.accrual);
  const data = rows.map((r) => [r.sales, r.net, r.cash, r.stock][series]);
  const counts = [0, 0, 0];
  for (const u of g.units) counts[state(u)]++;
  const changes = g.history.at(-1)?.log.filter(important) ?? [];
  const free = g.people.filter((p) => p.hired && !p.unit).length;
  return (
    <div className="grid">
      <Panel
        title={
          <>
            <Crest name={g.name} />
            {g.name}　業績推移
          </>
        }
        action={<button onClick={() => go(5)}>財務諸表</button>}
      >
        <div className="tabs">
          {["売上", "純利益", "現預金", "株価指数"].map((s, i) => (
            <button
              key={i}
              className={series === i ? "on" : ""}
              onClick={() => set(i)}
            >
              {s}
            </button>
          ))}
        </div>
        {data.length > 1 ? (
          <Chart
            data={data}
            labels={[
              "第" + rows[0].week + "週　" + data[0].toLocaleString(),
              "第" +
                rows.at(-1)!.week +
                "週　" +
                data.at(-1)!.toLocaleString() +
                (series === 3 ? "" : " 万円"),
            ]}
          />
        ) : (
          <article>
            <h2>
              {data.length
                ? series === 3
                  ? data[0]
                  : money(data[0])
                : "初回決算前"}
            </h2>
            第2週の決算後から推移を表示
          </article>
        )}
      </Panel>
      <Panel
        title="稼働状況"
        action={<button onClick={() => go(7)}>サプライチェーン</button>}
      >
        <Mix
          parts={[
            ["稼働", counts[0]],
            ["待機・完了", counts[1]],
            ["要確認", counts[2]],
          ]}
        />
        <div className="directory">
          <button onClick={() => go(2)}>
            ユニット {g.units.length}
            <Delta now={g.units.length} prev={g.history.at(-2)?.units} />
          </button>
          <button onClick={() => go(1)}>ユニット外 {free} 名</button>
          <button onClick={() => go(3)}>
            自社製品 {g.items.filter((x) => x.own).length}
          </button>
        </div>
        <h3>
          前週の重要事項　{changes.length}
          <aside />
          <button onClick={() => go(6)}>週次報告</button>
        </h3>
        <article>
          {changes.slice(0, 4).map((s, i) => (
            <div key={i} className={s.includes("完了") ? "enough" : "warn"}>
              {s}
            </div>
          ))}
          {!g.units.length ? (
            <button onClick={() => open({ kind: "team" })}>
              最初のユニットを編成
            </button>
          ) : !changes.length ? (
            "特記事項なし"
          ) : null}
        </article>
      </Panel>
    </div>
  );
}
export function Tree() {
  const { g, open } = useGame();
  const [expanded, set] = useState(false);
  const groups = g.economy.groups;
  const attached = new Set(
    groups.filter((a) => !a.division).flatMap((a) => a.children),
  );
  const departments = new Set(
    groups.filter((a) => a.division).flatMap((a) => a.children),
  );
  const unit = (id: number) => {
    const u = g.units[id];
    return (
      <li key={"u" + id}>
        <button
          className="entity"
          onClick={() => open({ kind: "team", index: id })}
        >
          <RoleBadge role={u.role} />
          {u.name}　{u.ids.length}名
        </button>
      </li>
    );
  };
  function branch(i: number): React.ReactNode {
    const a = groups[i];
    return (
      <li key={"g" + i}>
        <b>{a.name}</b>　
        {a.manager == null ? "管理職未配置" : g.people[a.manager].name}
        <ul>{a.children.map((j) => (a.division ? branch(j) : unit(j)))}</ul>
      </li>
    );
  }
  return (
    <details onToggle={(e) => set(e.currentTarget.open)}>
      <summary>
        組織図　{groups.length} 組織 / {g.units.length} ユニット
      </summary>
      {expanded && (
        <article className="tree">
          <Crest name={g.name} />
          {g.name}
          <ul>
            {groups.map((_, i) => !departments.has(i) && branch(i))}
            {g.units.map((_, i) => !attached.has(i) && unit(i))}
          </ul>
        </article>
      )}
    </details>
  );
}
