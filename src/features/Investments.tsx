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
        企業知名度 <b>{Math.round(fame(company))}</b>　ブランド{" "}
        <b>{company.brand}</b>
      </p>
      <p>
        分野別技術　
        {Object.entries(tech?.fields ?? {})
          .map(([name, n]) => name + " " + n)
          .join("　") || "開発実績なし"}
      </p>
      {tech && (
        <Directory
          data={Object.entries(tech.categories)}
          titles="製品カテゴリ 技術蓄積"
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
          製品広告は対象製品、企業広告は全社の期間売上です。価格・供給・競合も影響し、同時期の活動では売上が重複します。効率は支出10万円あたりの認知度・知名度の変化です。
        </small>
        <Directory
          data={campaigns.slice().reverse()}
          titles="活動 最終週 実施週数 広報費 認知の変化 効率 期間売上"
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
      <Panel title="直近の推移">
        <Table
          titles="週 広報費 知名度 ブランド 売上"
          rows={(g.publicity?.history ?? [])
            .slice(-13)
            .reverse()
            .map(([w, c, f, b, s]) => [w, money(c), f, b, money(s)])}
        />
      </Panel>
    </>
  );
}
