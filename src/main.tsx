import { directView } from "./engine/groupControl";
import { Desk, Guide, ContractFocus } from "./features/Guide";
import { screenTip, productTip } from "./features/advice";

import { Page, useNavigation } from "./components/navigation";
import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/noto-sans-jp/index.css";
import { News } from "./features/News";
import { materials } from "./engine";
import { Crest } from "./components/Visual";
import { cashPlan } from "./engine/accounting";
import { World } from "./features/World";
import { calendar } from "./engine/economy";
import "./styles/style.css";
import "./styles/desk.css";
import "./styles/viewportWork.css";
import "./styles/financeViewport.css";
import "./styles/capitalViewport.css";
import "./styles/companyValuation.css";
import "./styles/orgCompact.css";
import { createRoot } from "react-dom/client";
import { useLayoutEffect, useRef, useState } from "react";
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
import type { Snapshot } from "./storage/local";
import { persist, user, snapshot } from "./storage/slots";
import { apply, type Game } from "./engine";
import {
  SessionContext,
  Field,
  Modal,
  type Popup,
  money,
} from "./components/ui";
import { Supply } from "./features/Supply";
import { PlanningRoom } from "./features/PlanningRoom";
import "./styles/planningRoom.css";
import { Management } from "./features/Management";
import { Screens } from "./features/Screens";
import { run } from "./workers/simulation";
import Cloud from "./features/Cloud";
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
  "経営計画室",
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
  ClipboardList,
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
function App() {
  const [g, setGame] = useState<Game>(),
    { page, go, home, memory, revision, contract } = useNavigation(),
    [popup, open] = useState<Popup | null>(null);
  const [selection, setSelection] = useState<[number, number]>([5, -1]);
  const [preparedWeeks, setPreparedWeeks] = useState<number>();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const close = () => open(null);
  const [dirty, change] = useState(false),
    [status, setStatus] = useState("未同期"),
    [saving, setSaving] = useState(false);
  const auto = useRef<Snapshot | undefined>(undefined);
  const queue = useRef(Promise.resolve());
  const generation = useRef(0);
  function store(state: Game, json?: string, target?: Snapshot) {
    const n = ++generation.current;
    setSaving(true);
    setStatus("保存中");
    queue.current = queue.current
      .then(async () => {
        const owner =
          target?.owner ?? (auto.current?.owner || (await user())?.id || "");
        const slot =
          target ?? snapshot(state, owner, state.id, auto.current?.revision);
        const result = await persist(state, slot, json);
        if (!target) auto.current = result.saved;
        if (n === generation.current) {
          setStatus(result.status);
          setError(
            result.saved.pending && owner
              ? result.status +
                  "。端末に保存しました。ロードゲームで再同期できます。"
              : "",
          );
        }
      })
      .catch((e) => {
        if (n === generation.current) {
          setError(String(e));
          setStatus("保存失敗");
          change(true);
        }
      })
      .finally(() => {
        if (n === generation.current) setSaving(false);
      });
    return queue.current;
  }
  function load(state: Game, s?: Snapshot, base?: Snapshot) {
    auto.current = base;
    change(false);
    setError("");
    setStatus(
      s?.pending
        ? "未同期・端末保存"
        : s?.remote
          ? "同期済み"
          : "未同期・端末バックアップ",
    );
    setGame(state);
    home(true);
    setSelection([5, -1]);
    expand(false);
    close();
  }
  async function next() {
    if (!g || busy || g.book?.failed) return;
    setBusy(true);
    try {
      const { state, json } = await run({ kind: "next", state: g });
      setGame(state);
      expand(false);
      home();
      change(false);
      void store(state, json);
    } catch (e) {
      setError("週次計算に失敗しました。" + String(e));
    } finally {
      setBusy(false);
    }
  }
  const [wide, expand] = useState(false);
  const menu = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const active = menu.current?.querySelector<HTMLButtonElement>(
      '[aria-current="page"]',
    );
    if (active && menu.current) {
      const tab = active.getBoundingClientRect();
      const rail = menu.current.getBoundingClientRect();
      if (tab.left < rail.left) menu.current.scrollLeft += tab.left - rail.left;
      else if (tab.right > rail.right)
        menu.current.scrollLeft += tab.right - rail.right;
      if (document.activeElement === document.body)
        active.focus({ preventScroll: true });
    }
  }, [page, !!g]);
  const Icon = icons[page];
  function screen(id: number) {
    return id === 10 ? (
      <PlanningRoom owner={auto.current?.owner ?? ""} />
    ) : id === 9 ? (
      <News />
    ) : id === 8 ? (
      <World
        key={JSON.stringify([g?.id, auto.current?.owner ?? ""])}
        owner={auto.current?.owner ?? ""}
      />
    ) : id === 7 ? (
      <Supply selection={selection} set={setSelection} />
    ) : (
      <Screens page={id} />
    );
  }
  const current =
    g && page !== 8 && page !== 9 && page !== 0 ? directView(g) : g;
  const liquidity =
    current && current.book?.failed == null ? cashPlan(current) : undefined;
  const guide = page !== 0 && !wide;
  const key = page + ":" + revision + ":" + (g?.group?.focus ?? "home");
  function content() {
    if (!g) return null;
    return (
      <Page key={key} page={page} memory={memory}>
        <div className="pageTitle">
          <h1>
            <Icon />
            {titles[page]}
          </h1>
          {g.group?.focus != null && (
            <button
              onClick={() => {
                setGame(
                  apply(g, {
                    type: "groupAction",
                    action: "focus",
                    id: g.companies.length,
                  }),
                );
                change(true);
              }}
            >
              {g.companies[g.group.focus].name} を直接経営中・本社に戻る
            </button>
          )}

          {page !== 0 && (
            <button aria-pressed={wide} onClick={() => expand(!wide)}>
              {guide ? "最大化" : "凪の助言を表示"}
            </button>
          )}
        </div>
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
        {page !== 10 && liquidity && liquidity.forecast < 0 && (
          <p className="warn">
            {liquidity.fixedForecast < 0
              ? "今週の確定支払いに不足する見込みです。週末に現金が不足すると倒産します。"
              : "確定支払いは可能ですが、計画支出の全額を賄えない見込みです。生産・仕入・活動が休止する可能性があります。"}
            <button onClick={() => go("bank")}>資金計画を確認</button>
          </p>
        )}
        {[4, 5, 8].includes(page) ? (
          <div className="viewportWork">{screen(page)}</div>
        ) : (
          screen(page)
        )}
      </Page>
    );
  }

  return (
    <>
      {!g ? (
        <Home open={open} />
      ) : (
        <SessionContext.Provider
          value={{
            g: current!,
            open,
            go,
            dispatch: (c) => {
              if (!g.book?.failed) {
                setGame(apply(g, c));
                change(true);
              }
            },
          }}
        >
          <Desk.Provider value={true}>
            <div className="gameFrame" inert={busy}>
              <header className="company-header">
                {logo}
                <b>
                  <Crest name={current!.name} />
                  {current!.name}
                </b>
                <aside />
                <CalendarDays className="calendarIcon" />
                <small>
                  {calendar(g.week)} 第{((g.week - 1) % 52) + 1}週
                </small>
                <span className="weekTotal">通算第 {g.week} 週</span>
                <strong className="cash" title={money(current!.cash)}>
                  {money(current!.cash)}
                </strong>
                <button
                  className="primary advance"
                  disabled={busy || !!g.book?.failed || page === 10}
                  title={page === 10 ? "計画室では週送りしません" : undefined}
                  onClick={next}
                >
                  <Play />
                  {busy ? "計算中…" : "次週へ"}
                </button>
                <small
                  className="syncStatus"
                  role="status"
                  title={(dirty ? "未保存 ・ " : "") + status}
                >
                  {dirty ? "未保存 ・ " : ""}
                  {status}
                </small>
                <button
                  disabled={saving || busy}
                  className="headerUtility"
                  aria-label="手動セーブ"
                  title="手動セーブ"
                  onClick={() => open({ kind: "cloud" })}
                >
                  <CloudIcon />
                  <span>手動セーブ</span>
                </button>
                <button
                  disabled={saving || busy}
                  className="headerUtility"
                  aria-label="タイトルへ"
                  title="タイトルへ"
                  onClick={() => {
                    if (
                      !dirty ||
                      confirm("未保存の変更を破棄してタイトルへ戻りますか？")
                    )
                      setGame(undefined);
                  }}
                >
                  <LogOut />
                  <span>タイトルへ</span>
                </button>
              </header>
              <div className="shell">
                <nav ref={menu} aria-label="経営画面">
                  {titles.map((n, i) => {
                    const Symbol = icons[i];
                    return (
                      <button
                        key={n}
                        className={page === i ? "on" : ""}
                        aria-current={page === i ? "page" : undefined}
                        onClick={() => go(i)}
                      >
                        <Symbol />
                        {n}
                      </button>
                    );
                  })}
                </nav>
                <div
                  className={
                    "pageRoot" +
                    (page === 0 ? "" : guide ? " with-guide" : " guide-hidden")
                  }
                >
                  <ContractFocus.Provider value={contract}>
                    {page === 0 ? (
                      content()
                    ) : (
                      <Guide
                        key={key}
                        tip={
                          page === 10
                            ? "計画室の変更は実際の経営に反映されません。"
                            : page === 7
                              ? productTip(
                                  current!,
                                  selection[1] >= 0
                                    ? selection[1]
                                    : selection[0],
                                )
                              : screenTip(current!, page)
                        }
                      >
                        {content()}
                      </Guide>
                    )}
                  </ContractFocus.Provider>
                </div>
              </div>
            </div>
            {popup && popup.kind !== "cloud" && (
              <Management key={popup.kind} popup={popup} />
            )}
          </Desk.Provider>
        </SessionContext.Provider>
      )}
      {popup?.kind === "new" && (
        <Modal
          title="会社設立"
          size="compact"
          close={close}
          ok="設立する"
          submit={async (f) => {
            setPreparedWeeks(0);
            try {
              const { state, json } = await run(
                {
                  kind: "create",
                  name: String(f.get("name")).trim(),
                  companies:
                    Number(import.meta.env.VITE_COMPANY_COUNT) || undefined,
                },
                setPreparedWeeks,
              );
              load(state);
              void store(state, json);
            } finally {
              setPreparedWeeks(undefined);
            }
          }}
        >
          <p>初期資金は 1,000 万円です。</p>
          <Field label="会社名" />
          {preparedWeeks != null && (
            <p role="status">
              {preparedWeeks
                ? "市場を育成中　" +
                  preparedWeeks +
                  "週完了（標準52週・最大104週）"
                : "企業と供給網を準備中…"}
            </p>
          )}
        </Modal>
      )}
      {(popup?.kind === "load" || popup?.kind === "cloud") && (
        <Cloud
          g={g}
          login={!g && popup.kind === "cloud"}
          status={status}
          load={load}
          close={close}
          manual={async (slot) => {
            if (!g) return;
            if (auto.current?.owner && auto.current.owner !== slot.owner)
              throw Error("元のアカウントでログインしてください");
            change(false);
            await store(g, undefined, slot);
            close();
          }}
        />
      )}
    </>
  );
}
createRoot(document.querySelector("main")!).render(<App />);
