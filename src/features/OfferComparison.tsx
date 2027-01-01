import { useId, useState } from "react";
import { Comparison, type Column } from "../components/Comparison";
import { Rating, Table, useGame } from "../components/ui";
import { supplierProducts, type SupplierProduct } from "../engine/productTrade";
import { CompanyLink } from "./Connections";
import { contractTargetLabel, type offers } from "../engine/partners";

type Offer = ReturnType<typeof offers>[number];
const pct = (n: number | null | undefined, missing: string) =>
  n == null ? missing : n + "%";
const condition = (c: Offer) =>
  !c.accepted
    ? "条件不一致"
    : c.capacity <= 0
      ? "数量余力未確認"
      : c.staffing.candidates
        ? "条件適合"
        : "先方担当不足";

function SupplierProducts({ offer }: { offer: Offer }) {
  const { g } = useGame();
  const rows = supplierProducts(g, offer.company, offer.category);
  const columns: Column<SupplierProduct>[] = [
    { label: "製造元", left: true, value: (r) => r.maker },
    { label: "製品", left: true, value: (r) => r.name },
    { label: "実在庫(個)", value: (r) => r.qty },
    {
      label: "実在庫品質",
      value: (r) => r.quality,
      cell: (r) => (
        <Rating value={r.quality == null ? undefined : Math.round(r.quality)} />
      ),
    },
    {
      label: "設計参考価格(万円/個)",
      value: (r) => r.referencePrice,
      cell: (r) =>
        r.referencePrice == null ? "—" : Math.round(r.referencePrice * 10) / 10,
    },
  ];
  return (
    <section>
      <h4>供給元の製品別実在庫</h4>
      <Comparison
        rows={rows}
        columns={columns}
        keyOf={(r) =>
          r.sellerItem +
          "/" +
          (r.ref ? r.ref.company + "/" + r.ref.sku : "unknown")
        }
        search={(r) => r.maker + " " + r.name}
        label="供給元の製品"
        limit={8}
      />
      <small>
        実在庫は現在の保有数量です。自社使用・既存契約・先行取引を差し引いた供給可能数や成約価格ではありません。この画面は閲覧用です。
      </small>
    </section>
  );
}

export function OfferDetails({ offer: c }: { offer: Offer }) {
  const s = c.staffing;
  return (
    <>
      <Table
        titles="項目 値"
        rows={[
          [
            "安定性（直近13週）",
            pct(c.stability, "実績不足") + "（" + c.sample + "/13週）",
          ],
          ["契約履行率", pct(c.fulfillment, "実績なし")],
          ["品質", <Rating value={c.quality} />],
          ["信用", <Rating value={c.credit} />],
          ["自社取引", c.history + "件"],
          ["スポット継続", c.frequency + "週 / 13週"],
          ["自社契約", c.contracted + "個/週"],
          [
            "先方の担当管理枠（全品目共有）",
            s.points + "pt/週・前週使用" + s.used + "pt",
          ],
          [
            s.role === 2 ? "先方営業" : "先方調達",
            s.staffed + "/" + s.assigned + "組（" + s.people + "人）",
          ],
          ["欠員", s.vacant + "組"],
          ["新規取引候補", s.candidates ? s.candidates + "組" : "なし"],
          ["新規契約の担当候補", s.contractCandidates + "組"],
          ["新規契約・単独担当目標（個/週）", contractTargetLabel(s)],
          ["数量未設定の担当候補", s.contractUnset + "組"],
          ["待機", s.idle + "組"],
          ["契約専任", s.locked + "組"],
        ]}
      />
      {s.role === 2 && <SupplierProducts offer={c} />}
    </>
  );
}

export function OfferComparison({
  rows,
  buy,
  company,
  backups = [],
  onMain,
  onBackups,
}: {
  rows: Offer[];
  buy: boolean;
  company?: number;
  backups?: number[];
  onMain?: (id: number) => void;
  onBackups?: (ids: number[]) => void;
}) {
  const id = useId();
  const [detail, show] = useState<number>();
  const inspected = rows.find((c) => c.company === detail);
  const picking = !!onMain && !!onBackups;
  const selected = [company, ...backups];
  const cols: Column<Offer>[] = [
    ...(picking
      ? selected
          .slice(0, 3)
          .concat(Array(Math.max(0, 3 - selected.length)).fill(undefined))
          .map((chosen, rank): Column<Offer> => ({
            label: rank ? "補完" + rank : "主力",
            cell: (c) => (
              <input
                type="radio"
                className="comparison-choice"
                name={id + rank}
                value={c.company}
                aria-label={
                  c.name + "を" + (rank ? "補完" + rank : "主力") + "にする"
                }
                checked={chosen === c.company}
                disabled={
                  rank > 0 &&
                  (c.company === company ||
                    backups.some((b, i) => i !== rank - 1 && b === c.company))
                }
                onChange={() => {
                  if (!rank) onMain!(c.company);
                  else {
                    const next = backups.slice();
                    next[rank - 1] = c.company;
                    onBackups!(next.filter(Number.isInteger));
                  }
                }}
              />
            ),
          }))
      : []),
    {
      label: "取引先",
      left: true,
      value: (c) => c.name,
      cell: (c) => (picking ? c.name : <CompanyLink id={c.company} />),
    },
    { label: "単価(万円/個)", value: (c) => c.price },
    { label: "推計余力(個/週)", value: (c) => c.capacity },
    {
      label: "新規契約・担当目標(個/週)",
      value: (c) => c.staffing.maxContractTarget || null,
      cell: (c) => (
        <span title="未契約の単独担当で設定済みの最大目標。未設定の担当は別途表示。">
          {contractTargetLabel(c.staffing)}
        </span>
      ),
    },
    {
      label: "安定性",
      value: (c) => c.stability,
      cell: (c) => (
        <span title={c.sample + "/13週"}>
          {pct(c.stability, "実績不足")}
          <small className="comparison-note">{c.sample}/13週</small>
        </span>
      ),
    },
    {
      label: "履行率",
      value: (c) => c.fulfillment,
      cell: (c) => pct(c.fulfillment, "実績なし"),
    },
    {
      label: "品質",
      value: (c) => c.quality,
      cell: (c) => <Rating value={c.quality} />,
    },
    {
      label: "信用",
      value: (c) => c.credit,
      cell: (c) => <Rating value={c.credit} />,
    },
    { label: "取引実績(件)", value: (c) => c.history },
    {
      label: buy ? "先方営業(組)" : "先方調達(組)",
      value: (c) => c.staffing.staffed,
      cell: (c) => c.staffing.staffed + "/" + c.staffing.assigned,
    },
    { label: "自社スポット(週/13週)", value: (c) => c.frequency },
    { label: "自社契約(個/週)", value: (c) => c.contracted },
    { label: "先方管理枠(pt/週)", value: (c) => c.staffing.points },
    { label: "前週使用(pt)", value: (c) => c.staffing.used },
    { label: "新規取引候補(組)", value: (c) => c.staffing.candidates },
    {
      label: "条件",
      left: true,
      value: condition,
      cell: (c) => (
        <span
          className={
            c.accepted && c.capacity > 0 && c.staffing.candidates ? "" : "warn"
          }
        >
          {condition(c)}
        </span>
      ),
    },
    {
      label: "担当配置",
      left: true,
      cell: (c) => (
        <button
          type="button"
          aria-expanded={detail === c.company}
          onClick={() => show(detail === c.company ? undefined : c.company)}
        >
          詳細
        </button>
      ),
    },
  ];
  return (
    <div>
      {picking && (
        <>
          <input type="hidden" name="company" value={company ?? ""} />
          {[0, 1].map((i) => (
            <input
              key={i}
              type="hidden"
              name={"backup" + i}
              value={backups[i] ?? ""}
            />
          ))}
          <div className="comparison-selection">
            {["主力", "補完1", "補完2"].map((label, rank) => (
              <div key={label}>
                <small>{label}</small>
                <b>
                  {rows.find((c) => c.company === selected[rank])?.name ??
                    "なし"}
                </b>
                {rank > 0 && selected[rank] != null && (
                  <button
                    type="button"
                    onClick={() =>
                      onBackups!(backups.filter((_, i) => i !== rank - 1))
                    }
                  >
                    解除
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      <Comparison
        rows={rows}
        columns={cols}
        keyOf={(c) => c.company}
        search={(c) => c.name}
        label={buy ? "仕入先" : "卸売先"}
        own={(c) => c.history > 0 || c.contracted > 0 || c.frequency > 0}
        ownLabel="自社取引あり"
        selected={selected.filter((n): n is number => n != null)}
      />
      {inspected && (
        <section>
          <h4>{inspected.name} の取引実績・担当配置</h4>
          <OfferDetails offer={inspected} />
        </section>
      )}
      <small>
        安定性は直近13週。推計余力は供給・需要等からの見込みです。新規契約の担当目標は未契約の単独担当に設定済みの最大数量（複数担当の合算ではない）。未設定担当は数量未確定です。既存契約・管理ポイント・価格・資金等によって実際の成立数量は変動します。
      </small>
    </div>
  );
}
