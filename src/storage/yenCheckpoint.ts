import type { Game } from "../engine/types";
import { auditYenCheckpoint } from "../engine/yenCheckpoint";
import { encode, unpackSave } from "./cloud";

// Deliberately separate from the playable save picker and the public worker.
// No migration, generation, or fallback to legacy values is permitted here.
export async function encodeYenCheckpoint(g: Game) {
  auditYenCheckpoint(g);
  return {
    ...(await encode(g)),
    moneyUnit: "JPY" as const,
    economyScale: "expanded-v1" as const,
  };
}

export async function decodeYenCheckpoint(
  data: Awaited<ReturnType<typeof encodeYenCheckpoint>>,
) {
  if (
    data.moneyUnit !== "JPY" ||
    data.economyScale !== "expanded-v1" ||
    typeof data.gzip !== "string"
  )
    throw Error("円保存の形式が不正です");
  const g = (await unpackSave(data)) as Game;
  if (
    !g ||
    g.id !== data.id ||
    g.name !== data.name ||
    g.week !== data.week ||
    g.cash !== data.cash
  )
    throw Error("円保存の概要と実世界が不一致です");
  auditYenCheckpoint(g);
  return g;
}
