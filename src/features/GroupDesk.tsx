import { useState } from "react";
import { useGame, money } from "../components/ui";
import { Directory } from "../components/Directory";
import type { GroupCompany } from "../engine/groupManagement";
import {
  employer,
  policies,
  title,
  type GroupCommand,
} from "../engine/groupControl";
import { standalone } from "../engine/consolidation";
import { lines } from "../engine/portfolio";
import { firmState } from "../engine/business";
import { ipoReference, quoteStock } from "../engine/stocks";
type Props = { companies: GroupCompany[] };
export function GroupDesk({ companies }: Props) {
  const [choice, pick] = useState(-1);
  const company = companies.find((c) => c.id === choice) ?? companies[0];
  if (!company) return <p>稼働中の子会社がありません。</p>;
  return (
    <>
      <label>
        指示先
        <select value={company.id} onChange={(e) => pick(+e.target.value)}>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <Instructions key={company.id} company={company} />
    </>
  );
}
function Instructions({ company: c }: { company: GroupCompany }) {
  const { g, dispatch } = useGame(),
    id = c.id,
    f = g.economy.firms[id],
    b = f.business!,
    home = g.companies.length,
    parent = c.parent!,
    full = c.authority.mayDirect;
  const [result, show] = useState(""),
    [reserve, budget] = useState(b.reserve ?? 0),
    [policy, set] = useState(f.ceo.strategy),
    [amount, input] = useState(1),
    [person, choose] = useState(-1),
    [reverse, flip] = useState(false),
    [unit, team] = useState(-1),
    [staff, pick] = useState(-1),
    [term, weeks] = useState(13),
    [pricing, priceMode] = useState<"market" | "custom" | "cost">("market"),
    [price, bid] = useState(1),
    [count, qty] = useState(1),
    [desk, select] = useState(0);
  const staffOf = (i: number) =>
    g.people.flatMap((p, j) =>
      employer(g, j) === i &&
      !g.economy.profiles[j].retired &&
      g.economy.profiles[j].executive == null
        ? [
            <option key={j} value={j}>
              {p.name}（週給 {money(p.salary)}）
            </option>,
          ]
        : [],
    );
  function run(cmd: GroupCommand) {
    try {
      dispatch(cmd);
      show("反映しました");
      choose(-1);
      pick(-1);
    } catch (e) {
      show((e as Error).message);
    }
  }
  const child = firmState(g, id),
    seller = reverse ? child : g,
    receiver = reverse ? g : child;
  const desks = seller.units.flatMap((u, index) =>
    u.role === 2
      ? lines(u.task).map((t, line) => ({
          index,
          line,
          label: u.name + "・" + seller.items[t.item].name,
        }))
      : [],
  );
  const x = g.economy.exchange![id],
    loan = g.group?.loans.find((l) => l.from === parent && l.to === id);
  const action = (cmd: GroupCommand, label: string) => (
    <button key={label} onClick={() => run(cmd)}>
      {label}
    </button>
  );
  return (
    <>
      <article>
        <b>
          {c.name}　{b.direct ? "直接経営" : "CEO自律経営"}
        </b>
        　親会社 {title(g, parent)}　現預金 {money(c.cash ?? 0)}　CEO {c.ceo}
        {full &&
          action(
            { type: "groupAction", id, action: "mode", direct: !b.direct },
            b.direct ? "自律経営へ" : "直接経営へ",
          )}
        {full &&
          b.direct &&
          action({ type: "groupAction", id, action: "focus" }, "操作先に指定")}
        {g.group?.focus != null &&
          action(
            { type: "groupAction", id: home, action: "focus" },
            "本社に戻る",
          )}
        <p role="status">{result}</p>
      </article>
      <h3>経営方針・人事</h3>
      <label>
        方針
        <select value={policy} onChange={(e) => set(e.target.value)}>
          {policies.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      <label>
        事業資金の留保予算（万円）
        <input
          type="number"
          min={0}
          value={reserve}
          onChange={(e) => budget(+e.target.value)}
        />
      </label>
      {action(
        { type: "groupAction", action: "policy", id, reserve, policy },
        "方針と予算を適用",
      )}
      <label>
        社内候補
        <select value={person} onChange={(e) => choose(+e.target.value)}>
          <option value={-1}>選択</option>
          {staffOf(id)}
        </select>
      </label>
      {action({ type: "groupAction", action: "ceo", id, person }, "CEO交代")}
      <h3>直接の親会社との資金移動</h3>
      <p>
        貸付残高 {money(loan?.amount ?? 0)}　保有 {x.holders[parent].qty}{" "}
        単位　売却単価{" "}
        {money(
          x.listed
            ? quoteStock(x, false, g.week, amount)
            : Math.max(1, Math.round(ipoReference(g, id) * 0.9)),
        )}
        ／単位
      </p>
      <label>
        金額（万円）／売却単位数
        <input
          type="number"
          min={1}
          value={amount}
          onChange={(e) => input(+e.target.value)}
        />
      </label>
      {full &&
        action({ type: "groupAction", action: "fund", id, amount }, "追加出資")}
      {full &&
        action({ type: "groupAction", action: "loan", id, amount }, "貸付")}
      {full &&
        action({ type: "groupAction", action: "repay", id, amount }, "返済")}
      {action(
        { type: "groupAction", action: "dividend", id, amount },
        "全株主へ配当",
      )}
      {action(
        { type: "groupAction", action: "sell", id, amount },
        "株式を売却",
      )}
      <h3>本社との連携</h3>
      <label>
        方向
        <select
          value={+reverse}
          onChange={(e) => {
            flip(!!+e.target.value);
            pick(-1);
            team(-1);
            select(0);
          }}
        >
          <option value={0}>本社 → {c.name}</option>
          <option value={1}>{c.name} → 本社</option>
        </select>
      </label>
      <label>
        期間
        <select value={term} onChange={(e) => weeks(+e.target.value)}>
          {[13, 26, 52].map((n) => (
            <option key={n} value={n}>
              {n}週
            </option>
          ))}
        </select>
      </label>
      {full && (
        <article>
          <label>
            人員
            <select value={staff} onChange={(e) => pick(+e.target.value)}>
              <option value={-1}>選択</option>
              {staffOf(reverse ? id : home)}
            </select>
          </label>
          {action(
            {
              type: "groupAction",
              action: "transfer",
              id,
              person: staff,
              reverse,
            },
            "移籍",
          )}
          {action(
            {
              type: "groupAction",
              action: "second",
              id,
              person: staff,
              reverse,
              term,
            },
            "出向",
          )}
          <label>
            受入開発チーム
            <select value={unit} onChange={(e) => team(+e.target.value)}>
              <option value={-1}>選択</option>
              {receiver.units.map(
                (u, i) =>
                  u.task?.role === 0 &&
                  !u.task.done && (
                    <option key={i} value={i}>
                      {u.name}
                    </option>
                  ),
              )}
            </select>
          </label>
          {action(
            {
              type: "groupAction",
              action: "research",
              id,
              person: staff,
              reverse,
              term,
              unit,
            },
            "共同開発に派遣",
          )}
          <p>
            受入会社が給与を負担し、実際の開発チームに参加します。成果は受入会社に帰属します。
          </p>
        </article>
      )}
      <label>
        営業担当
        <select value={desk} onChange={(e) => select(+e.target.value)}>
          {desks.map((d, i) => (
            <option key={i} value={i}>
              {d.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        個／週
        <input
          type="number"
          min={1}
          value={count}
          onChange={(e) => qty(+e.target.value)}
        />
      </label>
      <label>
        価格条件
        <select
          value={pricing}
          onChange={(e) => priceMode(e.target.value as typeof pricing)}
        >
          <option value="market">市場価格</option>
          {full && (
            <>
              <option value="cost">原価基準</option>
              <option value="custom">任意価格</option>
            </>
          )}
        </select>
      </label>
      {pricing === "custom" && (
        <label>
          万円／個
          <input
            type="number"
            value={price}
            min={1}
            onChange={(e) => bid(+e.target.value)}
          />
        </label>
      )}
      {desks[desk] ? (
        action(
          {
            type: "groupAction",
            action: "contract",
            id,
            unit: desks[desk].index,
            line: desks[desk].line,
            count,
            term,
            reverse,
            pricing,
            price,
          },
          "優先契約を提案",
        )
      ) : (
        <p>営業に販売品目を割り当ててください。</p>
      )}
      {result && <p>{result}</p>}
    </>
  );
}
export function GroupFinance({ companies }: Props) {
  const { g } = useGame(),
    home = g.companies.length;
  const [id, set] = useState(-1),
    [week, choose] = useState(0);
  const rows = g.group?.rows ?? [],
    r =
      id < 0
        ? (rows.find((v) => v.week === week) ?? rows.at(-1))
        : standalone(g, id);
  return (
    <>
      <label>
        集計範囲
        <select value={id} onChange={(e) => set(+e.target.value)}>
          <option value={-1}>連結</option>
          <option value={home}>本社単体</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} 単体
            </option>
          ))}
        </select>
      </label>
      {id < 0 && (
        <label>
          決算週
          <select value={r?.week} onChange={(e) => choose(+e.target.value)}>
            {rows
              .slice()
              .reverse()
              .map((a) => (
                <option key={a.week} value={a.week}>
                  第{a.week}週
                </option>
              ))}
          </select>
        </label>
      )}
      {!r ? (
        <p>連結対象の取得後、最初の週次決算から記録します。</p>
      ) : (
        <>
          <p>第{r.week}週　単位は万円。単体の残高は現在値です。</p>
          <Directory
            titles="区分 項目 金額(万円)"
            data={[
              ["PL", "売上高", r.sales],
              ["PL", "営業利益", r.operating],
              ["PL", "純利益", r.net],
              ["PL", "うち非支配株主帰属", r.minorityProfit],
              ["BS", "資産", r.assets],
              ["BS", "うち現預金", r.cash],
              ["BS", "うちのれん（差額）", r.goodwill],
              ["BS", "負債", r.liabilities],
              ["BS", "親会社持分", r.equity],
              ["BS", "非支配持分", r.minority],
              ["CF", "営業", r.operatingCF],
              ["CF", "投資", r.investingCF],
              ["CF", "財務", r.financingCF],
              ["消去", "内部売上", r.internalSales],
              ["消去", "債権債務", r.credit],
              ["消去", "貸付", r.loans],
              ["消去", "内部配当", r.income],
              ["消去", "在庫未実現利益", r.deferred],
            ]}
            search={(v) => v.join(" ")}
            row={(v) => [v[0], v[1], money(+v[2])]}
          />
        </>
      )}
    </>
  );
}
