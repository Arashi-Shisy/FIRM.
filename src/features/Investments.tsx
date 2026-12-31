import { IRGuidanceDraft } from "./StockOutlookView";
import { Panel, Chart, useGame, money, Table, Rating } from "../components/ui";
import { Directory } from "../components/Directory";
import { fame, publicityHistory } from "../engine/publicity";
import { useState } from "react";
import { useView } from "../components/navigation";
import { Periods } from "../components/Periods";
import {
  historyBounds,
  historySpan,
  historyWindow,
  spanLabel,
} from "../engine/history";
import type { Game } from "../engine";

export function Assets({
  company,
  assetTab,
}: {
  company: Pick<Game, "brand" | "publicity" | "technology">;
  assetTab?: number;
}) {
  const tech = company.technology;
  return (
    <Panel title="技術資産・企業評価">
      <Table
        titles="指標 評価(0〜100点)"
        rows={[
          [
            "企業認知度（知名度）",
            <Rating value={Math.round(fame(company))} />,
          ],
          ["信頼度（ブランド）", <Rating value={company.brand} />],
        ]}
      />
      {assetTab !== 1 && (
        <>
          <h4>分野別技術</h4>
          <Directory
            data={Object.entries(tech?.fields ?? {})}
            titles="分野 技術蓄積(0〜100点)"
            search={([name]) => name}
            values={([name, n]) => [name, n]}
            row={([name, n]) => [name, <Rating value={n} />]}
          />
        </>
      )}
      {tech && assetTab !== 0 && (
        <Directory
          data={Object.entries(tech.categories)}
          titles="製品カテゴリ カテゴリ技術蓄積(0〜100点)"
          search={([name]) => name}
          values={([name, n]) => [name, n]}
          row={([name, n]) => [name, <Rating value={n} />]}
        />
      )}
    </Panel>
  );
}
export function Investments() {
  const { g } = useGame();
  const [investmentTab, setInvestmentTab] = useView("investmentTab", 0);
  const [assetTab, setAssetTab] = useView("investmentAssetTab", 0);
  const [trendView, setTrendView] = useView("investmentTrendView", 0);
  const campaigns = g.publicity?.campaigns ?? [];
  const [range, setRange] = useState(13),
    [end, setEnd] = useState<number>();
  const [metric, setMetric] = useState<"spent" | "fame" | "brand" | "sales">(
    "brand",
  );
  const weekly = publicityHistory(g.publicity, 1);
  const quarters = publicityHistory(g.publicity, 13);
  const latest = weekly.at(-1)?.last ?? quarters.at(-1)?.last ?? g.week;
  const first = quarters[0]?.first ?? weekly[0]?.first ?? latest;
  const bounds = historyBounds(range, first, latest, end);
  const span = historySpan(range, bounds, weekly[0]?.first ?? Infinity);
  const records = historyWindow(
    publicityHistory(g.publicity, span),
    (r) => r.last,
    bounds,
  );
  const metrics = {
    spent: "広報費（万円）",
    fame: "企業知名度（点）",
    brand: "企業ブランド（点）",
    sales: "売上高（万円）",
  };
  const period = (r: (typeof records)[number]) =>
    r.first === r.last
      ? "通算" + r.last + "週"
      : "通算" + r.first + "〜" + r.last + "週（" + r.weeks + "週分）";
  return (
    <div className="financeInvestments">
      <div className="tabs" aria-label="開発・広報の表示切替">
        {[
          "技術資産",
          "広報活動の比較",
          "広報・企業評価の推移",
          "IR・業績予想",
        ].map((label, i) => (
          <button
            key={label}
            type="button"
            className={investmentTab === i ? "on" : ""}
            aria-pressed={investmentTab === i}
            onClick={() => setInvestmentTab(i)}
          >
            {label}
          </button>
        ))}
      </div>
      {investmentTab === 0 && (
        <>
          <div className="tabs" aria-label="技術資産の表示切替">
            {["分野別", "製品カテゴリ別"].map((label, i) => (
              <button
                key={label}
                type="button"
                className={assetTab === i ? "on" : ""}
                aria-pressed={assetTab === i}
                onClick={() => setAssetTab(i)}
              >
                {label}
              </button>
            ))}
          </div>
          <Assets company={g} assetTab={assetTab} />
        </>
      )}
      {investmentTab === 1 && (
        <Panel title="活動実績">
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
      )}
      {investmentTab === 3 && <IRGuidanceDraft />}
      {investmentTab === 2 && (
        <Panel title="広報・企業評価の推移">
          <div className="tabs">
            {(Object.keys(metrics) as (keyof typeof metrics)[]).map((key) => (
              <button
                key={key}
                type="button"
                className={metric === key ? "on" : ""}
                onClick={() => setMetric(key)}
              >
                {metrics[key]}
              </button>
            ))}
          </div>
          <Periods
            value={range}
            onChange={setRange}
            first={first}
            last={latest}
            end={end}
            onEnd={setEnd}
            grain={spanLabel(span)}
            longLabel={
              latest - first + 1 > 260 ? "全期間・年度" : "全期間・四半期"
            }
          />
          <div
            className="tabs financeNarrowTabs"
            aria-label="広報推移の表示切替"
          >
            {["グラフ", "記録"].map((label, i) => (
              <button
                key={label}
                type="button"
                className={trendView === i ? "on" : ""}
                aria-pressed={trendView === i}
                onClick={() => setTrendView(i)}
              >
                {label}
              </button>
            ))}
          </div>
          <div
            className="analysisPair financePublicityBody"
            data-view={trendView}
          >
            <div className="financePublicityTrend">
              {records.length > 1 && (
                <Chart
                  data={records.map((r) => r[metric])}
                  labels={[period(records[0]), period(records.at(-1)!)]}
                />
              )}
              <small>
                広報費・売上は記録分の合計、知名度・ブランドは期末値。欠落した過去の実績を補いません。
              </small>
            </div>
            <div className="financeRows">
              <Directory
                data={records.slice().reverse()}
                limit={15}
                titles="記録期間 広報費(万円) 企業知名度(点) 企業ブランド(点) 売上高(万円)"
                search={(r) => period(r)}
                row={(r) => [
                  period(r),
                  money(r.spent),
                  r.fame,
                  r.brand,
                  money(r.sales),
                ]}
              />
            </div>
          </div>
        </Panel>
      )}
    </div>
  );
}
