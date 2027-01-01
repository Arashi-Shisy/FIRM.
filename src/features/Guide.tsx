import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
const normal = new URL("../assets/nagi-normal.webp", import.meta.url).href;
const worried = new URL("../assets/nagi-worried.webp", import.meta.url).href;
const happy = new URL("../assets/nagi-happy.webp", import.meta.url).href;
const joy = new URL("../assets/nagi-joy.webp", import.meta.url).href;
const sad = new URL("../assets/nagi-sad.webp", import.meta.url).href;
const suggest = new URL("../assets/nagi-suggest.webp", import.meta.url).href;
const faces = { normal, worried, happy, joy, sad, suggest };
const alt = {
  normal: "通常",
  worried: "困り",
  happy: "喜び",
  joy: "大喜び",
  sad: "悲しみ",
  suggest: "提案",
};
export function Nagi({ mood = "suggest" }: { mood?: keyof typeof faces }) {
  return (
    <div
      className="nagi"
      role="img"
      data-mood={mood}
      aria-label={"社長秘書の凪・" + alt[mood]}
    >
      {Object.entries(faces).map(([name, src]) => (
        <img
          key={name}
          alt=""
          src={src}
          style={{ opacity: name === mood ? 1 : 0 }}
        />
      ))}
    </div>
  );
}
export const Desk = createContext(false);
export const ContractFocus = createContext<number | undefined>(undefined);
const Advice = createContext<((text: string) => void) | null>(null);
export function Hint({ text }: { text: string }) {
  const set = useContext(Advice);
  useLayoutEffect(() => {
    set?.(text);
    return () => set?.("");
  }, [set, text]);
  return null;
}
export function AdviceBody({ text }: { text: string }) {
  const [decision, ...reasons] = text.split("\n");
  return (
    <>
      <strong>凪</strong>
      <p className="adviceDecision">{decision}</p>
      {reasons.length > 0 && (
        <div className="adviceReasons">
          <small>根拠・補足</small>
          {reasons.map((reason, i) => (
            <p key={i}>{reason}</p>
          ))}
        </div>
      )}
    </>
  );
}
export function Guide({ children, tip }: { children: ReactNode; tip: string }) {
  const [live, set] = useState("");
  return (
    <Advice.Provider value={set}>
      {children}
      <div className="guide">
        <Nagi />
        <div className="speech" aria-live="polite">
          <AdviceBody text={live || tip} />
        </div>
      </div>
    </Advice.Provider>
  );
}
export function DialogGuide({
  children,
  title,
}: {
  children: ReactNode;
  title: string;
}) {
  return useContext(Desk) ? (
    <Guide tip={title + "の確認中です。閉じると元の画面に戻れます。"}>
      {children}
    </Guide>
  ) : (
    children
  );
}
