import { Hint, AdviceBody } from "./Guide";
import { profitAdvice } from "./productProfitAdvice";
import { useState } from "react";
import { Periods } from "../components/Periods";
import { Directory } from "../components/Directory";
import { Modal, Table, money, useGame } from "../components/ui";
import { useView } from "../components/navigation";
import {
  contributionProfit,
  grossProfit,
  type ProfitAmounts,
  type ProfitPeriod,
} from "../engine/productProfit";
import {
  canViewProductProfit,
  profitBookFor,
  profitReconciliation,
  profitRows,
  selectedProfitPeriod,
  type ProfitViewRow,
} from "./productProfitView";

const amount = (n?: number) => (n == null ? "—" : money(n));
const quantity = (n?: number) => (n == null ? "—" : n.toLocaleString() + " 個");
const signed = (n?: number) =>
  n == null ? (
    "—"
  ) : (
    <span className={n < 0 ? "warn" : n > 0 ? "enough" : undefined}>
      {money(n)}
    </span>
  );
const expense = (v?: ProfitAmounts) =>
  v == null
    ? undefined
    : v.wages +
      v.research +
      v.ads +
      v.maintenance +
      v.depreciation +
      v.otherAdmin +
      v.loss;
function coverage(
  g: ReturnType<typeof useGame>["g"],
  period: number,
  result: ProfitPeriod | null,
) {
  const requested =
    period === 0
      ? g.week - 1 - (profitBookFor(g)?.history.since ?? g.week) + 1
      : period;
  const observed = result?.coveredWeeks ?? 0;
  return {
    requested: Math.max(0, requested),
    observed,
    flows: result?.flowWeeks ?? 0,
  };
}
function PeriodStatus({
  period,
  result,
}: {
  period: number;
  result: ProfitPeriod | null;
}) {
  const { g } = useGame();
  const c = coverage(g, period, result);
  return (
    <div>
      {result ? (
        <small>
          実測 {c.observed}/{c.requested} 週（通算{result.first}〜{result.last}
          週）／数量・経路観測 {c.flows}/{c.observed} 週
        </small>
      ) : (
        <small>
          選択期間の実測記録なし。旧セーブ・未観測期間の金額や数量は推定しません。
        </small>
      )}
      {result && c.observed < c.requested && (
        <p className="warn">未観測週を含みます。実測分のみの集計です。</p>
      )}
      {result && c.flows < c.observed && (
        <p className="warn">
          数量・販売経路は観測済みの週のみ。未観測分は加算していません。
        </p>
      )}
    </div>
  );
}
function Reconciliation({ result }: { result: ProfitPeriod | null }) {
  const r = result ? profitReconciliation(result) : null;
  return (
    <div>
      <Table
        titles="製品・案件貢献合計 全社共通損益 全社営業利益 照合差額"
        rows={[
          [
            signed(r?.allocated),
            signed(r?.common),
            signed(r?.operating),
            signed(r?.difference),
          ],
        ]}
      />
      {!!r?.warning && (
        <p className="warn">
          配賦に要確認項目があります。元帳との差額を共通欄に残しています。
        </p>
      )}
      <small>
        全社営業利益 = 製品・案件貢献利益 +
        全社共通損益。金額は万円。累計貢献利益は投資資金の回収額ではありません。
      </small>
    </div>
  );
}
function ProfitBreakdown({
  row,
  result,
}: {
  row: ProfitViewRow;
  result: ProfitPeriod | null;
}) {
  const a = row.amounts,
    f = row.flow;
  return (
    <>
      <h3>
        {row.name} ／ {row.kind}
      </h3>
      {row.note && <small>{row.note}</small>}
      <Table
        titles="損益項目 実測額"
        rows={[
          ["売上", amount(a?.sales)],
          ["売上原価", amount(a?.cost)],
          ["粗利", signed(a && grossProfit(a))],
          ["帰属人件費", amount(a?.wages)],
          ["研究開発費", amount(a?.research)],
          ["製品広告費", amount(a?.ads)],
          ["設備維持費", amount(a?.maintenance)],
          ["設備減価償却", amount(a?.depreciation)],
          ["その他管理費", amount(a?.otherAdmin)],
          ["評価損等", amount(a?.loss)],
          [
            row.key === "common" ? "全社共通損益" : "貢献利益",
            signed(a && contributionProfit(a)),
          ],
        ]}
      />
      {row.key === "common" ? (
        <small>
          未配賦売上・原価はここに含め、数量・販売経路は推測しません。
        </small>
      ) : (
        <>
          <h3>実数量・販売経路（{result?.flowWeeks ?? 0}週観測）</h3>
          <Table
            titles="販売経路 数量 売上 売上原価"
            rows={[
              [
                "卸売（契約含む）",
                quantity(f && (f.wholesaleQty ?? 0)),
                amount(f && (f.wholesaleSales ?? 0)),
                amount(f && (f.wholesaleCost ?? 0)),
              ],
              [
                "小売",
                quantity(f && (f.retailQty ?? 0)),
                amount(f && (f.retailSales ?? 0)),
                amount(f && (f.retailCost ?? 0)),
              ],
              [
                "経路不明",
                quantity(f && (f.otherSoldQty ?? 0)),
                amount(f && (f.otherSales ?? 0)),
                amount(f && (f.otherCost ?? 0)),
              ],
            ]}
          />
          <Table
            titles="内部の実活動 実測"
            rows={[
              ["生産数", quantity(f && (f.producedQty ?? 0))],
              [
                "原材料・部品としての使用数",
                quantity(f && (f.internalUsedQty ?? 0)),
              ],
              [
                "原材料・部品としての払出簿価",
                amount(f && (f.internalUsedCost ?? 0)),
              ],
              [
                "完成品への材料投入原価",
                amount(f && (f.materialInputCost ?? 0)),
              ],
            ]}
          />
          <small>
            内部投入は在庫移動の補助観測です。架空売上・追加費用は計上せず、売上原価との二重計上をしません。
          </small>
        </>
      )}
      <p>
        <small>
          「—」は対象の記録なし。累計貢献利益は資金回収額ではありません。設備取得・運転資金の回収は別の指標です。
        </small>
      </p>
    </>
  );
}
export function ProductProfitDetail({ id }: { id: number }) {
  const { g } = useGame();
  const [period, setPeriod] = useState(13);
  if (!canViewProductProfit(g, id)) return null;
  const result = selectedProfitPeriod(g, period),
    row = profitRows(g, result).find((r) => r.item === id);
  if (!row) return null;
  return (
    <>
      <Periods
        weeks={[1, 13, 52]}
        value={period}
        onChange={setPeriod}
        longLabel="累計"
      />
      <PeriodStatus period={period} result={result} />
      <article>
        <AdviceBody text={profitAdvice(g, row.key)} />
      </article>
      <ProfitBreakdown row={row} result={result} />
    </>
  );
}
export function ProductProfitPortfolio({
  show,
}: {
  show: (id: number) => void;
}) {
  const { g } = useGame();
  const [period, setPeriod] = useView("productProfitPeriod", 13);
  const [detail, setDetail] = useState<string>();
  const [costs, setCosts] = useView("productProfitCosts", false);
  const result = selectedProfitPeriod(g, period),
    rows = profitRows(g, result);
  const selected = rows.find((r) => r.key === detail);
  const values = (r: ProfitViewRow) => {
    const a = r.amounts;
    return [
      r.name,
      r.kind,
      a?.sales,
      a?.cost,
      a && grossProfit(a),
      expense(a),
      a && contributionProfit(a),
      a?.wages,
      a?.research,
      a?.ads,
      a?.maintenance,
      a?.depreciation,
      a?.otherAdmin,
      a?.loss,
    ];
  };
  return (
    <>
      <Periods
        weeks={[1, 13, 52]}
        value={period}
        onChange={setPeriod}
        longLabel="累計"
      />
      <PeriodStatus period={period} result={result} />
      <Reconciliation result={result} />
      <Hint text={profitAdvice(g)} />
      <div className="tabs">
        <button
          type="button"
          className={!costs ? "on" : ""}
          onClick={() => setCosts(false)}
        >
          主要項目
        </button>
        <button
          type="button"
          className={costs ? "on" : ""}
          onClick={() => setCosts(true)}
        >
          費用内訳
        </button>
      </div>
      <Directory
        data={rows}
        memoryKey={"productProfit" + Number(costs)}
        search={(r) => r.name + " " + r.kind}
        titles="品目・案件 区分 売上 売上原価 粗利 帰属費用 貢献利益 人件費 開発費 広告費 維持費 減価償却 その他管理費 評価損等"
        hidden={
          costs
            ? ["帰属費用"]
            : [
                "人件費",
                "開発費",
                "広告費",
                "維持費",
                "減価償却",
                "その他管理費",
                "評価損等",
              ]
        }
        order={{
          売上順: (r) => r.amounts?.sales ?? -Infinity,
          貢献利益順: (r) =>
            r.amounts ? contributionProfit(r.amounts) : -Infinity,
        }}
        values={values}
        row={(r) => [
          <button
            className="entity"
            type="button"
            onClick={() => setDetail(r.key)}
          >
            {r.name}
          </button>,
          r.kind,
          ...values(r)
            .slice(2)
            .map((v, i) =>
              i === 2 || i === 4
                ? signed(v as number | undefined)
                : amount(v as number | undefined),
            ),
        ]}
      />
      {selected && (
        <Modal
          title={selected.name + "　採算詳細"}
          close={() => setDetail(undefined)}
        >
          {selected.item != null && (
            <button
              type="button"
              onClick={() => {
                setDetail(undefined);
                show(selected.item!);
              }}
            >
              品目詳細へ
            </button>
          )}
          <PeriodStatus period={period} result={result} />
          <article>
            <AdviceBody text={profitAdvice(g, selected.key)} />
          </article>
          <ProfitBreakdown row={selected} result={result} />
        </Modal>
      )}
    </>
  );
}
