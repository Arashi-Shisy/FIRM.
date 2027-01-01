import { createClient } from "@supabase/supabase-js";
import type { Game } from "../engine";
import {
  cache,
  eraseLocal,
  list,
  read,
  removePending,
  type Snapshot,
} from "./local";
import { encode, decode } from "./cloud";
import { cloudTransferMaxMs, cloudUploadTimeout } from "./transferTimeout";

export const db = createClient(
  "https://zjodjfuhslajimpuienq.supabase.co",
  "sb_publishable_GbqwF7Y0zFFLyrKm4LhYgQ_iekdRN6q",
);
export async function user() {
  const { data, error } = await db.auth.getSession();
  if (error) throw error;
  return data.session?.user;
}
const key = (owner: string, slot: string) =>
  owner ? owner + ":" + slot : slot;
export async function catalog(owner: string) {
  const local = await list().catch(() => ({ slots: [], invalid: 1 }));
  const rows: Snapshot[] = local.slots
    .filter((s) => !s.owner || s.owner === owner)
    .map((s) => ({
      world: s.id,
      slot: s.id,
      owner: "",
      revision: 0,
      pending: true,
      ...s,
    }));
  let warning = local.invalid ? "端末の保存を一部読み込めません。" : "";
  if (owner) {
    try {
      const cloud: Snapshot[] = [];
      for (let start = 0; ; start += 200) {
        const { data, error } = await db
          .from("firm_saves")
          .select(
            "id,revision,deleted:state->>deleted,world:state->>world,name:state->>name,week:state->week,cash:state->cash,at:state->>at,label:state->>label,token:state->>token",
          )
          .eq("owner_id", owner)
          .order("id")
          .range(start, start + 199)
          .abortSignal(AbortSignal.timeout(10000));
        if (error) throw error;
        for (const row of data)
          cloud.push({
            ...row,
            id: key(owner, row.id),
            slot: row.id,
            world: row.world || row.id,
            owner,
            pending: false,
            remote: true,
          } as Snapshot);
        if (data.length < 200) break;
      }
      const deleted = new Map<string, number>();
      for (const s of cloud) {
        if (s.deleted) {
          deleted.set(s.slot, s.revision);
          const i = rows.findIndex(
            (l) => l.id === s.id && !l.pending && l.revision <= s.revision,
          );
          if (i >= 0) {
            rows.splice(i, 1);
            await eraseLocal(s).catch(() => {
              warning += "端末のバックアップ削除失敗";
            });
          }
          continue;
        }
        const duplicate = rows.find(
          (l) =>
            l.owner === owner &&
            l.slot === s.slot &&
            l.pending &&
            l.token &&
            l.token === s.token,
        );
        if (duplicate) {
          // A lost response can leave a committed save marked as pending.
          await read(duplicate.id)
            .then((g) => cache(g, JSON.stringify(g), { ...s, remote: false }))
            .then(() => removePending(duplicate))
            .catch(() => {});
          rows.splice(rows.indexOf(duplicate), 1);
        }
        const index = rows.findIndex((l) => l.id === s.id && !l.pending);
        if (index >= 0) rows.splice(index, 1);
        rows.push(s);
      }
      for (const row of rows)
        if (row.owner === owner) row.autoRevision = deleted.get(row.world);
    } catch {
      warning += "クラウド取得失敗。端末のバックアップを表示しています。";
    }
  }
  return { rows, warning };
}
export async function deleteSave(s: Snapshot) {
  if (s.owner && !s.pending) {
    if (!s.remote || (await user())?.id !== s.owner)
      throw Error("クラウドに接続して一覧を更新してください。");
    // Replace the entire payload. The revision prevents stale clients from restoring it.
    const { data, error } = await db
      .from("firm_saves")
      .update({ state: { id: s.slot, deleted: "1" }, revision: s.revision + 1 })
      .eq("owner_id", s.owner)
      .eq("id", s.slot)
      .eq("revision", s.revision)
      .select("revision")
      .abortSignal(AbortSignal.timeout(15000))
      .maybeSingle();
    if (error || !data)
      throw Error("削除できません。通信と最新の保存状態を確認してください。");
  }
  await eraseLocal(s);
}
export async function retrieve(s: Snapshot) {
  if (!s.remote) return read(s.id);
  const { data, error } = await db
    .from("firm_saves")
    .select("state,revision")
    .eq("owner_id", s.owner)
    .eq("id", s.slot)
    .eq("revision", s.revision)
    .abortSignal(AbortSignal.timeout(cloudTransferMaxMs))
    .single();
  if (error) throw Error("読み込み失敗。通信と最新版を確認してください。");
  const g = await decode(data);
  if (g.id !== s.world) throw Error("世界IDが一致しません");
  const { slots } = await list().catch(() => ({ slots: [] }));
  if (!slots.some((l) => l.id === s.id && l.pending && l.token !== s.token))
    await cache(g, JSON.stringify(g), { ...s, remote: false }).catch(() => {});
  return g;
}

export function snapshot(
  g: Game,
  owner: string,
  slot = g.id,
  revision = 0,
  label?: string,
): Snapshot {
  return {
    id: key(owner, slot),
    slot,
    world: g.id,
    name: g.name,
    week: g.week,
    cash: g.cash,
    owner,
    revision,
    label,
    at: new Date().toISOString(),
    token: crypto.randomUUID(),
    pending: true,
  };
}
export async function persist(g: Game, s: Snapshot, json = JSON.stringify(g)) {
  if (g.id !== s.world) throw Error("保存先の世界が異なります");
  let backup = true;
  const pending = s.owner
    ? { ...s, id: key(s.owner, s.slot) + ":pending:" + s.revision }
    : s;
  await cache(g, json, pending).catch(() => {
    backup = false;
  });
  if (!s.owner) {
    if (!backup) throw Error("端末への保存失敗");
    return { saved: s, status: "未同期・端末保存" };
  }
  try {
    if ((await user())?.id !== s.owner)
      throw Error("ログイン先を確認してください");
    const { slot, world, at, label, token, revision, owner } = s;
    const state = {
      ...(await encode(g, json)),
      id: slot,
      world,
      at,
      label,
      token,
    };
    const table = db.from("firm_saves");
    const { data, error } = await (
      revision
        ? table
            .update({ state, revision: revision + 1 })
            .eq("owner_id", owner)
            .eq("id", slot)
            .eq("revision", revision)
        : table.insert({ id: slot, state, owner_id: owner })
    )
      .select("revision")
      .abortSignal(AbortSignal.timeout(cloudUploadTimeout(state.gzip.length)))
      .maybeSingle();
    if (error && error.code !== "23505") throw Error("クラウド保存失敗");
    if (!data) throw Error("競合・新規枠に保存してください");
    const saved = {
      ...s,
      id: key(owner, slot),
      revision: data.revision,
      pending: false,
    };
    await cache(g, json, saved)
      .then(() => removePending(pending))
      .catch(() => {
        backup = false;
      });
    return { saved, status: backup ? "同期済み" : "同期済み・端末保存失敗" };
  } catch (e) {
    const status =
      "未同期・" +
      (e instanceof Error && !(e instanceof DOMException)
        ? e.message
        : "クラウド保存失敗");
    if (!backup) throw Error(status + "・端末保存失敗");
    return { saved: pending, status };
  }
}
