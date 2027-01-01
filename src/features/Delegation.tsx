import { useState } from "react";
import { money, useGame } from "../components/ui";
import { modes, status, type Policy } from "../engine/delegation";

export function Delegation({
  index,
  close,
}: {
  index: number;
  close: () => void;
}) {
  const { g, dispatch } = useGame(),
    a = g.economy.groups[index],
    p = a.proposal;
  const [draft, set] = useState<Policy>(a.delegation ?? { mode: "manual" });
  const [exclude, select] = useState(
    a.division ? [] : a.children.filter((j) => g.units[j].manual),
  );
  const [error, fail] = useState("");
  function save(approve?: boolean) {
    try {
      if (approve != null && p)
        dispatch({ type: "orgReview", index, key: p.key, approve });
      else dispatch({ type: "delegation", index, policy: draft, exclude });
      close();
    } catch (e) {
      fail(String(e));
    }
  }
  return (
    <>
      <p>
        責任者 {a.manager == null ? "未配置" : g.people[a.manager].name} ・ 現在{" "}
        {status(g, index)}。管理職不在時は新たな判断を停止します。
      </p>
      {p && (
        <section>
          <h4>承認待ち ・ 第{p.expires}週末まで</h4>
          <p>{p.change}</p>
          <p>
            {p.reason}。{p.effect}。追加費用 {money(p.cost)}
          </p>
          <button type="button" className="primary" onClick={() => save(true)}>
            承認
          </button>
          <button type="button" onClick={() => save(false)}>
            却下
          </button>
        </section>
      )}
      <div className="orgGoalFields">
        <label>
          委任モード
          <select
            value={draft.mode}
            onChange={(e) =>
              set({ ...draft, mode: e.target.value as Policy["mode"] })
            }
          >
            {(Object.keys(modes) as Policy["mode"][])
              .filter((k) => k !== "inherit" || !a.division)
              .map((k) => (
                <option key={k} value={k}>
                  {modes[k]}
                </option>
              ))}
          </select>
        </label>
        {draft.mode === "auto" &&
          (
            [
              ["spend", "週次追加支出（万円）"],
              ["hires", "採用目標上限（名）"],
              ["pay", "提示週給上限（万円）"],
              ["equipment", "設備取得上限（万円）"],
            ] as const
          ).map(([key, title]) => (
            <label key={key}>
              {title}
              <input
                type="number"
                min={0}
                max={key === "hires" || key === "pay" ? 100 : 1e9}
                value={draft[key] ?? 0}
                onChange={(e) =>
                  set({ ...draft, [key]: Number(e.target.value) })
                }
              />
            </label>
          ))}
      </div>
      {draft.mode === "auto" && (
        <>
          <label className="orgApply">
            <input
              type="checkbox"
              checked={!!draft.staffing}
              onChange={(e) => set({ ...draft, staffing: e.target.checked })}
            />
            欠員補充の異動を許可
          </label>
          <p>
            運営予算とは別に、週次支出の増額と設備購入の上限を指定します。0は追加支出不可。採用は既存の中途応募者が対象です。権限を超える変更は承認待ちになります。
          </p>
        </>
      )}
      {a.division ? (
        <p>
          部署で「上位を継承」を選ぶと、その部署長が同じ権限で運営します。事業部長は部署間の人員配分を担当します。
        </p>
      ) : (
        <>
          <h4>個別に手動管理</h4>
          {a.children.map((j) => (
            <label key={j} className="orgApply">
              <input
                type="checkbox"
                checked={exclude.includes(j)}
                onChange={(e) =>
                  select(
                    e.target.checked
                      ? [...exclude, j]
                      : exclude.filter((k) => k !== j),
                  )
                }
              />
              {g.units[j].name}
            </label>
          ))}
        </>
      )}
      <p>
        <button type="button" onClick={() => save()}>
          委任設定を保存
        </button>
        {p && " 設定保存で現在の提案は失効します。"}
      </p>
      {error && (
        <p role="alert" className="warn">
          {error}
        </p>
      )}
      <h4>判断履歴（直近12件）</h4>
      {a.decisions?.length ? (
        a.decisions.map((d, k) => (
          <details key={k}>
            <summary>
              第{d.week}週 {d.result} ・ {d.change}
            </summary>
            <p>
              {g.people[d.manager]?.name} ・ {d.reason}。{d.effect}。追加費用{" "}
              {money(d.cost)}
            </p>
          </details>
        ))
      ) : (
        <p>判断履歴はありません。</p>
      )}
    </>
  );
}
