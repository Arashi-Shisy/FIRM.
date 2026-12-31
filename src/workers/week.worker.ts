import { advance, world, type Game } from "../engine";
export type Request =
  | { kind: "create"; name: string; companies?: number }
  | { kind: "next"; state?: Game };
let current: Game | undefined;
self.onmessage = ({ data }: MessageEvent<Request>) => {
  try {
    if (data.kind === "create")
      current = world(
        data.name,
        undefined,
        undefined,
        data.companies ? { companies: data.companies } : {},
        (progress) => self.postMessage({ progress }),
      );
    else {
      current = data.state ?? current;
      if (!current) throw Error("ゲームを読み込んでください");
      advance(current);
    }
    self.postMessage({ json: JSON.stringify(current) });
  } catch (e) {
    current = undefined;
    self.postMessage({ error: String(e) });
  }
};
