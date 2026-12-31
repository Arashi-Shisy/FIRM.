import { ChevronDown } from "lucide-react";
import { useState } from "react";
import type { Trade, Unit } from "../engine/types";
import { CompanyLink } from "./Connections";
import { tradeCounterparties } from "./tradeReport";

export function SupplyTradeRows({ unit, task }: { unit: Unit; task: Trade }) {
  const rows = tradeCounterparties(unit, task);
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  return (
    <div className="chainTradeRows">
      <div className="chainTradeHead">
        <span>取引先（前週実績）</span>
        <span>個</span>
        <span>万円</span>
        <span />
      </div>
      {rows.map((row) => {
        const show = !!expanded[row.company];
        return (
          <div
            className="chainTradePartner"
            key={row.company}
            data-company={row.company}
          >
            <div className="chainTradeRow">
              <div className="chainTradeIdentity">
                <CompanyLink id={row.company} />
                <small>{row.label}</small>
              </div>
              <b className="chainTradeNumber">
                {row.recorded ? row.qty.toLocaleString("ja-JP") : "—"}
              </b>
              <b className="chainTradeNumber">
                {row.recorded ? row.amount.toLocaleString("ja-JP") : "—"}
              </b>
              {row.recorded ? (
                <button
                  type="button"
                  className={
                    "chainNodeToggle chainPartnerToggle" +
                    (row.reasons.length ? " warn" : "")
                  }
                  aria-label={
                    row.reasons.length ? "内訳・未達理由" : "契約／スポット内訳"
                  }
                  aria-expanded={show}
                  title={
                    row.reasons.length
                      ? row.reasons.join("・")
                      : "契約／スポット内訳"
                  }
                  onClick={() =>
                    setExpanded((prev) => ({ ...prev, [row.company]: !show }))
                  }
                >
                  <ChevronDown />
                </button>
              ) : (
                <span />
              )}
            </div>
            {row.recorded && show && (
              <div className="chainTradeDetail">
                <div className="chainTradeRow">
                  <span>契約</span>
                  <span>{row.contractQty}</span>
                  <span>{row.contractAmount}</span>
                  <span />
                </div>
                <div className="chainTradeRow">
                  <span>スポット</span>
                  <span>{row.spotQty}</span>
                  <span>{row.spotAmount}</span>
                  <span />
                </div>
                {row.reasons.map((reason) => (
                  <small className="warn" key={reason}>
                    {reason}
                  </small>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
