import { gameDate } from "./display";
import { useView } from "../components/navigation";
import { useGame } from "../components/ui";
import { ArticleLinks } from "./News";
import { briefing } from "./briefing";

const expressions = {
  normal: "通常",
  happy: "笑顔",
  serious: "真剣",
  worried: "心配",
};
export function Office() {
  const { g, go, open } = useGame();
  const reports = briefing(g);
  const [chosen, set] = useView("brief", 0);
  const index = Math.min(chosen, reports.length - 1);
  const r = reports[index];
  const action = r.action;
  return (
    <section className="office">
      <div
        className="nagi"
        role="img"
        data-mood={r.mood}
        aria-label={"秘書の凪・" + expressions[r.mood]}
      />
      <div className="brief">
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
          {action && (
            <button
              className="entity"
              onClick={() =>
                action[1] === -1 ? open({ kind: "team" }) : go(action[1])
              }
            >
              {action[0]}
            </button>
          )}
        </div>
      </div>
      <div className="briefList">
        {reports.map((b, i) => (
          <button key={i} aria-pressed={i === index} onClick={() => set(i)}>
            <small>0{i + 1}</small>
            {b.label}
          </button>
        ))}
      </div>
    </section>
  );
}
