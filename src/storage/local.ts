import { restore, type Game } from "../engine";
export type Slot = Pick<Game, "id" | "week" | "cash" | "name">;
export type Snapshot = Slot & {
  world: string;
  slot: string;
  owner: string;
  revision: number;
  at?: string;
  pending: boolean;
  remote?: boolean;
  deleted?: string;
  autoRevision?: number;
  token?: string;
  label?: string;
};
let connection: Promise<IDBDatabase> | undefined;
function database() {
  return (connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("firm", 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("slots", { keyPath: "id" });
      req.result.createObjectStore("states");
    };
    req.onerror = () => {
      connection = undefined;
      reject(req.error);
    };
    req.onsuccess = () => resolve(req.result);
  }));
}
function complete(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? Error("保存中断"));
  });
}
// Large JSON strings can exceed the IndexedDB per-value limit, especially if
// serialized as UTF-16. Keep existing string records readable and store large
// saves as gzip blobs. Compression happens before opening the transaction.
const largeSaveChars = 32 * 1024 * 1024;
async function encodeLocal(json: string): Promise<string | Blob> {
  if (json.length < largeSaveChars) return json;
  return new Response(
    new Blob([json]).stream().pipeThrough(new CompressionStream("gzip")),
  ).blob();
}
async function decodeLocal(value: unknown): Promise<string> {
  if (typeof value === "string") return value;
  if (value instanceof Blob)
    return new Response(
      value.stream().pipeThrough(new DecompressionStream("gzip")),
    ).text();
  throw Error("端末の保存データが見つかりません");
}
async function write(g: Game, json: string, legacy = false, meta?: Snapshot) {
  const value = await encodeLocal(json);
  const db = await database();
  const tx = db.transaction(["slots", "states"], "readwrite");
  const { name, week, cash } = g;
  const id = meta?.id ?? g.id;
  function put() {
    tx.objectStore("states").put(value, id);
    tx.objectStore("slots").put(meta ?? { id, name, week, cash });
  }
  if (legacy) {
    const req = tx.objectStore("slots").get(id);
    req.onsuccess = () => {
      if (!req.result) put();
    };
  } else put();
  await complete(tx);
}
let tail = Promise.resolve();
export function cache(g: Game, json: string, meta: Snapshot) {
  const operation = tail.then(() => write(g, json, false, meta));
  tail = operation.catch(() => {});
  return operation;
}
export async function read(id: string) {
  await tail;
  const db = await database();
  const tx = db.transaction("states");
  const req = tx.objectStore("states").get(id);
  await complete(tx);
  return restore(JSON.parse(await decodeLocal(req.result)));
}
export async function list() {
  await tail;
  let invalid = 0;
  for (const key of Object.keys(localStorage).filter((k) =>
    k.startsWith("firm:"),
  )) {
    try {
      const raw = localStorage.getItem(key)!;
      const g = restore(JSON.parse(raw));
      if (key !== "firm:" + g.id) throw Error("保存ID不一致");
      const json = JSON.stringify(g);
      await write(g, json, true);
      const db = await database();
      const tx = db.transaction("states");
      const req = tx.objectStore("states").get(g.id);
      await complete(tx);
      if ((await decodeLocal(req.result)) === json && localStorage.getItem(key) === raw)
        localStorage.removeItem(key);
    } catch {
      invalid++;
    }
  }
  const db = await database();
  const tx = db.transaction("slots");
  const req = tx.objectStore("slots").getAll();
  await complete(tx);
  return { slots: req.result as (Slot & Partial<Snapshot>)[], invalid };
}
export async function removePending(s: Snapshot) {
  return eraseLocal(s, true);
}
export async function eraseLocal(s: Snapshot, pendingOnly = false) {
  await tail;
  const db = await database();
  const tx = db.transaction(["slots", "states"], "readwrite");
  const slots = tx.objectStore("slots");
  const req = slots.get(s.id);
  req.onsuccess = () => {
    const row = req.result as Partial<Snapshot> | undefined;
    if (!row) return;
    if (pendingOnly && (!row.pending || row.token !== s.token)) return;
    if (
      s.remote
        ? row.pending || (row.revision ?? 0) > s.revision
        : row.token !== s.token || (row.revision ?? 0) !== s.revision
    ) {
      if (!s.remote) tx.abort();
      return;
    }
    slots.delete(s.id);
    tx.objectStore("states").delete(s.id);
  };
  await complete(tx);
}
