import { advance } from "../engine/week";
import type { Game } from "../engine/types";
self.onmessage = ({ data }: MessageEvent<Game>) => {
  try {
    advance(data);
    self.postMessage({ state: data });
  } catch (e) {
    self.postMessage({ error: String(e) });
  }
};
