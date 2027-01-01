import {
  employeeManagementObservation,
  viewerCompany,
} from "../engine/personnelKnowledge";
import { OrganizationManagement } from "./OrgManagement";
import { status as delegationStatus } from "../engine/delegation";
import { contribution } from "../engine/orgManagement";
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
import { productionPlan } from "../engine/planning";
import { staffingGuide, lineChoice } from "../engine/facilities";
import { Organization } from "./Personnel";
import { state } from "./Overview";
type Source = { department: boolean; index: number };
const size = 12;
export function Units() {
  const { g, open, dispatch, go } = useGame();
  const groups = g.economy.groups;
  const plan = productionPlan(g),
    facilities = plan.facilities;
  const [edit, setEdit] = useState<number>();
  const [manage, setManage] = useState<number>();
  const [moving, select] = useState<Source>();
  const [drag, setDrag] = useState<Source>();
  const [hover, highlight] = useState<number>();
  const [query, search] = useView("unitsQuery", "");
  const [pages, page] = useView<Record<string, number>>("pages", {});
  const [closed, fold] = useView<Record<string, boolean>>("closed", {});
  const [notice, announce] = useState("");
  const term = query.trim().toLowerCase();
  const companyKey = "company";
  const directKey = "direct";
  const branchKey = (id: number) => "branch:" + id;
  const unitKey = (id: number) => "unit:" + g.units[id].name;
  const unitClosed = (id: number) => closed[unitKey(id)] ?? true;
  const expanded = (key: string) => !!term || !closed[key];
  const toggle = (key: string, value: boolean) =>
    fold((previous) => ({ ...previous, [key]: value }));
  const assigned = new Set(
    groups.filter((a) => !a.division).flatMap((a) => a.children),
  );
  const nested = new Set(
    groups.filter((a) => a.division).flatMap((a) => a.children),
  );
  const root = g.units.flatMap((_, i) => (assigned.has(i) ? [] : [i]));
  const counts = [0, 0, 0];
  for (const u of g.units) counts[state(u)]++;
  const all = g.units.map((_, i) => i);
  function descendants(id: number): number[] {
    if (id < 0) return root;
    const group = groups[id];
    return group.division
      ? group.children.flatMap(descendants)
      : group.children;
  }
  function parentNames(id: number) {
    if (id < 0) return [g.name, "本社直轄"];
    return [
      g.name,
      groups[id].name,
      groups.find((a) => a.division && a.children.includes(id))?.name,
    ];
  }
  function matches(index: number, id: number) {
    const u = g.units[index];
    return (
      !term ||
      [
        ...parentNames(id),
        u.name,
        roles[u.role],
        u.task?.label,
        u.status,
        ...lines(u.task).map((r) => g.items[r.item]?.name),
      ]
        .join(" ")
        .toLowerCase()
        .includes(term)
    );
  }
  function branchMatches(id: number): boolean {
    const a = groups[id];
    return (
      !term ||
      parentNames(id).join(" ").toLowerCase().includes(term) ||
      (a.division
        ? a.children.some(branchMatches)
        : a.children.some((i) => matches(i, id)))
    );
  }
  function summary(ids: number[]) {
    const people = new Set(ids.flatMap((i) => g.units[i].ids)).size;
    const active = ids.filter((i) => state(g.units[i]) === 0).length;
    const blocked = ids.filter((i) => state(g.units[i]) === 2).length;
    return (
      <span className="orgSummary">
        <small>
          {ids.length} ユニット　{people}名
        </small>
        <span className="enough">稼働 {active}</span>
        <span className={blocked ? "warn" : ""}>要確認 {blocked}</span>
      </span>
    );
  }
  function setAll(value: boolean) {
    const next: Record<string, boolean> = {
      [companyKey]: false,
      [directKey]: value,
    };
    for (const id of [-1, ...groups.map((_, i) => i)]) {
      if (id >= 0) next[branchKey(id)] = value;
      for (const role of roleOrder) next[id + ":" + role] = value;
    }
    for (const id of all) next[unitKey(id)] = value;
    fold(next);
  }
  function newUnit(parent = -1) {
    const division = groups.findIndex(
      (a) => a.division && a.children.includes(parent),
    );
    fold((previous) => ({
      ...previous,
      [companyKey]: false,
      [directKey]: false,
      [branchKey(parent)]: false,
      [branchKey(division)]: false,
      ...Object.fromEntries(
        roleOrder.map((role) => [`${parent}:${role}`, false]),
      ),
    }));
    open({ kind: "team", parent: parent < 0 ? undefined : parent });
  }
  function branchToggle(key: string, label: string) {
    return (
      <button
        className="branchToggle"
        aria-expanded={expanded(key)}
        aria-label={label + (expanded(key) ? "を折りたたむ" : "を展開")}
        disabled={!!term}
        onClick={() => toggle(key, expanded(key))}
      >
        <ChevronDown />
      </button>
    );
  }
  function title(s: Source) {
    return s.department ? groups[s.index].name : g.units[s.index].name;
  }
  function move(s: Source, parent: number) {
    const dest = parent < 0 ? null : parent;
    dispatch({ type: "move", ...s, parent: dest });
    announce(
      title(s) + " → " + (dest == null ? "本社直轄" : groups[dest].name),
    );
    fold((previous) => ({
      ...previous,
      [companyKey]: false,
      [directKey]: false,
      [branchKey(parent)]: false,
      ...(!s.department
        ? {
            [parent + ":" + g.units[s.index].role]: false,
            [branchKey(
              groups.findIndex(
                (a) => a.division && a.children.includes(parent),
              ),
            )]: false,
          }
        : {}),
    }));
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
    const parent = groups.findIndex(
      (a) => !a.division && a.children.includes(index),
    );
    const u = g.units[index],
      t = u.task,
      mode = state(u),
      unfolded = !!term || !unitClosed(index);
    return (
      <section
        key={index}
        className="station"
        data-expanded={unfolded}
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
          <button
            className="stationToggle"
            aria-expanded={unfolded}
            aria-label={
              u.name + (unfolded ? "の詳細を折りたたむ" : "の詳細を展開")
            }
            disabled={!!term}
            onClick={() => toggle(unitKey(index), unfolded)}
          >
            <ChevronDown />
          </button>
        </div>
        <div className="stationStats">
          <UnitLink index={index} count />
          <span>
            実効能力 <Rating value={u.ids.length ? skill(g, u) : undefined} />{" "}
            点
          </span>
          {(t?.role === 1 || t?.role === 3) && u.facilityLine && (
            <small className={facilities.assigned.get(u)?.length ? "" : "warn"}>
              {facilities.assigned.get(u)?.length
                ? u.facilityLine === "large"
                  ? "専用大型 30pt"
                  : "専用小型 10pt"
                : "専用設備未割当"}
            </small>
          )}
        </div>
        <div className="stationResult">
          <div className="mission" title={t?.label ?? "未割当"}>
            <span className="missionLabel">
              {isTrade(t) && !t.buy
                ? t.label.replace(/ 売却(?=（|$)/, " 法人向け卸売")
                : (t?.label ?? "未割当")}
            </span>
            {isTrade(t) ? (
              <small
                title={lines(t)
                  .map(
                    (r) => g.items[r.item].name + " 上限" + r.count + "個/週",
                  )
                  .join("・")}
              >
                {t.more ? lines(t).length + "品目 " : "週" + t.count + "個 "}
                管理 {u.managed ?? 0}/
                {u.ids.length ? tradePoints(skill(g, u)) : 0}pt
              </small>
            ) : t?.role === 0 && t.project ? (
              <small>累計 {t.project.cost}万円</small>
            ) : null}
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
        </div>
        <div className="stationDetail" hidden={!unfolded}>
          {(t?.role === 1 || t?.role === 3) && (
            <details className="stationPortfolio">
              <summary>
                {t.role === 1 ? "生産ライン" : "店舗設備"}：
                {u.facilityLine ? "専用" : "共用"}
              </summary>
              <small>
                設備配分{" "}
                {t.role === 1
                  ? (plan.points.get(u) ?? 0)
                  : (plan.shops.get(u) ?? 0)}
                pt/週 ・
                {t.role === 1
                  ? " 生産能力 " +
                    (plan.output.get(u) ?? 0) +
                    "個/週 ・ 計画 " +
                    (plan.limits.get(u) ?? 0) +
                    "個"
                  : " 店舗販売枠 " + (plan.shops.get(u) ?? 0) + "pt/週"}
                {u.facilityLine && (
                  <>
                    {" "}
                    ・ 適正人員の目安 {staffingGuide(g, u)}名（現在
                    {u.ids.length}名）
                    {facilities.assigned.get(u)?.map((i) => {
                      const lot = g.book!.equipment[i][2]!;
                      return (
                        " ・ 前週稼働率 " +
                        Math.round((lot.used / lot.capacity) * 100) +
                        "%"
                      );
                    })}
                  </>
                )}
              </small>
              <div className="stationOps">
                <button
                  disabled={!u.facilityLine}
                  onClick={() =>
                    dispatch({ type: "facilityLine", index, size: null })
                  }
                >
                  共用設備に戻す
                </button>
                {t.role === 1 && (
                  <button
                    onClick={() =>
                      open({
                        kind: "team",
                        copyLine: index,
                        parent: parent < 0 ? undefined : parent,
                      })
                    }
                  >
                    ラインを複製
                  </button>
                )}
                {(["small", "large"] as const).map((size) => {
                  const choice = lineChoice(g, u, size)!;
                  const current =
                    u.facilityLine === size &&
                    !!facilities.assigned.get(u)?.length;
                  const buy = !choice.available;
                  return (
                    <button
                      key={size}
                      disabled={
                        current || (buy && !choice.canBuy) || !!g.book?.failed
                      }
                      onClick={() =>
                        dispatch({ type: "facilityLine", index, size, buy })
                      }
                    >
                      {size === "small" ? "小型10pt" : "大型30pt"}{" "}
                      {current
                        ? "割当済"
                        : buy
                          ? choice.cost + "万円で購入・割当"
                          : "割当"}
                    </button>
                  );
                })}
              </div>
            </details>
          )}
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
                        (report.records.length
                          ? "取引実績あり"
                          : report.status)}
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
        </div>
      </section>
    );
  }
  function lane(id: number, children: number[]) {
    const buckets = roles.map(() => [] as number[]);
    for (const i of children)
      if (matches(i, id)) buckets[g.units[i].role].push(i);
    return (
      <>
        {roleOrder.map((role) => {
          const ids = buckets[role];
          if (!ids.length) return null;
          const key = id + ":" + role;
          const show = expanded(key);
          const active = ids.filter((i) => state(g.units[i]) === 0).length;
          const blocked = ids.filter((i) => state(g.units[i]) === 2).length;
          const people = ids.reduce((sum, i) => sum + g.units[i].ids.length, 0);
          const last = Math.max(0, Math.ceil(ids.length / size) - 1);
          const current = Math.min(pages[key] ?? (query ? 0 : last), last);
          return (
            <div className="roleLane" key={key} data-role={role}>
              <button
                className="laneToggle"
                aria-expanded={show}
                disabled={!!term}
                onClick={() => toggle(key, show)}
              >
                <ChevronDown />
                <RoleBadge role={role} />
                <small>
                  {ids.length} ユニット　{people}名
                </small>
                <aside />
                <span className="enough">稼働 {active}</span>
                <span className={blocked ? "warn" : ""}>要確認 {blocked}</span>
              </button>
              {show && (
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
        {term && !buckets.some((ids) => ids.length) && (
          <small>一致するユニットなし</small>
        )}
      </>
    );
  }
  function branch(id: number): React.ReactNode {
    const a = groups[id],
      manager = a.manager,
      bonus = Math.round(multiplier(g, a) * 100);
    if (!branchMatches(id)) return null;
    const key = branchKey(id);
    return (
      <div
        key={id}
        className={a.division ? "division branch" : "branch"}
        {...target(id)}
      >
        <div className="branchHead" {...(!a.division ? source(id, true) : {})}>
          {branchToggle(key, a.name)}
          {a.division ? <Layers3 /> : <GripVertical />}
          <small>{a.division ? "事業部" : "部署"}</small>
          <b>{a.name}</b>
          <small>
            {manager == null ? "管理職未配置" : <PersonLink id={manager} />}　
            {delegationStatus(g, id)}
            {a.proposal && "・承認待ち"}　配下 {a.children.length}
            {manager != null &&
              " / " +
                (employeeManagementObservation(g, viewerCompany(g), manager)
                  .kind === "observed"
                  ? limit(g.economy.profiles[manager])
                  : "—")}
          </small>
          <span className={bonus < 100 ? "warn" : bonus > 100 ? "enough" : ""}>
            組織能力倍率 {bonus}%
          </span>
          {summary(descendants(id))}
          {a.actual && (
            <small className={contribution(a.actual) < 0 ? "warn" : ""}>
              前週貢献 {contribution(a.actual).toLocaleString()}万円
            </small>
          )}
          <aside />
          <button onClick={() => setManage(id)}>経営管理</button>
          {!a.division && (
            <button className="addStation" onClick={() => newUnit(id)}>
              <Plus />
              ユニット新設
            </button>
          )}
          <button onClick={() => setEdit(id)}>編集</button>
          {!a.division && (
            <button onClick={() => select({ index: id, department: true })}>
              部署を移動
            </button>
          )}
        </div>
        {expanded(key) &&
          (a.division ? (
            a.children.length ? (
              a.children.map(branch)
            ) : (
              <article>部署をここに移動</article>
            )
          ) : (
            lane(id, a.children)
          ))}
      </div>
    );
  }
  return (
    <section
      className="orgBoard orgCompact"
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
            page({});
          }}
        />
        <button
          type="button"
          className="filterReset"
          disabled={!query}
          onClick={() => {
            search("");
            page({});
          }}
        >
          絞り込みリセット
        </button>
        <button disabled={!!term} onClick={() => setAll(false)}>
          すべて展開
        </button>
        <button disabled={!!term} onClick={() => setAll(true)}>
          すべて折りたたむ
        </button>
        <span className="enough">稼働 {counts[0]}</span>
        <small>待機・完了 {counts[1]}</small>
        <span className={counts[2] ? "warn" : ""}>要確認 {counts[2]}</span>
        <small role="status">
          {notice || "ドラッグまたは「移動」で所属変更"}
        </small>
      </div>
      <div className="orgRoot" {...target(-1)}>
        {branchToggle(companyKey, g.name)}
        <Crest name={g.name} />
        <b>{g.name}</b>
        <small>全社</small>
        {summary(all)}
        <aside />
        {groups.length > 0 && (
          <button onClick={() => setManage(-1)}>組織収益</button>
        )}
        <button className="primary" onClick={() => newUnit()}>
          <Plus />
          ユニット新設
        </button>
      </div>
      {expanded(companyKey) && (
        <div className="hierarchy">
          {groups.map((_, i) => !nested.has(i) && branch(i))}
          <div className="branch" {...target(-1)}>
            <div className="branchHead">
              {branchToggle(directKey, "本社直轄")}
              <b>本社直轄</b>
              {summary(root)}
            </div>
            {expanded(directKey) && lane(-1, root)}
          </div>
        </div>
      )}
      {manage != null && (
        <OrganizationManagement
          index={manage < 0 ? undefined : manage}
          close={() => setManage(undefined)}
        />
      )}
      {edit != null && (
        <Organization index={edit} close={() => setEdit(undefined)} />
      )}
      {moving && (
        <Modal
          title={title(moving) + " の移動先"}
          size="compact"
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
