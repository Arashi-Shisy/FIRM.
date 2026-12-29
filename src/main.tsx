import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/noto-sans-jp/index.css";
import { News } from "./features/News";
import { materials } from "./engine";
import { Crest } from "./components/Visual";
import { cashPlan } from "./engine/accounting";
import { World } from "./features/World";
import { calendar } from "./engine/economy";
import "./styles/style.css";
import { createRoot } from "react-dom/client";
import { useEffect, useState, lazy, Suspense } from "react";
import {
  LayoutDashboard,
  Users,
  Boxes,
  Package,
  Landmark,
  ChartNoAxesCombined,
  Newspaper,
  ClipboardList,
  Workflow,
  Cloud as CloudIcon,
  Play,
  FolderOpen,
  ChevronRight,
  LogOut,
  CalendarDays,
  Activity,
} from "lucide-react";
import { list, read, save, type Slot } from "./storage/local";
import { apply, type Game } from "./engine";
import {
  SessionContext,
  Field,
  Modal,
  type Popup,
  money,
} from "./components/ui";
import { Supply } from "./features/Supply";
import { Management } from "./features/Management";
import { Screens } from "./features/Screens";
import { run } from "./workers/simulation";
const Cloud = lazy(() => import("./features/Cloud"));
const titles = [
  "社長室",
  "人事・採用",
  "組織",
  "製品・在庫",
  "市場情報",
  "財務・銀行",
  "週次報告",
  "サプライチェーン",
  "企業・IPO",
  "ニュース",
];
const icons = [
  LayoutDashboard,
  Users,
  Boxes,
  Package,
  ChartNoAxesCombined,
  Landmark,
  ClipboardList,
  Workflow,
  ChartNoAxesCombined,
  Newspaper,
];
const logo = (
  <strong className="logo">
    <b />
    FIRM<span>.</span>
  </strong>
);
function Home({ open }: { open: (p: Popup) => void }) {
  const [index, setIndex] = useState(0);
  const picks = ["スマートフォン", "冷蔵庫", "SUV", "ホームシアター"];
  const inputs = materials({ name: picks[index], price: 0, q: 0 });
  return (
    <>
      <header>
        {logo}
        <small>経営シミュレーション</small>
        <aside />
        <button onClick={() => open({ kind: "cloud" })}>
          <CloudIcon />
          クラウド
        </button>
      </header>
      <div className="welcome">
        <div className="launch">
          <div className="eyebrow">BUSINESS SIMULATION</div>
          {logo}
          <p>会社を設立し、事業を育てよう。</p>
          <button className="primary" onClick={() => open({ kind: "new" })}>
            <Play />
            ニューゲーム
            <ChevronRight />
          </button>
          <button onClick={() => open({ kind: "load" })}>
            <FolderOpen />
            ロードゲーム
            <ChevronRight />
          </button>
        </div>
        <section className="preview">
          <h3>
            <Activity /> サプライチェーン
            <aside />
            <small>製品1個あたり</small>
          </h3>
          <article>
            <div className="tabs">
              {picks.map((t, i) => (
                <button
                  key={t}
                  className={i === index ? "on" : ""}
                  onClick={() => setIndex(i)}
                >
                  {t}
                </button>
              ))}
            </div>
            <svg
              className="recipe"
              viewBox="0 0 500 236"
              role="img"
              aria-label={picks[index] + "の必要材料"}
            >
              <defs>
                <linearGradient id="feed">
                  <stop stopColor="var(--chart)" />
                  <stop offset="1" stopColor="var(--accent)" />
                </linearGradient>
              </defs>
              {inputs.map((m, i) => {
                const y = 118 + (i - (inputs.length - 1) / 2) * 54;
                return (
                  <g key={m.id}>
                    <path
                      d={`M130 ${y} C225 ${y},220 118,324 118`}
                      fill="none"
                      stroke="url(#feed)"
                      strokeWidth={10 + 4 * m.count}
                      opacity=".48"
                    />
                    <text x="6" y={y + 5}>
                      {m.name} × {m.count}
                    </text>
                  </g>
                );
              })}
              <rect
                x="310"
                y="93"
                width="184"
                height="50"
                rx="4"
                fill="var(--head)"
                stroke="var(--accent)"
              />
              <text x="402" y="124" textAnchor="middle">
                {picks[index]}
              </text>
            </svg>
          </article>
        </section>
      </div>
    </>
  );
}
function Local({
  load,
  close,
}: {
  load: (s: Game) => void;
  close: () => void;
}) {
  const [slots, setSlots] = useState<Slot[]>(),
    [invalid, setInvalid] = useState(0),
    [error, setError] = useState("");
  useEffect(() => {
    list()
      .then((result) => {
        setSlots(result.slots);
        setInvalid(result.invalid);
      })
      .catch((e) => setError(String(e)));
  }, []);
  return (
    <Modal title="ロードゲーム" close={close}>
      {error || (!slots && "読込中…")}
      {slots?.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() =>
            read(s.id)
              .then(load)
              .catch((e) => setError(String(e)))
          }
        >
          {s.name}　第 {s.week} 週　{money(s.cash)}
        </button>
      ))}
      {slots?.length === 0 && "セーブがありません"}
      {invalid > 0 && <p>読み込めないセーブ {invalid} 件</p>}
    </Modal>
  );
}
function App() {
  const [g, setGame] = useState<Game>(),
    [page, go] = useState(0),
    [popup, open] = useState<Popup | null>(null);
  const [selection, setSelection] = useState<[number, number]>([5, -1]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const close = () => open(null);
  function commit(state: Game, json?: string) {
    setGame(state);
    save(state, json)
      .then(() => setError(""))
      .catch(() =>
        setError("端末への保存に失敗しました。クラウドに保存してください。"),
      );
  }
  function load(state: Game, json?: string) {
    commit(state, json);
    go(0);
    setSelection([5, -1]);
    close();
  }
  async function next() {
    if (!g || busy || g.book?.failed) return;
    setBusy(true);
    try {
      const { state, json } = await run({ kind: "next", state: g });
      commit(state, json);
    } catch (e) {
      setError("週次計算に失敗しました。" + String(e));
    } finally {
      setBusy(false);
    }
  }
  const Icon = icons[page];
  return (
    <>
      {!g ? (
        <Home open={open} />
      ) : (
        <SessionContext.Provider
          value={{
            g,
            open,
            go,
            dispatch: (c) => {
              if (!g.book?.failed) commit(apply(g, c));
            },
          }}
        >
          <div inert={busy}>
            <header>
              {logo}
              <b>
                <Crest name={g.name} />
                {g.name}
              </b>
              <aside />
              <CalendarDays />
              <small>{calendar(g.week)}</small> 第 {g.week} 週{" "}
              <strong>{money(g.cash)}</strong>
              <button
                className="primary"
                disabled={busy || !!g.book?.failed}
                onClick={next}
              >
                <Play />
                {busy ? "計算中…" : "次週へ"}
              </button>
            </header>
            <div className="shell">
              <nav>
                {titles.map((n, i) => {
                  const Symbol = icons[i];
                  return (
                    <button
                      key={n}
                      className={page === i ? "on" : ""}
                      onClick={() => go(i)}
                    >
                      <Symbol />
                      {n}
                    </button>
                  );
                })}
                <aside />
                <small>{error ? "保存状態を確認" : "端末に自動保存"}</small>
                <button onClick={() => open({ kind: "cloud" })}>
                  <CloudIcon />
                  クラウド
                </button>
                <button onClick={() => setGame(undefined)}>
                  <LogOut />
                  タイトルへ
                </button>
              </nav>
              <div className="content" key={page} data-page={page}>
                <h1>
                  <Icon />
                  {titles[page]}
                </h1>
                {g.book?.failed && (
                  <p className="warn" role="alert">
                    第{g.book.failed}
                    週に資金不足で倒産しました。財務・銀行から最終決算を確認できます。
                  </p>
                )}
                {error && (
                  <p role="alert" className="warn">
                    {error}
                  </p>
                )}
                {!g.book?.failed && cashPlan(g).forecast < 0 && (
                  <p className="warn">
                    今週の決済・給与・利息・設備維持費を差し引くと資金不足です。週末に現金が不足すると倒産します。
                    <button onClick={() => go(5)}>資金計画を確認</button>
                  </p>
                )}
                {page === 9 ? (
                  <News />
                ) : page === 8 ? (
                  <World />
                ) : page === 7 ? (
                  <Supply selection={selection} set={setSelection} />
                ) : (
                  <Screens page={page} />
                )}
              </div>
            </div>
          </div>
          {popup && popup.kind !== "cloud" && (
            <Management key={popup.kind} popup={popup} />
          )}
        </SessionContext.Provider>
      )}
      {popup?.kind === "new" && (
        <Modal
          title="会社設立"
          close={close}
          ok="設立する"
          submit={async (f) => {
            const { state, json } = await run({
              kind: "create",
              name: String(f.get("name")).trim(),
              companies:
                Number(import.meta.env.VITE_COMPANY_COUNT) || undefined,
            });
            load(state, json);
          }}
        >
          <p>初期資金は 1,000 万円です。</p>
          <Field label="会社名" />
        </Modal>
      )}
      {popup?.kind === "load" && <Local load={load} close={close} />}
      {popup?.kind === "cloud" && (
        <Suspense
          fallback={
            <Modal title="クラウド" close={close}>
              読み込み中…
            </Modal>
          }
        >
          <Cloud g={g} load={g ? commit : load} close={close} />
        </Suspense>
      )}
    </>
  );
}
createRoot(document.querySelector("main")!).render(<App />);
