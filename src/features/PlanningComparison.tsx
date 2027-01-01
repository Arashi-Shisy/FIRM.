import { useMemo } from "react";
import { Table } from "../components/ui";
import type { Game } from "../engine";
import {
  capturePlanningScenario,
  estimatePlanningScenario,
  type PlanningScenario,
  type PlanningEstimate,
} from "../engine/planningRoom";
import { ItemField, cash, nfmt, type Mutate } from "./PlanningFields";

export function Comparison({
  g,
  plans,
  active,
  e,
  item,
  setItem,
  change,
}: {
  g: Game;
  plans: PlanningScenario[];
  active: PlanningScenario;
  e?: PlanningEstimate;
  item: number;
  setItem: (i: number) => void;
  change: Mutate;
}) {
  const baseline = useMemo(
    () => capturePlanningScenario(g, "baseline", "現在の会社"),
    [g],
  );
  const results = useMemo(
    () =>
      [baseline, ...plans].map((p) => {
        const r = estimatePlanningScenario(g, p);
        return { p, e: r.ok ? r.estimate : undefined };
      }),
    [g, plans, baseline],
  );
  return (
    <div className="planComparison">
      <section>
        <h3>案の比較（現状／保存案）</h3>
        <Table
          titles="案 人員 仮人員 初期投資 人件費/週 維持費/週 週末資金予測 未見積品目"
          rows={results.map(({ p, e }) => [
            <b>{p.name}</b>,
            e?.employees ?? "—",
            e?.hypotheticalEmployees ?? "—",
            cash(e?.investment),
            cash(e?.finance.wages),
            cash(e?.finance.maintenance),
            cash(e?.finance.forecast),
            e?.finance.unquotedItems ?? "—",
          ])}
        />
        <small>
          週次計画と現在の市場条件による試算。将来の売上・税金・実際の取引履行は保証しません。
        </small>
      </section>
      <section>
        <h3>品目別の計画比較（個/週）</h3>
        <article>
          <ItemField g={g} label="比較品目" value={item} onChange={setItem} />
        </article>
        <Table
          titles="案 週産計画 能力 必要数 仕入枠 不足見込 卸目標 小売枠"
          rows={results.map(({ p, e }) => {
            const r = e?.rows.find((row) => row.item === item);
            return [
              p.name,
              nfmt(r?.production),
              nfmt(r?.productionCapacity),
              nfmt(r?.need),
              nfmt(r?.procurement),
              nfmt(r?.uncoveredAfterSpot),
              nfmt(r?.salesTarget),
              nfmt(r?.retailCapacity),
            ];
          })}
        />
      </section>
      {e && (
        <section>
          <h3>{active.name} の週間資金（万円）</h3>
          <Table
            titles="項目 金額"
            rows={[
              ["設備取得後資金", nfmt(e.cashAfterInvestment)],
              ["人件費", nfmt(e.finance.wages)],
              ["維持費", nfmt(e.finance.maintenance)],
              ["利息", nfmt(e.finance.interest)],
              ["開発・採用・広告", nfmt(e.finance.activities)],
              ["現行契約入金", nfmt(e.finance.contractIn)],
              ["現行契約支出", nfmt(e.finance.contractOut)],
              ["計画操業費", nfmt(e.finance.operating)],
              ["スポット即時仕入見込", nfmt(e.finance.spotOut)],
              ["週末資金見込", nfmt(e.finance.forecast)],
            ]}
          />
        </section>
      )}
      <section>
        <h3>固定支出の単純換算（万円）</h3>
        <Table
          titles="案 1週 13週 52週"
          rows={results.map(({ p, e }) => [
            p.name,
            nfmt(e?.recurring.week),
            nfmt(e?.recurring.quarter),
            nfmt(e?.recurring.year),
          ])}
        />
        <small>
          人件費・設備維持費・利息が一定と仮定。設備取得費・開発/広告/採用活動・操業・仕入・売上・税金は含めず、将来の資金残高ではありません。
        </small>
      </section>
      <section>
        <h3>計画メモ</h3>
        <article>
          <textarea
            aria-label="計画メモ"
            value={active.notes}
            maxLength={4000}
            onChange={(x) =>
              change((d) => {
                d.notes = x.target.value;
              })
            }
          />
        </article>
      </section>
    </div>
  );
}
