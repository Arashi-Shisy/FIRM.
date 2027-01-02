// Integration-only worker. The published simulation entry never imports it.
// Each request is self-contained, so an earlier tab cannot supply a stale week.
import { advanceYenSettlementWeek } from "../engine/yenSettlementWeek";
import {
  decodeYenCheckpoint,
  encodeYenCheckpoint,
} from "../storage/yenCheckpoint";

type Checkpoint = Awaited<ReturnType<typeof encodeYenCheckpoint>>;
self.onmessage = async ({
  data,
}: MessageEvent<{ token: number; save: Checkpoint }>) => {
  const { token, save } = data;
  try {
    const g = await decodeYenCheckpoint(save);
    const next = advanceYenSettlementWeek(g);
    self.postMessage({ token, save: await encodeYenCheckpoint(next) });
  } catch (e) {
    self.postMessage({ token, error: String(e) });
  }
};
