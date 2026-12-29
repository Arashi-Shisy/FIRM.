import { restore, type Game } from "../engine";
export type Slot = Pick<Game, "id" | "week" | "cash" | "name">;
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
async function write(g: Game, json: string, legacy = false) {
  const db = await database();
  const tx = db.transaction(["slots", "states"], "readwrite");
  const { id, name, week, cash } = g;
  function put() {
    tx.objectStore("states").put(json, id);
    tx.objectStore("slots").put({ id, name, week, cash });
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
export function save(g: Game, json?: string) {
  const operation = tail.then(() => write(g, json ?? JSON.stringify(g)));
  tail = operation.catch(() => {});
  return operation;
}
export async function read(id: string) {
  await tail;
  const db = await database();
  const tx = db.transaction("states");
  const req = tx.objectStore("states").get(id);
  await complete(tx);
  return restore(JSON.parse(req.result));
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
      if (req.result === json && localStorage.getItem(key) === raw)
        localStorage.removeItem(key);
    } catch {
      invalid++;
    }
  }
  const db = await database();
  const tx = db.transaction("slots");
  const req = tx.objectStore("slots").getAll();
  await complete(tx);
  return { slots: req.result as Slot[], invalid };
}
