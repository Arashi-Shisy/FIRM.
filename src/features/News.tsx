import { useView } from "../components/navigation";
import { useState } from "react";
import { createPortal } from "react-dom";
import { Modal, Panel, useGame } from "../components/ui";
import { gameDate as date } from "./display";
import { visibleNews, sections, relations, type Article } from "../engine/news";
import { itemAt, type Ref } from "../engine/lifecycle";
import { CompanyLink } from "./Connections";
import { PersonLink } from "./Personnel";
import { ProductDetails } from "./ProductDetails";
import { ProductMarkets } from "./ProductMarkets";

type Target = { company: number } | { product: Ref } | { person: number };
function related(a: Article, target: Target) {
  if ("company" in target) return a.companies.includes(target.company);
  if ("person" in target) return a.people?.includes(target.person);
  return (
    a.product?.company === target.product.company &&
    a.product.sku === target.product.sku
  );
}
export function RelatedNews({ target }: { target: Target }) {
  const { g } = useGame();
  const [shown, show] = useState(false);
  const label =
    "company" in target
      ? (g.companies[target.company]?.name ?? g.name)
      : "person" in target
        ? g.people[target.person].name
        : itemAt(g, target.product)?.name;
  return (
    <>
      <button type="button" onClick={() => show(true)}>
        関連記事
      </button>
      {shown &&
        createPortal(
          <Modal title={label + "　関連ニュース"} close={() => show(false)}>
            <News target={target} />
          </Modal>,
          document.body,
        )}
    </>
  );
}

const priority = ["", "一般", "注目", "重要"];
function Earlier({ a }: { a: Article }) {
  const { g } = useGame();
  const [selected, open] = useState<Article>();
  const previous: Article[] = [];
  for (const old of visibleNews(g)) {
    if (old.week >= a.week) continue;
    if (
      (a.product && related(old, { product: a.product })) ||
      a.people?.some((id) => old.people?.includes(id)) ||
      (a.market != null && a.market === old.market) ||
      a.companies.some((id) => old.companies.includes(id))
    ) {
      previous.push(old);
      if (previous.length === 3) break;
    }
  }
  if (!previous.length) return null;
  return (
    <div className="newsTrail">
      <small>これまでの動き</small>
      {previous.map((old) => (
        <button
          type="button"
          key={old.week + old.key}
          className="entity"
          onClick={() => open(old)}
        >
          <small>{date(old.week)}</small>
          {old.title}
        </button>
      ))}
      {selected &&
        createPortal(
          <Modal title="過去の記事" close={() => open(undefined)}>
            <Story a={selected} archive />
          </Modal>,
          document.body,
        )}
    </div>
  );
}
function Story({ a, archive = false }: { a: Article; archive?: boolean }) {
  return (
    <div className="story">
      <small>
        {[
          date(a.week) + " 配信",
          a.internal == null ? "公開ニュース" : "社内報",
          a.relations.join("・"),
        ].join("　｜　")}
      </small>
      <h2>{a.title}</h2>
      {a.occurred != null && a.occurred !== a.week && (
        <small>発生　{date(a.occurred)}</small>
      )}
      <p>{a.body}</p>
      <ArticleLinks a={a} /> {!archive && <Earlier a={a} />}
    </div>
  );
}
export function News({ target }: { target?: Target }) {
  const { g } = useGame();
  const [query, search] = useView(target ? undefined : "newsquery", ""),
    [category, filter] = useView(target ? undefined : "newscategory", ""),
    [relation, relate] = useView(target ? undefined : "newsrelation", ""),
    [page, move] = useView(target ? undefined : "newspage", 0),
    [important, focus] = useView(target ? undefined : "newsimportant", false);
  const [chosen, pick] = useView(target ? undefined : "newschosen", "");
  const term = query.trim().toLowerCase();
  const articles = visibleNews(g).filter((a) => {
    if (
      (target && !related(a, target)) ||
      (category && a.section !== category) ||
      (relation && !a.relations.some((r) => r === relation)) ||
      (important && a.importance !== 3)
    )
      return false;
    if (!term) return true;
    return [
      a.title,
      a.body,
      a.section,
      a.internal != null ? "社内報" : "公開ニュース",
      date(a.week),
      a.market != null ? g.items[a.market].name : "",
      ...(a.people?.map((i) => g.people[i].name) ?? []),
      ...a.companies.map((i) => g.companies[i]?.name ?? g.name),
    ]
      .join(" ")
      .toLowerCase()
      .includes(term);
  });
  const perPage = 12,
    start =
      Math.min(page, Math.max(0, Math.floor((articles.length - 1) / perPage))) *
      perPage;
  const rows = articles.slice(start, start + perPage);
  const key = (a: Article) => a.week + "-" + a.key;
  const selected = rows.find((a) => key(a) === chosen) ?? rows[0];
  const reset = () => {
    move(0);
    pick("");
  };
  return (
    <div className="bulletin">
      <Panel
        title={"ニュース　｜　" + date(g.week)}
        action={
          <button
            type="button"
            aria-pressed={important}
            className={important ? "on" : ""}
            onClick={() => {
              reset();
              focus(!important);
            }}
          >
            重要のみ
          </button>
        }
      >
        <div className="directory">
          <input
            type="search"
            aria-label="記事を検索"
            placeholder="見出し・本文・企業名など"
            value={query}
            onChange={(e) => {
              reset();
              search(e.target.value);
            }}
          />
          <select
            aria-label="ニュース分類"
            value={category}
            onChange={(e) => {
              reset();
              filter(e.target.value);
            }}
          >
            <option value="">すべての分類</option>
            {sections.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <select
            aria-label="関係性"
            value={relation}
            onChange={(e) => {
              reset();
              relate(e.target.value);
            }}
          >
            <option value="">すべての関係</option>
            {relations.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <button
            type="button"
            aria-pressed={relation === "自社"}
            className={relation === "自社" ? "on" : ""}
            onClick={() => {
              reset();
              relate(relation === "自社" ? "" : "自社");
            }}
          >
            自社のみ
          </button>
          <button
            type="button"
            className="filterReset"
            disabled={!query && !category && !relation && !important && !page}
            onClick={() => {
              search("");
              filter("");
              relate("");
              focus(false);
              reset();
            }}
          >
            絞り込みリセット
          </button>
          <small>
            {articles.length ? start + 1 : 0}–{start + rows.length} /{" "}
            {articles.length} 件
          </small>
          <button
            type="button"
            disabled={!start}
            onClick={() => move(page - 1)}
          >
            前へ
          </button>
          <button
            type="button"
            disabled={start + perPage >= articles.length}
            onClick={() => move(page + 1)}
          >
            次へ
          </button>
        </div>
        {!selected ? (
          <article>
            {!g.news?.length
              ? "記録されたニュースはありません。"
              : "該当する記事はありません。"}
          </article>
        ) : (
          <div className="newsDesk">
            <div>
              {rows.map((a) => (
                <div key={key(a)}>
                  <button
                    className="headline"
                    type="button"
                    aria-pressed={a === selected}
                    onClick={() => pick(key(a))}
                  >
                    <small>
                      <b data-priority={a.importance}>
                        {priority[a.importance]}
                      </b>
                      {[
                        "",
                        date(a.week),
                        a.section,
                        a.internal != null ? "社内報" : "公開",
                        ...a.relations.filter((r) => r !== "その他"),
                      ].join("　")}
                    </small>
                    <span>{a.title}</span>
                  </button>
                  {a === selected && <Story a={a} />}
                </div>
              ))}
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
}
export function ArticleLinks({ a }: { a: Article }) {
  const { g } = useGame();
  const [detail, show] = useState<"product" | "market">();
  const p = a.product && itemAt(g, a.product);
  const close = () => show(undefined);
  return (
    <>
      {" "}
      <div className="byline">
        {a.companies.map((id) => (
          <CompanyLink key={id} id={id} />
        ))}
        {p && (
          <button
            type="button"
            className="entity"
            onClick={() => show("product")}
          >
            {p.name}
          </button>
        )}
        {a.market != null && (
          <button
            type="button"
            className="entity"
            onClick={() => show("market")}
          >
            {g.items[a.market].name}市場
          </button>
        )}
        {a.people?.map((id) => (
          <PersonLink key={id} id={id} />
        ))}
      </div>
      {detail &&
        createPortal(
          <Modal
            title={detail === "product" ? p!.name + "　製品詳細" : "市場情報"}
            close={close}
          >
            {detail === "product" ? (
              <ProductDetails
                source={a.product}
                id={a.product!.sku}
                close={close}
              />
            ) : (
              <ProductMarkets initial={a.market} />
            )}
          </Modal>,
          document.body,
        )}
    </>
  );
}
