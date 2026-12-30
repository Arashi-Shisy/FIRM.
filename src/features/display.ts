import { calendar } from "../engine/economy";

export function gameDate(w: number) {
  return w <= 0
    ? "開始" + (1 - w) + "週前"
    : calendar(w) + " 第" + (((w - 1) % 52) + 1) + "週（通算" + w + "週）";
}

export const completedNotice = (line: string) =>
  /入社|完了/.test(line) && !line.includes("辞退");
export const activityText = (line: string) =>
  line
    .replace(/売却 (?=\d+ 個)/g, "法人向け卸売 ")
    .replace("店頭売上 ", "消費者向け店頭売上 ");
