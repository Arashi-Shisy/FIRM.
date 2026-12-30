import { gameDate } from "./display";
import { useView } from "../components/navigation";
import { useGame } from "../components/ui";
import { ArticleLinks } from "./News";
import { briefing } from "./briefing";

import { Nagi } from "./Guide";
import { expression } from "./advice";
export function Office() {
  const { g, go, open } = useGame();
  const reports = briefing(g);
  const [chosen, set] = useView("briefText", "");
  const index = Math.max(
    0,
    reports.findIndex((r) => r.text === chosen),
  );
  const r = reports[index];
  const action = r.action;
  return (
    <div className="office">
      <Nagi mood={expression(r)} />
      <div className="speech">
        <div className="brief" key={r.text}>
          <div className="briefHead">
            <small>社長秘書</small>
            <strong>凪</strong>
            <small>{gameDate(g.week)}　経営報告</small>
            <aside />
            <button className="entity" onClick={() => go(9)}>
              ニュース一覧
            </button>
          </div>
          <div aria-live="polite" key={index}>
            {r.article && (
              <div>
                <small>
                  {gameDate(r.article.week)}　
                  {r.article.internal != null ? "社内報" : "公開情報"}　
                </small>
                <b>{r.article.title}</b>
              </div>
            )}
            <p>{r.text}</p>
            {r.article && <ArticleLinks a={r.article} />}
            {r.unit != null && (
              <button
                className="entity"
                onClick={() => open({ kind: "task", index: r.unit })}
              >
                割当を見直す
              </button>
            )}
            {action && (
              <button
                className="entity"
                onClick={() =>
                  action[1] === -1
                    ? open({ kind: "team" })
                    : go(action[1], r.contract)
                }
              >
                {action[0]}
              </button>
            )}
          </div>
        </div>
        <div className="briefList">
          <button
            aria-label="前の報告"
            disabled={!index}
            onClick={() => set(reports[index - 1].text)}
          >
            ‹
          </button>
          <small>
            {index + 1} / {reports.length}　{r.label}
          </small>
          <button
            aria-label="次の報告"
            disabled={index === reports.length - 1}
            onClick={() => set(reports[index + 1].text)}
          >
            ›
          </button>
          {index !== 0 && reports[0].score >= 100 && (
            <button className="warn" onClick={() => set("")}>
              重要
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
