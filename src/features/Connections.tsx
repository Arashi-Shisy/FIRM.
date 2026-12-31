import { lines } from "../engine/portfolio";
import { isTrade } from "../engine/types";
import { gameDate } from "./display";
import { sharePrice } from "../engine/stocks";
import { RelatedNews } from "./News";
import { useState } from "react";
import { createPortal } from "react-dom";
import { Directory } from "../components/Directory";
import { Crest, RoleIcon, Portrait } from "../components/Visual";
import { Modal, useGame } from "../components/ui";
import { roles } from "../engine/catalog";
import { PersonLink } from "./Personnel";

import { observedSize, sizeLabels } from "../engine/companySize";
import { staffCount } from "../engine/economy";
import { ProductDetails, ProductLinks } from "./ProductDetails";

export function CompanyPeople({ id }: { id: number }) {
  const { g } = useGame();
  const business = g.economy.firms[id]?.business;
  const jobs = new Map<number, string>();
  for (const u of business?.units ?? g.units)
    for (const member of u.ids) jobs.set(member, roles[u.role] + "　" + u.name);
  for (const group of business?.groups ?? g.economy.groups)
    if (group.manager != null) jobs.set(group.manager, group.name + " 管理職");
  const job = (i: number) =>
    g.economy.profiles[i].executive === id
      ? "代表取締役"
      : (jobs.get(i) ?? "未配属");
  return (
    <>
      <h3>在籍メンバー</h3>
      <Directory
        limit={6}
        data={g.people}
        include={(p, i) =>
          id === g.companies.length
            ? !!p.hired
            : g.economy.profiles[i].employer === id ||
              g.economy.profiles[i].executive === id
        }
        titles="氏名 職種 年齢"
        search={(p, i) => p.name + job(i)}
        row={(_, i) => {
          const a = g.economy.profiles[i];
          return [<PersonLink id={i} />, job(i), a.age + "歳"];
        }}
      />
    </>
  );
}
export function CompanyHistory({
  id,
  showExecutives = true,
}: {
  id: number;
  showExecutives?: boolean;
}) {
  const { g } = useGame();
  const [sku, choose] = useState<number>();
  const f = g.economy.firms[id],
    info = g.companies[id],
    b = f.business!;
  const goods = [
    ...new Set([...f.products, ...(info.channel ? (info.buys ?? []) : [])]),
  ];
  const operations =
    info.channel ??
    (f.products.length && f.products.every((i) => g.items[i].mat)
      ? "素材・部品供給"
      : b.units.some((u) => u.task?.role === 3)
        ? "製造・直販"
        : f.products.length
          ? "製造"
          : "");
  const events = [...(b.management?.events ?? [])];
  events.push(...(g.economy.exchange![id].capitalHistory ?? []));
  events.sort((a, b) => a.week - b.week);
  if (f.book.failed != null && !b.absorbed && !f.book.closed)
    events.push({ week: f.book.failed, text: "資金不足で倒産" });
  return (
    <>
      <p>
        {f.founded}年創業　
        {f.book.failed != null || b.absorbed
          ? f.book.closed
            ? "自主廃業"
            : "事業停止"
          : sizeLabels[
              observedSize(g.week - 1, staffCount(g, id), b, f.history).tier
            ]}
        　{operations}　{b.management?.specialty}
        {f.book.failed == null && b.management?.entry && (
          <>
            　{b.management.entry.rebuilding ? "再建中・" : ""}
            {b.management.entry.stage} {b.management.entry.reason}
          </>
        )}
      </p>
      <p>
        {b.absorbed
          ? "吸収合併済み"
          : f.book.failed == null
            ? "現在の取扱品目"
            : f.book.closed
              ? "廃業時の取扱品目"
              : "倒産時の取扱品目"}
        　{goods.map((i) => g.items[i].name).join("・") || "なし"}
      </p>
      {showExecutives && <ExecutiveHistory id={id} />}
      {events.length ? (
        <Directory
          titles="時期 出来事"
          data={events.reverse()}
          search={(a) => a.text}
          row={(a) => [
            gameDate(a.week),
            a.sku != null ? (
              <button
                type="button"
                className="entity"
                onClick={() => choose(a.sku)}
              >
                {a.text}
              </button>
            ) : (
              a.text
            ),
          ]}
        />
      ) : (
        <p>創業後の記録はまだありません。</p>
      )}
      {sku != null &&
        createPortal(
          <Modal
            title={b.inventory[sku].name + "　製品詳細"}
            close={() => choose(undefined)}
          >
            <ProductDetails
              id={sku}
              source={{ company: id, sku }}
              close={() => choose(undefined)}
            />
          </Modal>,
          document.body,
        )}
    </>
  );
}

export function CompanyLink({ id }: { id: number }) {
  const { g } = useGame();
  const [shown, show] = useState(false);
  const [tab, setTab] = useState("人材");
  const f = g.economy.firms[id],
    name = g.companies[id]?.name ?? g.homeView?.name ?? g.name,
    x = g.economy.exchange?.[id];
  return (
    <>
      <button type="button" className="entity" onClick={() => show(true)}>
        <Crest name={name} />
        {name}
      </button>
      {shown &&
        createPortal(
          <Modal title={name + "　企業情報"} close={() => show(false)}>
            <div className="identity">
              <Crest name={name} />
              <div>
                <strong>{name}</strong>
                <div>
                  {f ? (
                    <>
                      経営者 <Executive id={id} />　{f.ceo.strategy}
                    </>
                  ) : (
                    "自社"
                  )}
                  　{x?.listed ? "株価 " + sharePrice(x) : "未上場"}
                </div>
              </div>
            </div>
            <div className="tabs detailTabs">
              {["人材", "製品", ...(f ? ["沿革"] : [])].map((label) => (
                <button
                  key={label}
                  type="button"
                  className={tab === label ? "on" : ""}
                  onClick={() => setTab(label)}
                >
                  {label}
                </button>
              ))}
              <RelatedNews target={{ company: id }} />
            </div>
            {tab === "沿革" && f && <CompanyHistory id={id} />}
            {tab === "製品" && <ProductLinks company={id} />}
            {tab === "人材" && <CompanyPeople id={id} />}
          </Modal>,
          document.body,
        )}
    </>
  );
}
export function UnitLink({
  index,
  count = false,
}: {
  index: number;
  count?: boolean;
}) {
  const { g, open, go } = useGame();
  const [shown, show] = useState(false);
  const u = g.units[index],
    t = u.task;
  const action = (kind: "team" | "task" | "release", label: string) => (
    <button
      type="button"
      onClick={() => {
        show(false);
        open({ kind, index });
      }}
    >
      {label}
    </button>
  );
  return (
    <>
      <button className="entity" type="button" onClick={() => show(true)}>
        {count ? u.ids.length + "名" : u.name}
      </button>
      {shown &&
        createPortal(
          <Modal title={u.name + "　ユニット詳細"} close={() => show(false)}>
            <div className="identity" data-role={u.role}>
              <RoleIcon role={u.role} />
              <div>
                <strong>
                  {roles[u.role]}　{t?.label ?? "未割当"}
                </strong>
                <div>
                  {u.status}　{isTrade(t) && <CompanyLink id={t.company} />}
                </div>
              </div>
            </div>
            <div className="tabs">
              {action("team", "編成")}
              {isTrade(t) && t.contractId && (
                <button
                  type="button"
                  onClick={() => {
                    show(false);
                    open({ kind: "task", index, line: lines(t).length });
                  }}
                >
                  品目管理
                </button>
              )}
              {isTrade(t) && t.contractId ? (
                <button
                  type="button"
                  onClick={() => {
                    show(false);
                    open(null);
                    go("contracts");
                  }}
                >
                  契約一覧
                </button>
              ) : (
                <>
                  {!!u.ids.length &&
                    (!t || !(t.role === 0 && t.done)) &&
                    action("task", t ? "割当を編集" : "割当")}
                  {t && action("release", "解除")}
                </>
              )}
            </div>
            <Directory
              data={u.ids}
              titles="担当者"
              search={(i) => g.people[i].name}
              row={(i) => [<PersonLink id={i} />]}
            />
          </Modal>,
          document.body,
        )}
    </>
  );
}
function ExecutiveHistory({ id }: { id: number }) {
  const { g } = useGame();
  const f = g.economy.firms[id];
  const records = (f.formerExecutives ?? []).slice().reverse();
  return (
    <details>
      <summary>歴代経営者（{records.length}名）</summary>
      {records.length ? (
        <Directory
          data={records}
          titles="経営者 在任期間 退任時年齢 経営方針 最大社員数 退任理由"
          row={(r) => [
            r.person != null ? <PersonLink id={r.person} /> : r.name,
            r.tenure
              ? "通算" + r.tenure.from + "〜" + r.retiredWeek + "週"
              : "就任時期不明〜" + gameDate(r.retiredWeek),
            r.age + "歳",
            r.strategy,
            r.tenure?.peak ?? "—",
            r.reason,
          ]}
          search={(r) => r.name + r.strategy}
        />
      ) : (
        <p>まだ世代交代の記録はありません。</p>
      )}
    </details>
  );
}
export function Executive({ id }: { id: number }) {
  const { g } = useGame();
  const { ceo } = g.economy.firms[id];
  const portraitId = ceo.person ?? -100 - id;
  const person = ceo.person == null ? undefined : g.people[ceo.person];
  const [show, toggle] = useState(false);
  return (
    <>
      <button type="button" className="entity" onClick={() => toggle(true)}>
        <Portrait id={portraitId} person={person} />
        {ceo.name}
      </button>
      {show &&
        createPortal(
          <Modal
            title="経営者プロフィール"
            size="compact"
            close={() => toggle(false)}
          >
            <div className="identity">
              <Portrait id={portraitId} person={person} />
              <div>
                <strong>
                  {ceo.name}　{ceo.age}歳
                </strong>
                {g.companies[id].name}　代表　／　{ceo.strategy}
              </div>
            </div>
            {ceo.tenure && (
              <article>
                在任記録　通算{ceo.tenure.from}〜{ceo.tenure.to}週　最大{" "}
                {ceo.tenure.peak} 名
              </article>
            )}
            {ceo.person != null && (
              <p>
                人物詳細 <PersonLink id={ceo.person} />
              </p>
            )}
            <ExecutiveHistory id={id} />
            <CompanyPeople id={id} />
            <details>
              <summary>企業沿革</summary>
              <CompanyHistory id={id} showExecutives={false} />
            </details>
            <ProductLinks company={id} />
          </Modal>,
          document.body,
        )}
    </>
  );
}
