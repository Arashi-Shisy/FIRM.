import { tradeLineReport } from "./tradeReport";
import { lines } from "../engine/portfolio";
import { isTrade } from "../engine/types";
import { activityText } from "./display";
import { useView } from "../components/navigation";
import { UnitLink } from "./Connections";
import { PersonLink } from "./Personnel";
import { useState, type DragEvent } from "react";
import {
  ChevronDown,
  GripVertical,
  Plus,
  Network,
  Layers3,
} from "lucide-react";
import { Crest, Gauge } from "../components/Visual";
import { Modal, RoleBadge, Rating, Table, useGame } from "../components/ui";
import { roles, skill, roleOrder, tradePoints } from "../engine";
import { multiplier, limit } from "../engine/economy";
import { Organization } from "./Personnel";
import { state } from "./Overview";
type Source = { department: boolean; index: number };
const size = 12;
export function Units() {
  const { g, open, dispatch, go } = useGame();
  const groups = g.economy.groups;
  const [edit, setEdit] = useState<number>();
  const [moving, select] = useState<Source>();
  const [drag, setDrag] = useState<Source>();
  const [hover, highlight] = useState<number>();
  const [query, search] = useView("unitsQuery", "");
  const [pages, page] = useView<Record<string, number>>("pages", {});
  const [closed, fold] = useView<Record<string, boolean>>("closed", {});
  const [notice, announce] = useState("");
  const assigned = new Set(
    groups.filter((a) => !a.division).flatMap((a) => a.children),
  );
  const nested = new Set(
    groups.filter((a) => a.division).flatMap((a) => a.children),
  );
  const root = g.units.flatMap((_, i) => (assigned.has(i) ? [] : [i]));
  const counts = [0, 0, 0];
  for (const u of g.units) counts[state(u)]++;
  function title(s: Source) {
    return s.department ? groups[s.index].name : g.units[s.index].name;
  }
  function move(s: Source, parent: number) {
    const dest = parent < 0 ? null : parent;
    dispatch({ type: "move", ...s, parent: dest });
    announce(
      title(s) + " → " + (dest == null ? "本社直轄" : groups[dest].name),
    );
    if (!s.department)
      fold({ ...closed, [parent + ":" + g.units[s.index].role]: false });
    select(undefined);
    search("");
    page({});
  }
  function stop() {
    setDrag(undefined);
    highlight(undefined);
  }
  function source(index: number, department = false) {
    return {
      draggable: !g.book?.failed,
      onDragStart: (e: DragEvent) => {
        e.stopPropagation();
        e.dataTransfer.setData("text/plain", title({ index, department }));
        e.dataTransfer.effectAllowed = "move";
        setDrag({ index, department });
      },
      onDragEnd: stop,
    };
  }
  function target(index: number) {
    const valid =
      drag && (index < 0 || groups[index].division === drag.department);
    return {
      "data-drop": valid ? (hover === index ? "active" : "ready") : undefined,
      onDragOver: (e: DragEvent) => {
        if (valid) {
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = "move";
          highlight(index);
        }
      },
      onDrop: (e: DragEvent) => {
        if (valid && drag) {
          e.preventDefault();
          e.stopPropagation();
          move(drag, index);
          stop();
        }
      },
    };
  }
  function card(index: number) {
    const u = g.units[index],
      t = u.task,
      mode = state(u);
    return (
      <section
        key={index}
        className="station"
        data-role={u.role}
        {...source(index)}
      >
        <div className="stationTop">
          <GripVertical />
          <RoleBadge role={u.role} />
          <button
            className="entity stationName"
            title={u.name}
            onClick={() => open({ kind: "team", index })}
          >
            {u.name}
          </button>
        </div>
        <div className="stationStats">
          <UnitLink index={index} count />
          <span>
            実効能力 <Rating value={u.ids.length ? skill(g, u) : undefined} />{" "}
            点
          </span>
        </div>
        <div className="mission" title={t?.label ?? "未割当"}>
          <span className="missionLabel">
            {isTrade(t) && !t.buy
              ? t.label.replace(/ 売却(?=（|$)/, " 法人向け卸売")
              : (t?.label ?? "未割当")}
          </span>
          {isTrade(t) ? (
            <small
              title={lines(t)
                .map((r) => g.items[r.item].name + " 上限" + r.count + "個/週")
                .join("・")}
            >
              {t.more ? lines(t).length + "品目 " : "週" + t.count + "個 "}管理{" "}
              {u.managed ?? 0}/{u.ids.length ? tradePoints(skill(g, u)) : 0}pt
            </small>
          ) : t?.role === 0 && t.project ? (
            <small>累計 {t.project.cost}万円</small>
          ) : (
            <small>&nbsp;</small>
          )}
        </div>
        <div className="signal" data-mode={mode}>
          <i />
          <span className="stationSignalText" title={u.status ?? "待機中"}>
            {t?.role === 4 && !t.campaign && "旧調査 ・ "}
            {isTrade(t) && t.more
              ? lines(t).filter((r) => tradeLineReport(u, r).issue).length
                ? "一部品目に取引上の課題"
                : "品目別の前週実績"
              : activityText(u.status || "待機中")}
          </span>
          {t?.role === 0 && !t.done && <Gauge value={t.progress ?? 0} />}
        </div>
        {isTrade(t) && t.more && (
          <details className="stationPortfolio">
            <summary>品目別実績（{lines(t).length}品目）</summary>
            <Table
              titles="品目 上限(個/週) 契約実績(個) スポット実績(個) 管理(pt) 状況"
              rows={lines(t).map((r) => {
                const report = tradeLineReport(u, r);
                return [
                  g.items[r.item].name,
                  r.count,
                  report.contract,
                  report.spot,
                  report.points,
                  <span className={report.issue ? "warn" : ""}>
                    {report.reasons.join("・") ||
                      (report.records.length ? "取引実績あり" : report.status)}
                  </span>,
                ];
              })}
            />
          </details>
        )}
        <div className="stationOps">
          {isTrade(t) && t.more && (
            <button
              onClick={() =>
                open({ kind: "task", index, line: lines(t).length })
              }
            >
              品目管理
            </button>
          )}
          {isTrade(t) && t.contractId && !t.more && (
            <button onClick={() => open({ kind: "task", index, line: 1 })}>
              品目追加
            </button>
          )}
          {isTrade(t) && t.contractId ? (
            <button onClick={() => go("contracts")}>契約一覧</button>
          ) : (
            <>
              <button
                disabled={!u.ids.length}
                className={u.task || !u.ids.length ? "" : "primary"}
                onClick={() =>
                  open({ kind: u.task ? "release" : "task", index })
                }
              >
                {u.task ? "解除" : "割当"}
              </button>
              {u.task && !(u.task.role === 0 && u.task.done) && (
                <button onClick={() => open({ kind: "task", index })}>
                  {u.task.role === 4 ? "採用状況" : "割当編集"}
                </button>
              )}
            </>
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

          <button onClick={() => select({ index, department: false })}>
            移動
          </button>
        </div>
      </section>
    );
  }
  function lane(id: number, children: number[]) {
    const term = query.trim().toLowerCase();
    const buckets = roles.map(() => [] as number[]);
    for (const i of children) {
      const u = g.units[i];
      if (
        !term ||
        [u.name, roles[u.role], u.task?.label, u.status]
          .join(" ")
          .toLowerCase()
          .includes(term)
      )
        buckets[u.role].push(i);
    }
    return (
      <>
        {roleOrder.map((role) => {
          const ids = buckets[role];
          if (!ids.length) return null;
          const key = id + ":" + role;
          const expanded = !closed[key];
          const active = ids.filter((i) => state(g.units[i]) === 0).length;
          const blocked = ids.filter((i) => state(g.units[i]) === 2).length;
          const people = ids.reduce((sum, i) => sum + g.units[i].ids.length, 0);
          const last = Math.max(0, Math.ceil(ids.length / size) - 1);
          const current = Math.min(pages[key] ?? (query ? 0 : last), last);
          return (
            <div className="roleLane" key={key} data-role={role}>
              <button
                className="laneToggle"
                aria-expanded={expanded}
                onClick={() => fold({ ...closed, [key]: expanded })}
              >
                <ChevronDown />
                <RoleBadge role={role} />
                <small>
                  {ids.length} ユニット　{people}名
                </small>
                <aside />
                <span className="enough">稼働 {active}</span>
                {blocked > 0 && <span className="warn">要確認 {blocked}</span>}
              </button>
              {expanded && (
                <>
                  <div className="stations">
                    {ids.slice(current * size, (current + 1) * size).map(card)}
                  </div>
                  {last > 0 && (
                    <div className="directory">
                      <button
                        disabled={!current}
                        onClick={() => page({ ...pages, [key]: current - 1 })}
                      >
                        前へ
                      </button>
                      {current + 1} / {last + 1}
                      <button
                        disabled={current === last}
                        onClick={() => page({ ...pages, [key]: current + 1 })}
                      >
                        次へ
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}
        {!term ? (
          <button
            className="addStation"
            onClick={() =>
              open({ kind: "team", parent: id < 0 ? undefined : id })
            }
          >
            <Plus />
            ユニット新設
          </button>
        ) : (
          !buckets.some((ids) => ids.length) && (
            <small>一致するユニットなし</small>
          )
        )}
      </>
    );
  }
  function branch(id: number): React.ReactNode {
    const a = groups[id],
      manager = a.manager,
      bonus = Math.round(multiplier(g, a) * 100);
    return (
      <div
        key={id}
        className={a.division ? "division branch" : "branch"}
        {...target(id)}
      >
        <div className="branchHead" {...(!a.division ? source(id, true) : {})}>
          {a.division ? <Layers3 /> : <GripVertical />}
          <small>{a.division ? "事業部" : "部署"}</small>
          <b>{a.name}</b>
          <small>
            {manager == null ? "管理職未配置" : <PersonLink id={manager} />}
            　配下 {a.children.length}
            {manager != null && " / " + limit(g.economy.profiles[manager])}
          </small>
          <span className={bonus < 100 ? "warn" : bonus > 100 ? "enough" : ""}>
            組織能力倍率 {bonus}%
          </span>
          <aside />
          <button onClick={() => setEdit(id)}>編集</button>
          {!a.division && (
            <button onClick={() => select({ index: id, department: true })}>
              部署を移動
            </button>
          )}
        </div>
        {a.division ? (
          a.children.length ? (
            a.children.map(branch)
          ) : (
            <article>部署をここに移動</article>
          )
        ) : (
          lane(id, a.children)
        )}
      </div>
    );
  }
  return (
    <section
      className="orgBoard"
      onDragLeave={(e) => {
        if (
          !(e.relatedTarget instanceof Node) ||
          !e.currentTarget.contains(e.relatedTarget)
        )
          highlight(undefined);
      }}
    >
      <h3>
        <Network />
        組織図・稼働状況
        <aside />
        <button onClick={() => setEdit(groups.length)}>組織新設</button>
      </h3>
      <div className="directory">
        <input
          type="search"
          aria-label="ユニット検索"
          placeholder="ユニット・部門・仕事を検索"
          value={query}
          onChange={(e) => {
            search(e.target.value);
            fold({});
            page({});
          }}
        />
        <span className="enough">稼働 {counts[0]}</span>
        <small>待機・完了 {counts[1]}</small>
        <span className="warn">要確認 {counts[2]}</span>
        <small role="status">
          {notice || "ドラッグまたは「移動」で所属変更"}
        </small>
      </div>
      <div className="orgRoot" {...target(-1)}>
        <Crest name={g.name} />
        <b>{g.name}</b>
        <small>本社直轄</small>
        <aside />
        <button className="primary" onClick={() => open({ kind: "team" })}>
          <Plus />
          ユニット新設
        </button>
      </div>
      <div className="hierarchy">
        {groups.map((_, i) => !nested.has(i) && branch(i))}
        <div className="branch" {...target(-1)}>
          <div className="branchHead">本社直轄　{root.length} ユニット</div>
          {lane(-1, root)}
        </div>
      </div>
      {edit != null && (
        <Organization index={edit} close={() => setEdit(undefined)} />
      )}
      {moving && (
        <Modal
          title={title(moving) + " の移動先"}
          close={() => select(undefined)}
        >
          {[
            -1,
            ...groups.flatMap((a, i) =>
              a.division === moving.department ? [i] : [],
            ),
          ].map((i) => {
            const current =
              i < 0
                ? !(moving.department ? nested : assigned).has(moving.index)
                : groups[i].children.includes(moving.index);
            return (
              <button
                key={i}
                type="button"
                disabled={current}
                onClick={() => move(moving, i)}
              >
                {i < 0 ? "本社直轄" : groups[i].name}
                {current && "（現在）"}
              </button>
            );
          })}
        </Modal>
      )}
    </section>
  );
}
