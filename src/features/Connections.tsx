import { RelatedNews } from "./News";
import { useState } from "react";
import { createPortal } from "react-dom";
import { Directory } from "../components/Directory";
import { Crest, RoleIcon, Portrait } from "../components/Visual";
import { Modal, useGame, money } from "../components/ui";
import { roles } from "../engine/catalog";
import { PersonLink } from "./Personnel";
import { ProductLinks } from "./ProductDetails";

export function CompanyPeople({ id }: { id: number }) {
  const { g } = useGame();
  const business = g.economy.firms[id]?.business;
  const jobs = new Map<number, string>();
  for (const u of business?.units ?? g.units)
    for (const member of u.ids) jobs.set(member, roles[u.role] + "　" + u.name);
  for (const group of business?.groups ?? g.economy.groups)
    if (group.manager != null) jobs.set(group.manager, group.name + " 管理職");
  const job = (i: number) => jobs.get(i) ?? "未配属";
  return (
    <>
      <h3>在籍メンバー</h3>
      <Directory
        limit={6}
        data={g.people}
        include={(p, i) =>
          id === g.companies.length
            ? !!p.hired
            : g.economy.profiles[i].employer === id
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
export function CompanyLink({ id }: { id: number }) {
  const { g } = useGame();
  const [shown, show] = useState(false);
  const f = g.economy.firms[id],
    name = g.companies[id]?.name ?? g.name,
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
                  　{x?.listed ? "株価 " + money(x.price) : "未上場"}
                </div>
              </div>
            </div>
            <RelatedNews target={{ company: id }} />
            <ProductLinks company={id} />
            <CompanyPeople id={id} />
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
  const { g, open } = useGame();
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
                  {u.status}　{t?.role === 2 && <CompanyLink id={t.company} />}
                </div>
              </div>
            </div>
            <div className="tabs">
              {action("team", "編成")}
              {!!u.ids.length &&
                (!t || (t.role !== 4 && !(t.role === 0 && t.done))) &&
                action("task", t ? "割当を編集" : "割当")}
              {t && action("release", "解除")}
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
export function Executive({ id }: { id: number }) {
  const { g } = useGame();
  const { ceo } = g.economy.firms[id];
  const [show, toggle] = useState(false);
  return (
    <>
      <button type="button" className="entity" onClick={() => toggle(true)}>
        <Portrait id={-100 - id} />
        {ceo.name}
      </button>
      {show &&
        createPortal(
          <Modal title="経営者プロフィール" close={() => toggle(false)}>
            <div className="identity">
              <Portrait id={-100 - id} />
              <div>
                <strong>
                  {ceo.name}　{ceo.age}歳
                </strong>
                {g.companies[id].name}　代表　／　{ceo.strategy}
              </div>
            </div>
            {ceo.tenure && (
              <article>
                在任記録　第{ceo.tenure.from}〜{ceo.tenure.to}週　最大{" "}
                {ceo.tenure.peak} 名
              </article>
            )}
            <CompanyPeople id={id} />
            <ProductLinks company={id} />
          </Modal>,
          document.body,
        )}
    </>
  );
}
