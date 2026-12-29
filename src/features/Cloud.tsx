import { createClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import { type Game } from "../engine";
import { Modal, Select, money } from "../components/ui";
import type { Slot } from "../storage/local";
import { encode, decode } from "../storage/cloud";
async function download(id: string) {
  const { error, data } = await db
    .from("firm_saves")
    .select("state,revision")
    .eq("id", id)
    .single();
  if (error) throw error;
  return decode(data);
}
const key = "sb_publishable_GbqwF7Y0zFFLyrKm4LhYgQ_iekdRN6q";
const db = createClient("https://zjodjfuhslajimpuienq.supabase.co", key);

export default function Cloud({
  g,
  load,
  close,
}: {
  g?: Game;
  load: (s: Game) => void;
  close: () => void;
}) {
  const [email, setEmail] = useState<string>(),
    [message, setMessage] = useState(""),
    [slots, setSlots] = useState<Slot[]>([]),
    [ready, setReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    async function sync() {
      const {
        data: { session },
      } = await db.auth.getSession();
      if (cancelled) return;
      if (session && !g) {
        const { error, data } = await db
          .from("firm_saves")
          .select("id,name:state->>name,week:state->week,cash:state->cash");
        if (error) throw error;
        if (cancelled) return;
        setSlots(data as Slot[]);
      }
      setEmail(session?.user.email);
      setReady(true);
    }
    sync().catch((e) => setMessage(String(e)));
    return () => {
      cancelled = true;
    };
  }, [g, ready]);
  if (message)
    return (
      <Modal title="クラウド" close={close}>
        {message}
      </Modal>
    );
  if (!ready)
    return (
      <Modal title="クラウド" close={close}>
        接続中…
      </Modal>
    );
  if (!email)
    return (
      <Modal
        title="クラウド"
        close={close}
        ok="続ける"
        submit={async (f) => {
          const method =
            f.get("method") === "1" ? "signUp" : "signInWithPassword";
          const { error, data } = await db.auth[method]({
            email: String(f.get("email")),
            password: String(f.get("pass")),
          });
          if (error) throw error;
          if (data.session) setReady(false);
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
      </Modal>
    );
  return (
    <Modal
      title={g ? "クラウド保存" : "クラウドロード"}
      close={close}
      ok={g ? "クラウドに保存" : undefined}
      submit={async () => {
        if (!g) return;
        const state = await encode(g);
        const rev = g.rev ?? 0,
          table = db.from("firm_saves");
        const { error } = await (
          rev
            ? table
                .update({ state, revision: rev + 1 })
                .eq("id", g.id)
                .eq("revision", rev)
            : table.insert({ id: g.id, state })
        )
          .select("id")
          .single();
        if (error)
          throw Error(
            "保存失敗。ログイン先と最新版を確認してください。 " + error.message,
          );
        load({ ...g, rev: rev + 1 });
        setMessage("保存しました。");
      }}
    >
      {email}
      {g ? (
        <p>
          {g.name}　第 {g.week} 週
        </p>
      ) : (
        <>
          <p>読み込むと同じ会社の端末保存を置き換えます。</p>
          {slots.length
            ? slots.map((s) => (
                <button
                  type="button"
                  key={s.id}
                  onClick={() => {
                    download(s.id)
                      .then((state) => {
                        load(state);
                        close();
                      })
                      .catch((e) => setMessage(String(e)));
                  }}
                >
                  {s.name}　第 {s.week} 週　{money(s.cash)}
                </button>
              ))
            : "セーブがありません"}
        </>
      )}
      <button
        type="button"
        onClick={async () => {
          const { error } = await db.auth.signOut();
          if (error) setMessage(error.message);
          else close();
        }}
      >
        ログアウト
      </button>
    </Modal>
  );
}
