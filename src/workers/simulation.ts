import type { Game } from "../engine";
// Worker receives a structured clone. Avoid transferring archived reports.
export function simulate({ history, ...current }: Game): Promise<Game> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL("./week.worker.ts", import.meta.url),
      { type: "module" },
    );
    worker.onmessage = ({
      data,
    }: MessageEvent<{ state: Game; error?: string }>) => {
      worker.terminate();
      if (data.error) return reject(Error(data.error));
      resolve({ ...data.state, history: history.concat(data.state.history) });
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(Error(e.message));
    };
    worker.postMessage({ ...current, history: [] });
  });
}
