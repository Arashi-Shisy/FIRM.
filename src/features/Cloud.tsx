import { gameDate } from "./display";
import { useEffect, useState } from "react";
import type { Game } from "../engine";
import { Modal, Select, money } from "../components/ui";
import type { Snapshot } from "../storage/local";
import {
  db,
  user,
  catalog,
  retrieve,
  deleteSave,
  snapshot,
  persist,
} from "../storage/slots";

export default function Cloud({
  g,
  load,
  close,
  manual,
  login = false,
  status,
}: {
  g?: Game;
  load: (g: Game, s: Snapshot, auto?: Snapshot) => void;
  close: () => void;
  manual: (s: Snapshot) => Promise<void>;
  login?: boolean;
  status: string;
}) {
  const [account, setAccount] = useState<{ id: string; email?: string }>(),
    [rows, setRows] = useState<Snapshot[]>(),
    [message, setMessage] = useState(""),
    [auth, setAuth] = useState(login),
    [busy, setBusy] = useState(false),
    [refresh, reload] = useState(0),
    [label, setLabel] = useState("");
  useEffect(() => {
    let active = true;
    async function init() {
      const u = await user();
      if (!active) return;
      setAccount(u);
      if (auth && !u) return;
      const result = await catalog(u?.id ?? "");
      if (active) {
        setRows(result.rows);
        setMessage(result.warning);
      }
    }
    init().catch((e) => {
      if (active) setMessage(String(e));
    });
    return () => {
      active = false;
    };
  }, [auth, refresh]);
  function reset() {
    setRows(undefined);
    setMessage("");
    setAuth(false);
    reload((n) => n + 1);
  }
  async function act(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  }
  if (auth && !account)
    return (
      <Modal
        title="クラウド"
        size="compact"
        close={close}
        ok="続ける"
        submit={async (f) => {
          const method =
            f.get("method") === "1" ? "signUp" : "signInWithPassword";
          const { data, error } = await db.auth[method]({
            email: String(f.get("email")),
            password: String(f.get("pass")),
          });
          if (error) throw error;
          if (data.session) reset();
          else setMessage("確認メールのリンクを開き、ログインしてください。");
        }}
      >
        <Select name="method" options={["ログイン", "新規登録"]} label="操作" />
        <label>
          メールアドレス
          <input name="email" type="email" required />
        </label>
        <label>
          パスワード
          <input name="pass" type="password" required minLength={6} />
        </label>
        {message}
      </Modal>
    );
  const owner = account?.id ?? "";
  const groups = new Map<string, Snapshot[]>();
  for (const s of rows ?? []) {
    if (g && (s.world !== g.id || s.owner !== owner || s.slot === s.world))
      continue;
    const group = groups.get(s.world) ?? [];
    group.push(s);
    groups.set(s.world, group);
  }
  return (
    <Modal
      title={g ? "手動セーブ" : "ロードゲーム"}
      close={() => {
        if (!busy) close();
      }}
    >
      <p>
        <small>
          同じ世界の別枠です。手動保存は任意時点。手動から再開しても、次の週送り後に最新のオートセーブを上書きします。
        </small>
        <br />
        {account?.email || "未ログイン ・ 端末のみ"} {g && status}
      </p>
      {message && <p className="warn">{message}</p>}
      {!rows && !message && "読み込み中…"}
      <fieldset disabled={busy} className="saveList">
        {g && rows && (
          <>
            <label>
              新規枠の名前
              <input
                value={label}
                maxLength={32}
                placeholder="任意"
                onChange={(e) => setLabel(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="primary"
              onClick={() =>
                act(() =>
                  manual(
                    snapshot(g, owner, crypto.randomUUID(), 0, label.trim()),
                  ),
                )
              }
            >
              新規保存
            </button>
          </>
        )}
        {!g && rows && !groups.size && "セーブがありません"}
        {[...groups].map(([world, items]) => {
          items.sort(
            (a, b) =>
              Number(a.slot !== world) - Number(b.slot !== world) ||
              Number(!!b.remote) - Number(!!a.remote) ||
              (b.at || "").localeCompare(a.at || ""),
          );
          const auto = items.find((s) => s.slot === world && s.owner === owner);
          return (
            <section key={world}>
              <h4>
                {items[0].name} ・ {world.slice(0, 8)}
              </h4>
              {items.map((s) => (
                <div key={s.id + !!s.remote}>
                  <button
                    type="button"
                    onClick={() =>
                      act(async () => {
                        if (g) {
                          if (confirm("この手動枠を上書きしますか？"))
                            await manual(
                              snapshot(g, owner, s.slot, s.revision, s.label),
                            );
                          return;
                        }
                        const state = await retrieve(s);
                        if (state.id !== world)
                          throw Error("世界IDが一致しません");
                        if (
                          s.slot !== world &&
                          auto &&
                          !confirm(
                            "次の週送りで既存のオートセーブ（第 " +
                              auto.week +
                              " 週）を置き換えます。手動枠から再開しますか？",
                          )
                        )
                          return;
                        load(
                          state,
                          s,
                          s.slot === world
                            ? s
                            : (auto ??
                                snapshot(state, owner, world, s.autoRevision)),
                        );
                      })
                    }
                  >
                    <b>
                      {g ? "上書き ・ " : ""}
                      {s.slot === world
                        ? "オート"
                        : "手動 " + (s.label || s.slot.slice(0, 6))}{" "}
                      ・ {s.name}
                    </b>
                    <span>
                      ゲーム内 {gameDate(s.week)}　{money(s.cash)}
                    </span>
                    <small>
                      {s.remote
                        ? "クラウド"
                        : s.pending
                          ? "端末・未同期"
                          : "端末バックアップ"}
                      　
                      {s.at
                        ? "保存日時（端末時刻） " +
                          new Date(s.at).toLocaleString("ja-JP")
                        : "保存日時不明"}
                    </small>
                  </button>
                  {(!s.owner || s.pending || s.remote) && (
                    <button
                      type="button"
                      onClick={() =>
                        act(async () => {
                          const slot =
                            s.slot === world
                              ? "オート"
                              : "手動 " + (s.label || s.slot.slice(0, 6));
                          const scope = s.remote
                            ? "クラウドと端末"
                            : "この端末";
                          if (
                            !confirm(
                              s.name +
                                " ・ " +
                                slot +
                                "（第 " +
                                s.week +
                                " 週）を" +
                                scope +
                                "から削除しますか？元に戻せません。",
                            )
                          )
                            return;
                          await deleteSave(s);
                          reset();
                        })
                      }
                    >
                      削除
                    </button>
                  )}
                  {!g && account && s.pending && (
                    <button
                      type="button"
                      onClick={() =>
                        act(async () => {
                          const state = await retrieve(s);
                          if (
                            !s.owner &&
                            rows?.some(
                              (r) => r.slot === s.slot && r.owner === owner,
                            )
                          )
                            throw Error(
                              "同じ枠が存在します。端末版を開いて手動で新規保存してください。",
                            );
                          const target = s.owner
                            ? s
                            : {
                                ...s,
                                owner,
                                id: owner + ":" + s.slot,
                                revision: 0,
                              };
                          const result = await persist(state, {
                            ...target,
                            token: s.token ?? crypto.randomUUID(),
                          });
                          if (result.saved.pending) setMessage(result.status);
                          else reset();
                        })
                      }
                    >
                      同期する
                    </button>
                  )}
                </div>
              ))}
            </section>
          );
        })}
        {busy && "処理中…"}
        <footer>
          <button type="button" onClick={reset}>
            再読込
          </button>
          {!account ? (
            <button type="button" onClick={() => setAuth(true)}>
              ログイン
            </button>
          ) : (
            !g && (
              <button
                type="button"
                onClick={() =>
                  act(async () => {
                    const { error } = await db.auth.signOut({ scope: "local" });
                    if (error) throw error;
                    setAccount(undefined);
                    reset();
                  })
                }
              >
                ログアウト
              </button>
            )
          )}
        </footer>
      </fieldset>
    </Modal>
  );
}
