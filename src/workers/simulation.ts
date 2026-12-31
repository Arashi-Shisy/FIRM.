import type { Game } from "../engine";
import type { Request } from "./week.worker";
let worker: Worker | undefined;
let cached: WeakRef<Game> | undefined;
let pending = false;
export function run(
  request: Request,
  progress?: (week: number) => void,
): Promise<{ state: Game; json: string }> {
  if (pending) return Promise.reject(Error("計算中です"));
  return new Promise((resolve, reject) => {
    const w = (worker ??= new Worker(
      new URL("./week.worker.ts", import.meta.url),
      { type: "module" },
    ));
    function fail(message: string) {
      pending = false;
      cached = undefined;
      w.terminate();
      worker = undefined;
      reject(Error(message));
    }
    w.onmessage = ({
      data,
    }: MessageEvent<{ json: string; error?: string; progress?: number }>) => {
      if (data.progress != null) return progress?.(data.progress);
      if (data.error) return fail(data.error);
      try {
        const state: Game = JSON.parse(data.json);
        cached = new WeakRef(state);
        pending = false;
        resolve({ state, json: data.json });
      } catch (e) {
        fail(String(e));
      }
    };
    w.onerror = (e) => fail(e.message);
    w.onmessageerror = () => fail("週次計算の結果を復元できません");
    pending = true;
    try {
      w.postMessage(
        request.kind === "next" && request.state === cached?.deref()
          ? { kind: "next" }
          : request,
      );
    } catch (e) {
      fail(String(e));
    }
  });
}
