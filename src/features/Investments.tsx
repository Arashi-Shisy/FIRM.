import { Panel, Table, useGame, money } from "../components/ui";
import { Directory } from "../components/Directory";
import { fame } from "../engine/publicity";
import type { Game } from "../engine";

export function Assets({
  company,
}: {
  company: Pick<Game, "brand" | "publicity" | "technology">;
}) {
  const tech = company.technology;
  return (
    <Panel title="技術資産・企業評価">
      <p>
        企業認知度（知名度） <b>{Math.round(fame(company))}</b>　ブランド{" "}
        <b>{company.brand}</b>
      </p>
      <p>
        信頼度（ブランド）・知名度は各0〜100点。分野別技術　
        {Object.entries(tech?.fields ?? {})
          .map(([name, n]) => name + " " + n)
          .join("　") || "開発実績なし"}
      </p>
      {tech && (
        <Directory
          data={Object.entries(tech.categories)}
          titles="製品カテゴリ カテゴリ技術蓄積(0〜100点)"
          search={([name]) => name}
          row={([name, n]) => [name, n]}
        />
      )}
    </Panel>
  );
}
export function Investments() {
  const { g } = useGame();
  const campaigns = g.publicity?.campaigns ?? [];
  return (
    <>
      <Assets company={g} />
      <Panel title="広報活動の比較">
        <small>
          製品広告は対象製品の認知度と売上、企業広告は企業知名度と全社売上。実施中の売上は他の施策と重複し、広告による純増額や利益率を示しません。
        </small>
        <Directory
          data={campaigns.slice().reverse()}
          titles="活動 最終通算週 実施週数 広報費(万円) 認知度・知名度(点→点) 認知上昇(pt/10万円) 期間売上(万円)"
          search={(r) => r.label}
          row={(r) => [
            r.label,
            r.week,
            r.weeks,
            money(r.spent),
            r.start + " → " + r.end,
            r.spent ? ((10 * (r.end - r.start)) / r.spent).toFixed(1) : "—",
            money(r.sales),
          ]}
        />
      </Panel>
      <Panel title="直近13週の推移（評価上限100点）">
        <Table
          titles="通算週 週次広報費(万円) 企業知名度(点) 企業ブランド(点) 週次売上高(万円)"
          rows={(g.publicity?.history ?? [])
            .slice(-13)
            .reverse()
            .map(([w, c, f, b, s]) => [w, money(c), f, b, money(s)])}
        />
      </Panel>
    </>
  );
}
