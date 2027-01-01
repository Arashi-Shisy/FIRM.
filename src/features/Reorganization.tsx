import { seeking } from "../engine/recruitment";
import type { Allocation } from "../engine/restructure";
import { useMemo, useRef, useState } from "react";
import { ArrowRight, ChevronDown, ChevronRight, Network } from "lucide-react";
import { money, RoleBadge, useGame } from "../components/ui";
import { Crest } from "../components/Visual";
import { roleOrder } from "../engine/catalog";
import {
  previewReorganization,
  reorganizationOptions,
  subtreeKeys,
  toggleSubtree,
  type OrgNode,
  type ReorganizationDraft,
} from "../engine/reorganization";

const kindLabel = {
  division: "事業部",
  department: "部署",
  unit: "ユニット",
  person: "人員",
};
type View = { name: string; nodes: OrgNode[] };
type TreeProps = {
  view: View;
  side: "source" | "destination";
  draft: ReorganizationDraft;
  selected?: Set<string>;
  toggle?: (key: string) => void;
  targetNodes?: OrgNode[];
  place?: (key: string, value: string) => void;
  emptyText?: string;
  remaining?: boolean;
};

function OrgTree({
  view,
  side,
  draft,
  selected,
  toggle,
  targetNodes,
  place,
  emptyText,
  remaining,
}: TreeProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const byParent = useMemo(() => {
    const map = new Map<string | undefined, OrgNode[]>();
    for (const n of view.nodes) {
      const a = map.get(n.parent) ?? [];
      a.push(n);
      map.set(n.parent, a);
    }
    return map;
  }, [view.nodes]);
  const roots = byParent.get(undefined) ?? [];
  const laneKeys = [...byParent.entries()].flatMap(([parent, nodes]) =>
    [...new Set(nodes.filter((n) => n.kind === "unit").map((n) => n.role))].map(
      (role) => (parent ?? "root") + ":role:" + role,
    ),
  );
  const isOpen = (k: string, unit = false) => !(collapsed[k] ?? unit);
  const fold = (k: string, unit = false) =>
    setCollapsed((p) => ({ ...p, [k]: isOpen(k, unit) }));
  function list(nodes: OrgNode[], parentKey: string) {
    const groups = nodes.filter(
        (n) => n.kind === "division" || n.kind === "department",
      ),
      units = nodes.filter((n) => n.kind === "unit"),
      people = nodes.filter((n) => n.kind === "person");
    return (
      <>
        {groups.map(node)}
        {roleOrder.map((role) => {
          const matched = units.filter((n) => n.role === role);
          if (!matched.length) return null;
          const k = parentKey + ":role:" + role;
          const large = matched.length > 12;
          return (
            <div className="reorgLane" key={k}>
              <div className="reorgRow reorgRole">
                <button
                  type="button"
                  className="branchToggle"
                  aria-label={
                    isOpen(k, large) ? "職種を折りたたむ" : "職種を展開"
                  }
                  aria-expanded={isOpen(k, large)}
                  onClick={() => fold(k, large)}
                >
                  {isOpen(k, large) ? <ChevronDown /> : <ChevronRight />}
                </button>
                <RoleBadge role={role} />
                <small>{matched.length} ユニット</small>
              </div>
              {isOpen(k, large) && (
                <div className="reorgChildren">{matched.map(node)}</div>
              )}
            </div>
          );
        })}
        {people.map(node)}
      </>
    );
  }
  function node(n: OrgNode) {
    const children = byParent.get(n.key) ?? [],
      unit = n.kind === "unit";
    const keys = selected ? subtreeKeys(view.nodes, n.key) : [];
    const all = !!selected && keys.every((k) => selected.has(k)),
      some = !!selected && keys.some((k) => selected.has(k));
    const group = n.kind === "division" || n.kind === "department";
    const choices = group
      ? (targetNodes?.filter((x) => x.kind === n.kind) ?? [])
      : [];
    return (
      <div className="reorgBranch" key={n.key} data-kind={n.kind}>
        <div className="reorgRow" data-selected={some}>
          {children.length > 0 && (
            <button
              type="button"
              className="branchToggle"
              aria-label={
                n.name + (isOpen(n.key, unit) ? "を折りたたむ" : "を展開")
              }
              aria-expanded={isOpen(n.key, unit)}
              onClick={() => fold(n.key, unit)}
            >
              {isOpen(n.key, unit) ? <ChevronDown /> : <ChevronRight />}
            </button>
          )}
          {toggle && (
            <input
              type="checkbox"
              checked={all}
              aria-label={n.name + "を移管"}
              ref={(el) => {
                if (el) el.indeterminate = some && !all;
              }}
              onChange={() => toggle(n.key)}
            />
          )}
          <span className="reorgNodeName">
            <small>{kindLabel[n.kind]}</small> <b>{n.name}</b>
          </span>
          {unit && (
            <small>
              {children.filter((n) => n.kind === "person").length} 名
            </small>
          )}
          {n.kind === "person" && <small>{money(n.salary ?? 0)}/週</small>}
          {n.detail && (
            <small className="reorgDetail" title={n.detail}>
              {n.detail}
            </small>
          )}
          {place && n.kind !== "person" && (
            <select
              aria-label={n.name + "の承継方法"}
              value={draft.placement[n.key] ?? "keep"}
              onChange={(e) => place(n.key, e.target.value)}
            >
              <option value="keep">構造を維持</option>
              <option value="dissolve">枠組みを解体</option>
              {choices.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.name} に統合
                </option>
              ))}
            </select>
          )}
        </div>
        {children.length > 0 && isOpen(n.key, unit) && (
          <div className="reorgChildren">{list(children, n.key)}</div>
        )}
      </div>
    );
  }
  return (
    <div className="reorgPane" data-side={side}>
      <div className="reorgPaneHead">
        <Crest name={view.name} />
        <b>{view.name}</b>
        <small>
          {side === "source"
            ? remaining
              ? "移管元（残存案）"
              : "移管元（現在）"
            : "移管先（再編後案）"}
        </small>
      </div>
      <div className="reorgPaneActions">
        <button
          type="button"
          onClick={() =>
            setCollapsed(
              Object.fromEntries(
                [...view.nodes.map((n) => n.key), ...laneKeys].map((k) => [
                  k,
                  false,
                ]),
              ),
            )
          }
        >
          すべて展開
        </button>
        <button
          type="button"
          onClick={() =>
            setCollapsed(
              Object.fromEntries(
                [
                  ...view.nodes
                    .filter((n) => n.kind !== "person")
                    .map((n) => n.key),
                  ...laneKeys,
                ].map((k) => [k, true]),
              ),
            )
          }
        >
          組織を折りたたむ
        </button>
      </div>
      <div className="reorgTree">
        {view.nodes.length ? (
          list(roots, "root")
        ) : (
          <p>{emptyText ?? "組織・人員なし"}</p>
        )}
      </div>
    </div>
  );
}

export function Reorganization() {
  const { g, dispatch } = useGame();
  const [allocation, allocate] = useState<Allocation>({});
  const [error, setError] = useState("");
  const [confirming, confirm] = useState(false);
  function toggle(
    field: "products" | "contracts" | "equipment",
    id: number,
    label: string,
  ) {
    const selected = allocation[field] ?? [];
    return (
      <label>
        <input
          type="checkbox"
          checked={selected.includes(id)}
          onChange={(e) => {
            confirm(false);
            allocate({
              ...allocation,
              [field]: e.target.checked
                ? [...selected, id]
                : selected.filter((v) => v !== id),
            });
          }}
        />
        {label}
      </label>
    );
  }
  const options = useMemo(() => reorganizationOptions(g), [g]);
  const initial = (
    kind: ReorganizationDraft["kind"],
    source: number,
  ): ReorganizationDraft => ({
    kind,
    source,
    name: "",
    capital: 100,
    mode: "autonomous",
    selected: [],
    placement: {},
  });
  const [draft, setDraft] = useState<ReorganizationDraft>(() =>
    initial("establish", options.home),
  );
  const [mobile, setMobile] = useState<"source" | "destination">("source");
  const mobileTabs = useRef<HTMLDivElement>(null);
  const switchMobile = (side: "source" | "destination") => {
    setMobile(side);
    mobileTabs.current?.scrollIntoView({ block: "start" });
  };
  const [details, setDetails] = useState(false);
  const [remaining, setRemaining] = useState(false);
  const update = (p: Partial<ReorganizationDraft>) => {
    confirm(false);
    if (p.selected || p.source != null) allocate({});
    setDraft((v) => ({ ...v, ...p }));
  };
  const choices =
    draft.kind === "establish" ? options.sources : options.absorptions;
  const preview = useMemo(() => previewReorganization(g, draft), [g, draft]);
  const start = (kind: ReorganizationDraft["kind"], source: number) => {
    confirm(false);
    allocate({});
    setError("");
    setDraft(initial(kind, source));
    setMobile("source");
    setDetails(false);
    setRemaining(false);
  };
  const nameOf = (id: number) => g.companies[id]?.name ?? g.name;
  const selected = new Set(draft.selected);
  const candidates =
    preview?.source.nodes.filter(
      (n) => n.kind === "person" && selected.has(n.key),
    ) ?? [];
  return (
    <div className="reorg">
      <div className="tabs">
        <button
          type="button"
          className={draft.kind === "establish" ? "on" : ""}
          onClick={() => start("establish", options.home)}
        >
          新規子会社設立
        </button>
        <button
          type="button"
          className={draft.kind === "absorb" ? "on" : ""}
          onClick={() => start("absorb", options.absorptions[0]?.id ?? -1)}
        >
          吸収合併
        </button>
      </div>
      <article className="groupNotice">
        <b>再編計画・プレビュー</b>
        　移管先と配下を確認し、資産・契約を選んで確定してください。
      </article>
      {choices.length === 0 ? (
        <p>
          吸収合併できる稼働中の完全子会社がありません。全支配経路が100%の会社だけが対象です。
        </p>
      ) : (
        <>
          <div className="reorgForm">
            <label>
              {draft.kind === "establish" ? "切り出し元" : "吸収される会社"}
              <select
                aria-label="移管元企業"
                value={draft.source}
                onChange={(e) => start(draft.kind, Number(e.target.value))}
              >
                {choices.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            {draft.kind === "establish" ? (
              <>
                <label>
                  新会社名
                  <input
                    aria-label="新会社名"
                    value={draft.name}
                    onChange={(e) => update({ name: e.target.value })}
                    placeholder="会社名"
                  />
                </label>
                <label>
                  資本金（万円）
                  <input
                    aria-label="資本金"
                    type="number"
                    min={1}
                    step={1}
                    value={draft.capital}
                    onChange={(e) =>
                      update({ capital: Number(e.target.value) })
                    }
                  />
                </label>
                <label>
                  経営方式
                  <select
                    aria-label="経営方式"
                    value={draft.mode}
                    onChange={(e) =>
                      update({
                        mode:
                          e.target.value === "direct" ? "direct" : "autonomous",
                      })
                    }
                  >
                    <option value="autonomous">CEO自律経営</option>
                    <option value="direct">直接経営</option>
                  </select>
                </label>
                <label>
                  CEO候補
                  <select
                    aria-label="CEO候補"
                    value={
                      draft.externalCEO != null
                        ? "hire:" + draft.externalCEO
                        : (draft.ceo ?? "")
                    }
                    onChange={(e) => {
                      const value = e.target.value;
                      update({
                        ceo:
                          value && !value.startsWith("hire:")
                            ? Number(value)
                            : undefined,
                        externalCEO: value.startsWith("hire:")
                          ? Number(value.slice(5))
                          : undefined,
                      });
                    }}
                  >
                    <option value="">移管人員または求職者から選択</option>
                    {candidates.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                    {g.people.map(
                      (p, i) =>
                        seeking(g, i) && (
                          <option key={"hire:" + i} value={"hire:" + i}>
                            社外招へい・{p.name}（現週給 {money(p.salary)}）
                          </option>
                        ),
                    )}
                  </select>
                </label>
              </>
            ) : (
              <div>
                <small>吸収する会社（直接の親会社）</small>
                <b>{preview?.destination?.name ?? "対象外"}</b>
              </div>
            )}
          </div>
          {preview ? (
            <>
              <div className="groupMetrics reorgMetrics">
                <div>
                  <small>移管対象</small>
                  <b>
                    {preview.moved.people} 名・{preview.moved.units} ユニット
                  </b>
                  <small>{preview.moved.groups} 組織</small>
                </div>
                <div>
                  <small>移管後の移管元</small>
                  <b>
                    {preview.remaining.people} 名・{preview.remaining.units}{" "}
                    ユニット
                  </b>
                  <small>週給計 {money(preview.remaining.wages)}</small>
                </div>
                <div>
                  <small>移管後の移管先</small>
                  <b>
                    {preview.receiving.people} 名・{preview.receiving.units}{" "}
                    ユニット
                  </b>
                  <small>週給計 {money(preview.receiving.wages)}</small>
                </div>
                <div>
                  <small>
                    {draft.kind === "establish"
                      ? "出資後の元会社現預金（試算）"
                      : "承継対象の現預金"}
                  </small>
                  <b>{money(preview.capitalAfter ?? preview.cash)}</b>
                  <small>
                    {draft.kind === "establish"
                      ? "資本金 " + money(draft.capital)
                      : "帳簿・負債も承継対象"}
                  </small>
                </div>
              </div>
              <div className="reorgToolbar">
                {draft.kind === "establish" ? (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        update({
                          selected: preview.source.nodes.map((n) => n.key),
                        })
                      }
                    >
                      全選択
                    </button>
                    <button
                      type="button"
                      onClick={() => update({ selected: [], ceo: undefined })}
                    >
                      選択解除
                    </button>
                    <small>
                      組織・ユニット単位で選択し、配下の人員は個別に除外できます。ゼロからの設立も可能です。
                    </small>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => update({ placement: {} })}
                    >
                      すべて構造維持
                    </button>
                    <small>
                      全人員を承継。事業部・部署・ユニットごとに維持／統合／解体を選べます。
                    </small>
                  </>
                )}
              </div>
              {draft.kind === "establish" && (
                <div className="tabs reorgSourceMode">
                  <button
                    type="button"
                    className={!remaining ? "on" : ""}
                    onClick={() => setRemaining(false)}
                  >
                    移管対象を選択
                  </button>
                  <button
                    type="button"
                    className={remaining ? "on" : ""}
                    onClick={() => setRemaining(true)}
                  >
                    元会社の残存案
                  </button>
                </div>
              )}
              <div className="tabs reorgMobile" ref={mobileTabs}>
                <button
                  type="button"
                  className={mobile === "source" ? "on" : ""}
                  onClick={() => switchMobile("source")}
                >
                  移管元の組織
                </button>
                <button
                  type="button"
                  className={mobile === "destination" ? "on" : ""}
                  onClick={() => switchMobile("destination")}
                >
                  移管先の組織案
                </button>
              </div>
              <div className="reorgBoard" data-mobile={mobile}>
                <OrgTree
                  key={"source:" + draft.kind + ":" + draft.source}
                  view={
                    remaining && draft.kind === "establish"
                      ? preview.left
                      : preview.source
                  }
                  remaining={remaining && draft.kind === "establish"}
                  side="source"
                  draft={draft}
                  selected={
                    draft.kind === "establish" && !remaining
                      ? selected
                      : undefined
                  }
                  toggle={
                    draft.kind === "establish" && !remaining
                      ? (k) => {
                          const next = toggleSubtree(
                            preview.source.nodes,
                            draft.selected,
                            k,
                          );
                          update({
                            selected: next,
                            ceo: preview.source.nodes.some(
                              (n) =>
                                n.kind === "person" &&
                                n.id === draft.ceo &&
                                next.includes(n.key),
                            )
                              ? draft.ceo
                              : undefined,
                          });
                        }
                      : undefined
                  }
                  targetNodes={preview.destination?.nodes}
                  place={
                    draft.kind === "absorb"
                      ? (k, v) =>
                          update({ placement: { ...draft.placement, [k]: v } })
                      : undefined
                  }
                />
                <div className="reorgArrow" aria-hidden="true">
                  <ArrowRight />
                </div>
                <OrgTree
                  key={"destination:" + draft.kind + ":" + draft.source}
                  view={preview.right}
                  side="destination"
                  draft={draft}
                  emptyText="移管対象を選択すると、ここに再編後の組織が表示されます。"
                />
              </div>
              <div className="reorgReview">
                <b>
                  <Network /> 承継対象とリスク
                </b>
                <button
                  type="button"
                  aria-expanded={details}
                  onClick={() => setDetails(!details)}
                >
                  {details ? "詳細を閉じる" : "資産・契約の候補を見る"}
                </button>
                <small>
                  品目 {preview.dependencies.products.length} 件　設備{" "}
                  {preview.dependencies.facilities.length} 種　契約{" "}
                  {preview.dependencies.contracts.length} 件
                </small>
              </div>
              {details && (
                <div className="reorgAssets">
                  <p>
                    新設時は移す資産を選択してください。製品権利には完成品在庫を含みます。吸収時は全資産・負債を承継します。
                  </p>
                  {preview.book && (
                    <p>
                      承継対象帳簿：現預金 {money(preview.book.cash)} ／ 在庫{" "}
                      {money(preview.book.inventory)} ／ 設備{" "}
                      {money(preview.book.plant)} ／ 負債{" "}
                      {money(preview.book.liabilities)} ／ 有価証券{" "}
                      {money(preview.book.securities)}
                    </p>
                  )}
                  <h4>製品・在庫候補</h4>
                  {preview.dependencies.products.length ? (
                    preview.dependencies.products.map((p) => (
                      <div className="reorgAsset" key={p.id}>
                        <b>{p.name}</b>
                        <small>
                          {p.own ? "自社製品権利・在庫" : "材料・商品在庫"}
                        </small>
                        <span>
                          {p.qty} 個／{money(p.value)}
                        </span>
                        {draft.kind === "establish" &&
                          (p.own
                            ? toggle("products", p.id, "権利・在庫を移管")
                            : p.qty > 0 && (
                                <label>
                                  移管数
                                  <input
                                    type="number"
                                    min={0}
                                    max={p.qty}
                                    value={allocation.inventory?.[p.id] ?? 0}
                                    onChange={(e) => {
                                      confirm(false);
                                      allocate({
                                        ...allocation,
                                        inventory: {
                                          ...allocation.inventory,
                                          [p.id]: +e.target.value,
                                        },
                                      });
                                    }}
                                  />
                                </label>
                              ))}
                        {p.shared && <span className="warn">両社使用</span>}
                      </div>
                    ))
                  ) : (
                    <small>候補なし</small>
                  )}
                  <h4>設備候補</h4>
                  {preview.dependencies.facilities.length ? (
                    preview.dependencies.facilities.map((f) => (
                      <div className="reorgAsset" key={f.name}>
                        <b>{f.name}</b>
                        <span>
                          {f.lots.length} 件／簿価 {money(f.value)}
                        </span>
                        <small>能力 {f.capacity}pt/週</small>
                        {draft.kind === "establish" &&
                          f.lots.map((l) => (
                            <span key={l.index}>
                              {l.dedicated
                                ? "専用設備 #" +
                                  l.index +
                                  " 自動移管 " +
                                  money(l.value)
                                : toggle(
                                    "equipment",
                                    l.index,
                                    "#" + l.index + " " + money(l.value),
                                  )}
                            </span>
                          ))}
                        {f.shared && <span className="warn">両社使用</span>}
                      </div>
                    ))
                  ) : (
                    <small>候補なし</small>
                  )}
                  <h4>契約候補</h4>
                  {preview.dependencies.contracts.length ? (
                    preview.dependencies.contracts.map((c) => (
                      <div className="reorgAsset" key={c.id}>
                        <b>{c.name}</b>
                        <small>
                          {nameOf(c.partner)} ／ 契約 #{c.id}
                        </small>
                        <span>{c.count} 個/週</span>
                        {draft.kind === "establish" &&
                          toggle("contracts", c.id, "承継")}
                        {c.shared && <span className="warn">要判断</span>}
                      </div>
                    ))
                  ) : (
                    <small>候補なし</small>
                  )}
                </div>
              )}
              <div className="reorgChecks" role="status">
                {preview.issues.map((v) => (
                  <div className="warn" key={v}>
                    要確認：{v}
                  </div>
                ))}
                {preview.warnings.map((v) => (
                  <div key={v}>注意：{v}</div>
                ))}
                {!preview.issues.length && (
                  <b className="enough">組織案の入力確認済み</b>
                )}
                {error && <p className="warn">{error}</p>}
                {confirming && (
                  <p>
                    {preview.source.name} → {preview.right.name}　
                    {draft.kind === "absorb"
                      ? "全資産・負債を承継し、消滅会社の代表は退任します。"
                      : "資本金 " +
                        money(draft.capital) +
                        "・権利 " +
                        (allocation.products?.length ?? 0) +
                        "件・在庫 " +
                        Object.values(allocation.inventory ?? {}).reduce(
                          (n, v) => n + v,
                          0,
                        ) +
                        "個・設備 " +
                        ((allocation.equipment?.length ?? 0) +
                          preview.dependencies.facilities.reduce(
                            (n, f) =>
                              n + f.lots.filter((l) => l.dedicated).length,
                            0,
                          )) +
                        "件・契約 " +
                        (allocation.contracts?.length ?? 0) +
                        "件"}
                  </p>
                )}
                <button
                  className="primary"
                  disabled={
                    !!preview.issues.length ||
                    (draft.kind === "establish" &&
                      draft.ceo == null &&
                      draft.externalCEO == null)
                  }
                  onClick={() => {
                    if (!confirming) {
                      confirm(true);
                      return;
                    }
                    try {
                      dispatch({
                        type: "groupAction",
                        action: "reorganize",
                        draft,
                        allocation,
                      });
                      start(
                        "establish",
                        options.home + Number(draft.kind === "establish"),
                      );
                    } catch (e) {
                      setError((e as Error).message);
                      confirm(false);
                    }
                  }}
                >
                  {confirming ? "再編を確定" : "再編内容を確認"}
                </button>
                {confirming && (
                  <button onClick={() => confirm(false)}>戻る</button>
                )}
              </div>
            </>
          ) : (
            <p>
              対象企業の経営権限が変更されました。移管元を選び直してください。
            </p>
          )}
        </>
      )}
    </div>
  );
}
