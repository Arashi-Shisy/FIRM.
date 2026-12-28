import "./style.css";
import { world, roles, skill, advance, assign, quote, groups } from "./game";
import { createClient } from "@supabase/supabase-js";
import {
  createIcons,
  LayoutDashboard,
  Users,
  Boxes,
  Package,
  Landmark,
  ChartNoAxesCombined,
  Newspaper,
  Cloud,
  Play,
  FolderOpen,
  ArrowRight,
  Plus,
  Building2,
  CalendarDays,
  LogOut,
  ChevronRight,
  Activity,
  TrendingUp,
  BriefcaseBusiness,
  Store,
} from "lucide";
const icons = {
  LayoutDashboard,
  Users,
  Boxes,
  Package,
  Landmark,
  ChartNoAxesCombined,
  Newspaper,
  Cloud,
  Play,
  FolderOpen,
  ArrowRight,
  Plus,
  Building2,
  CalendarDays,
  LogOut,
  ChevronRight,
  Activity,
  TrendingUp,
  BriefcaseBusiness,
  Store,
};
const key = "sb_publishable_GbqwF7Y0zFFLyrKm4LhYgQ_iekdRN6q";
const db = key && createClient("https://zjodjfuhslajimpuienq.supabase.co", key);
let g,
  page = 0,
  index = 0;
const main = document.querySelector("main"),
  dialog = document.querySelector("dialog");
const esc = (v) =>
  String(v)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const money = (v) => v.toLocaleString() + " 万円",
  icon = (n) => (n ? `<i data-lucide="${n}"></i>` : "");
const btn = (label, action, ic = "", cl = "") =>
  `<button type=button class="${cl}" data-act="${action}">${icon(ic)}${label}</button>`;
const logo = '<strong class="logo"><b></b>FIRM<span>.</span></strong>';
const table = (titles, rows) =>
  `<div class=scroll><table><thead><tr>${titles
    .split(" ")
    .map((t) => "<th>" + t + "</th>")
    .join(
      "",
    )}</tr></thead><tbody>${rows.map((r) => "<tr>" + r.map((v) => "<td>" + v + "</td>").join("") + "</tr>").join("") || `<tr><td colspan=20>まだデータがありません</td></tr>`}</tbody></table></div>`;
const panel = (title, body, act = "") =>
  `<section><h3>${title}${act}</h3>${body}</section>`;
const draw = () => createIcons({ icons });
function modal(title, html, ok, fn) {
  dialog.innerHTML = `<form><h3>${title}${btn("×", "close")}</h3><article>${html}<div id=error></div></article>${ok ? `<footer><button class=primary>${ok}</button></footer>` : ""}</form>`;
  dialog.showModal();
  draw();
  dialog.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    let form = e.currentTarget;
    let data = Object.fromEntries(new FormData(form));
    e.submitter.disabled = true;
    try {
      await fn(data, form);
      if (dialog.contains(form)) {
        dialog.close();
        render();
      }
    } catch (err) {
      form.querySelector("#error").textContent = err.message;
    } finally {
      e.submitter.disabled = false;
    }
  };
}
const field = (name, label, type = "text", extra = "") =>
  `<label>${label}<input required name=${name} type=${type} maxlength=254 pattern=".*\\S.*" ${extra}></label>`;
const save = () => localStorage.setItem("firm:" + g.id, JSON.stringify(g));
function openGame(state) {
  g = state;
  page = 0;
  save();
  dialog.close();
  render();
}
function chart(data, labels) {
  let min = Math.min(...data),
    max = Math.max(...data),
    range = max - min || 1;
  let pts = data
    .map(
      (n, i) =>
        `${(i * 560) / (data.length - 1)},${158 - ((n - min) / range) * 140}`,
    )
    .join(" ");
  return `<div class=graph><svg viewBox="0 0 560 180" preserveAspectRatio="none"><polygon points="0,180 ${pts} 560,180" fill="#5186ed18"/><polyline points="${pts}" fill="none" stroke="#5186ed" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><div>${labels.map((x) => "<small>" + x + "</small>").join("")}</div></div>`;
}
const nav = [
    "経営概況",
    "人事・採用",
    "ユニット",
    "製品・在庫",
    "市場情報",
    "財務・銀行",
    "週次報告",
  ],
  symbols = [
    "LayoutDashboard",
    "Users",
    "Boxes",
    "Package",
    "ChartNoAxesCombined",
    "Landmark",
    "Newspaper",
  ];
function home() {
  let series = Array.from(
    { length: 108 },
    (_, i) =>
      1000 +
      Math.round(
        i * (2 + index) +
          36 * Math.sin(i * 0.18 + index) +
          15 * Math.sin(i * 0.68) +
          10 * Math.sin(i * 2.6) +
          18 * Math.cos(i * 0.31),
      ),
  );
  let last = series.at(-1);
  return `<header>${logo}<small>経営シミュレーション</small><aside></aside>${btn("クラウド", "cloud", "Cloud")}</header>
<div class=welcome><div class=launch><div class=eyebrow>BUSINESS SIMULATION</div>${logo}<p>会社を設立し、事業を育てよう。</p>
${btn("ニューゲーム" + icon("ChevronRight"), "new", "Play", "primary")}${btn("ロードゲーム" + icon("ChevronRight"), "load", "FolderOpen")}</div>
<section class=preview><h3>${icon("Activity")} 市場プレビュー<aside></aside><small>サンプル相場</small></h3>
<article><div class=tabs>${["総合指数", "情報機器", "家電", "自動車"].map((t, i) => btn(t, "tab:" + i, "", i === index ? "on" : "")).join("")}</div>
<h2>${last.toLocaleString()}.00 <em>▲ +${((last / series[0] - 1) * 100).toFixed(1)}%</em></h2>
${chart(series, ["1月", "3月", "5月", "7月", "9月", "11月", "12月"])}</article>
${table("始値 高値 安値 終値", [[series[0], Math.max(...series), Math.min(...series), last]])}</section></div>`;
}
function units() {
  return table(
    "ユニット 人数 能力 割当 直近の結果 操作",
    g.units.map((u, i) => [
      esc(u.name),
      u.ids.length,
      skill(g, u),
      esc(u.task?.label || "未割当"),
      esc(u.status || "待機中"),
      btn(
        u.task ? "解除" : "割当",
        (u.task ? "release:" : "task:") + i,
        "",
        u.task ? "" : "primary",
      ) + btn("編成", "team:" + i),
    ]),
  );
}
function screen() {
  let h = g.history,
    last = h.at(-1),
    staff = g.people.filter((x) => x.hired),
    idle = staff.filter((x) => !x.unit);
  let action = btn("ユニット新設", "team", "Plus", "primary");
  switch (page) {
    case 0: {
      let hint = !staff.length
        ? ["労働市場で最初の従業員を雇いましょう。", "採用へ", "go:1"]
        : !g.units.length
          ? ["従業員を選んでユニットを新設しましょう。", "新設へ", "team"]
          : g.units.some((u) => !u.task)
            ? [
                "未割当のユニットに仕事を割り当てましょう。",
                "ユニットへ",
                "go:2",
              ]
            : [
                "次週に進むと、割り当てた仕事が実行されます。",
                "次週へ",
                "next",
              ];
      return `<div class=hint>${icon("ArrowRight")} ${hint[0]}<aside></aside>${btn(hint[1], hint[2])}</div><div class=metrics>${[
        ["現預金", money(g.cash)],
        ["前週売上", money(last?.sales || 0)],
        ["前週収支", money(last?.net || 0)],
        ["従業員", staff.length + " 名"],
        ["企業ブランド", g.brand + " / 100"],
      ]
        .map(([l, v]) => `<section><small>${l}</small><h2>${v}</h2></section>`)
        .join("")}</div>
<div class=grid>${panel("現預金の推移　 /　万円", chart([1000, ...h.map((x) => x.cash), g.cash].slice(-14), ["過去13週以内", "現在"]))}
${panel("事業の始め方", "<article><b>素材販売</b><p>生産で素材を作り、営業で他社へ売却。</p><b>小売</b><p>営業で仕入れ、小売店舗に商品を登録。</p><b>製造</b><p>開発後、必要な素材を仕入れて生産。別の営業で出荷。</p></article>")}</div>${panel("ユニット稼働状況", units(), action)}`;
    }
    case 1:
      return (
        panel(
          "従業員　" + staff.length + " 名　／　未配属 " + idle.length + " 名",
          table(
            "氏名 所属 週給 " + roles.join(" "),
            staff.map((p) => [
              esc(p.name),
              esc(p.unit || "未配属"),
              money(p.salary),
              ...p.skills,
            ]),
          ),
          action,
        ) +
        panel(
          "労働市場　｜　採用ユニットで候補者の能力を調査できます",
          table(
            "氏名 週給 " + roles.join(" ") + " 操作",
            g.people.flatMap((p, i) =>
              p.hired
                ? []
                : [
                    [
                      esc(p.name),
                      money(p.salary),
                      ...p.skills.map((v) => (p.known ? v : "—")),
                      btn("雇用", "hire:" + i),
                    ],
                  ],
            ),
          ),
        )
      );
    case 2:
      return (
        panel("ユニット一覧", units(), action) +
        panel(
          "仕事の種類",
          table(
            "部門 担当範囲",
            roles.map((r, i) => [
              r,
              [
                "自社製品の開発・改良",
                "素材・製品の生産",
                "1社から仕入れ、または1社へ売却",
                "複数の商品を扱う1店舗の運営",
                "労働市場の調査",
                "製品広告・企業広告・IR",
              ][i],
            ]),
          ),
          btn("従業員を雇う", "go:1", "Users"),
        )
      );
    case 3:
      return panel(
        "製品・在庫",
        table(
          "品目 区分 在庫 基準価格 品質 生産技能 広告効果 生産に必要なもの",
          g.items.map((p) => [
            esc(p.name),
            p.mat
              ? "素材"
              : p.own
                ? esc(p.category) + " v" + p.version
                : "他社製品",
            p.qty || 0,
            money(p.price),
            p.q,
            p.batch || "—",
            p.ad || 0,
            p.mat
              ? "2 万円"
              : p.own
                ? esc(g.items[p.input].name) + " × 1"
                : "仕入のみ",
          ]),
        ),
      );
    case 4:
      return (
        panel(
          "取引先　｜　基準価格に対する今週の相場",
          table(
            "企業名 価格倍率",
            g.companies.map((c) => [esc(c.name), c.rate + "%"]),
          ),
        ) +
        panel(
          "株式市場　｜　自社株価指数 " + g.stock,
          chart([100, ...h.map((x) => x.stock), g.stock].slice(-14), [
            "過去13週以内",
            "現在",
          ]),
        ) +
        panel(
          "市場への発信",
          table(
            "週 IR",
            h.flatMap((x) =>
              x.log
                .filter((l) => l.includes("市場に発信"))
                .map((l) => [x.week, esc(l)]),
            ),
          ),
        )
      );
    case 5:
      return (
        panel(
          "銀行",
          `<article>現預金　${money(g.cash)}　 借入残高　${money(g.debt)}　 週利 0.2%（万円単位で切り上げ）<p>借入限度額 5,000 万円</p>${btn("借り入れる", "loan", "", "primary")}${btn("返済する", "repay")}</article>`,
        ) +
        panel(
          "資金繰り　｜　今週の給与 " +
            money(staff.reduce((a, p) => a + p.salary, 0)),
          table(
            "週 売上 給与 利息 収支 期末現金",
            h
              .slice()
              .reverse()
              .map((x) => [
                x.week,
                ...[x.sales, x.wages, x.interest, x.net, x.cash].map(money),
              ]),
          ),
        )
      );
    case 6:
      return h.length
        ? h
            .slice()
            .reverse()
            .map((x) =>
              panel(
                "第 " +
                  x.week +
                  " 週　売上 " +
                  money(x.sales) +
                  "　収支 " +
                  money(x.net),
                "<article>" + x.log.map(esc).join("<br>") + "</article>",
              ),
            )
            .join("")
        : "次週に進むと報告が届きます。";
  }
}
function render() {
  main.innerHTML = !g
    ? home()
    : `<header>${logo}<b>${esc(g.name)}</b><aside></aside>${icon("CalendarDays")} 第 ${g.week} 週 <strong>${money(g.cash)}</strong>${btn("次週へ", "next", "Play", "primary")}</header><div class=shell><nav>${nav.map((n, i) => btn(n, "go:" + i, symbols[i], page === i ? "on" : "")).join("")}<aside></aside><small>端末に自動保存</small>${btn("クラウド", "cloud", "Cloud")}${btn("タイトルへ", "exit", "LogOut")}</nav><div class=content><h1>${nav[page]}</h1>${g.cash < 0 ? "<p class=warn>資金不足です。財務・銀行から借り入れできます。</p>" : ""}${screen()}</div></div>`;
  draw();
}
function select(name, label, arr) {
  return `<label>${label}<select required name=${name}>${arr.map((v, i) => (v == null ? "" : `<option value="${i}">${esc(v)}</option>`)).join("")}</select></label>`;
}
const checks = (list, chosen = []) =>
  "<div class=checks>" +
  list
    .map((l, i) =>
      l
        ? `<label><input name=ids type=checkbox value=${i} ${chosen.includes(i) ? "checked" : ""}> ${esc(l)}</label>`
        : "",
    )
    .join("") +
  "</div>";
function selected(form) {
  let ids = new FormData(form).getAll("ids").map(Number);
  if (!ids.length) throw Error("1つ以上選択してください");
  return ids;
}
function team(i) {
  let u = g.units[i];
  let list = g.people.map((p) =>
    p.hired && (!p.unit || p.unit === u?.name)
      ? p.name + "　" + p.skills.join(" / ")
      : null,
  );
  if (!list.some(Boolean))
    return modal("未配属の従業員が必要です", btn("人事・採用へ", "go:1"));
  modal(
    esc(u?.name || "") || "ユニット新設",
    (u ? "" : select("role", "部門", roles)) +
      "<p>メンバー　｜　" +
      roles.join(" / ") +
      "</p>" +
      checks(list, u?.ids),
    u ? "編成を更新" : "新設",
    (d, f) => {
      let ids = selected(f);
      if (!u) {
        let role = +d.role;
        u = {
          name:
            roles[role] +
            " " +
            (g.units.filter((x) => x.role === role).length + 1),
          role,
        };
        g.units.push(u);
      }
      u.ids?.forEach((id) => (g.people[id].unit = null));
      u.ids = ids;
      ids.forEach((id) => (g.people[id].unit = u.name));
      page = 2;
      save();
    },
  );
}
function task(u) {
  let items = g.items,
    all = items.map((p) => p.name + "　(" + (p.qty || 0) + " 個)"),
    mode = ["製品広告", "企業広告", "IR発信"];
  let products = items.map((p, i) => (p.mat ? null : all[i]));
  let html = [
    select("group", "大カテゴリ", [...Object.keys(groups), "自社製品の更新"]) +
      "<div id=spec></div><p>開発費 12 万円 / 週。進捗が100%になると完了します。</p>",
    select(
      "item",
      "生産品目",
      items.map((p) =>
        p.mat || p.own
          ? p.name + " ← " + (p.mat ? "2 万円" : items[p.input].name + " × 1")
          : null,
      ),
    ),
    select(
      "company",
      "取引先",
      g.companies.map((c) => c.name),
    ) +
      select("buy", "取引", ["売却", "仕入"]) +
      select("item", "品目", all) +
      field(
        "count",
        "週あたりの上限（個）",
        "number",
        "min=1 max=999 value=10",
      ) +
      "<p id=price></p>",
    field("name", "店舗名") +
      field(
        "rate",
        "販売価格（基準価格の %）",
        "number",
        "min=100 max=160 value=130",
      ) +
      "<p>取扱商品（複数選択可）</p>" +
      checks(products),
    "未調査の採用候補者を毎週調査し、全6部門の能力を公開します。",
    select("mode", "広報活動（5 万円 / 週）", mode) + "<div id=spec></div>",
  ][u.role];
  modal(esc(u.name) + "　タスク割当", html, "割り当てる", (d, f) => {
    let t = {
      item: +d.item,
      input: +d.input,
      name: d.name?.trim(),
      company: +d.company,
      buy: d.buy === "1",
      count: +d.count,
      rate: +d.rate,
      mode: +d.mode,
      message: d.message,
    };
    let p = items[t.item];
    switch (u.role) {
      case 0:
        if (!p) throw Error("更新できる自社製品がありません");
        if (
          !p.own &&
          (items.some((x) => x.name === t.name) ||
            g.units.some((x) => x.task?.name === t.name))
        )
          throw Error("使用済みの名前です");
        t.label = p.own ? p.name + " 改良" : t.name + " 開発";
        break;
      case 1:
        t.label = p.name + " 生産";
        break;
      case 2:
        t.label =
          g.companies[t.company].name +
          " / " +
          p.name +
          (t.buy ? " 仕入" : " 売却");
        break;
      case 3:
        t.list = selected(f);
        t.label =
          t.name + " / " + t.list.map((id) => items[id].name).join("・");
        break;
      case 4:
        t.label = "候補者調査";
        break;
      case 5:
        t.label = mode[t.mode] + " " + (p?.name || t.message || "");
    }
    assign(g, u, t);
    save();
  });
  let form = dialog.querySelector("form"),
    spec = form.querySelector("#spec");
  function change() {
    let d = Object.fromEntries(new FormData(form));
    if (u.role === 0) {
      let cats = Object.values(groups)[d.group]?.split(" ");
      spec.innerHTML =
        select(
          "item",
          cats ? "製品カテゴリ" : "改良対象",
          items.map((p) =>
            (cats ? cats.includes(p.name) : p.own) ? p.name : null,
          ),
        ) +
        (cats
          ? field("name", "製品名") +
            select("input", "投入素材・製品（1個使用）", all)
          : items.some((p) => p.own)
            ? ""
            : "先に自社製品を開発してください");
      if (cats) form.elements.input.value = d.group;
    }
    if (u.role === 2)
      form.querySelector("#price").textContent =
        "取引単価 " + money(quote(g, { ...d, buy: d.buy === "1" }));
    if (u.role === 5)
      spec.innerHTML = [
        select("item", "宣伝する製品", products),
        "企業ブランドを向上させます。",
        field("message", "市場へのメッセージ"),
      ][d.mode];
  }
  form.onchange = (e) => {
    if (["group", "mode"].includes(e.target.name) || u.role === 2) change();
  };
  change();
}
let slots = [];
const list = () =>
  slots
    .map((x, i) =>
      btn(
        esc(x.name) + "　 第 " + x.week + " 週　 " + money(x.cash),
        "open:" + i,
        "Building2",
      ),
    )
    .join("") || "セーブがありません";
async function cloud() {
  if (!db) return modal("クラウド", "公開用キーを設定してください");
  let {
    data: { session },
  } = await db.auth.getSession();
  if (!session)
    return modal(
      "クラウド",
      select("method", "操作", ["ログイン", "新規登録"]) +
        field("email", "メールアドレス", "email") +
        field("pass", "パスワード", "password", "minlength=6"),
      "続ける",
      async (d) => {
        let { data, error } = await db.auth[
          d.method === "1" ? "signUp" : "signInWithPassword"
        ]({ email: d.email, password: d.pass });
        if (error) throw error;
        if (data.session) await cloud();
        else
          modal(
            "メール確認",
            "確認メールのリンクを開き、ログインしてください。",
          );
      },
    );
  if (g)
    return modal(
      "クラウド保存",
      esc(session.user.email) +
        "<p>" +
        esc(g.name) +
        "　第 " +
        g.week +
        " 週</p>" +
        btn("ログアウト", "logout"),
      "クラウドに保存",
      async () => {
        let rev = g.rev || 0;
        let query = db.from("firm_saves");
        let { error } = await (
          rev
            ? query
                .update({ state: g, revision: rev + 1 })
                .eq("id", g.id)
                .eq("revision", rev)
            : query.insert({ id: g.id, state: g })
        )
          .select()
          .single();
        if (error)
          throw Error(
            "保存失敗。ログイン先とクラウドの最新版を確認してください。 " +
              error.message,
          );
        g.rev = rev + 1;
        save();
        modal("クラウド", "保存しました。");
      },
    );
  let { data, error } = await db.from("firm_saves").select();
  if (error) throw error;
  slots = data.map((x) => ({ ...x.state, rev: x.revision }));
  modal(
    "クラウドロード",
    "<p>読み込むと同じ会社の端末保存を置き換えます。</p>" +
      list() +
      btn("ログアウト", "logout"),
  );
}
document.addEventListener("click", async (e) => {
  let a = e.target.closest("[data-act]")?.dataset.act;
  if (!a) return;
  let [act, arg] = a.split(":"),
    i = Number(arg);
  try {
    switch (act) {
      case "tab":
        index = i;
        break;
      case "new": {
        let seed = world();
        return modal(
          "会社設立",
          "<p>世界を生成しました。初期資金は 1,000 万円です。</p>" +
            field("name", "会社名", "text", "autofocus"),
          "設立する",
          (d) => openGame({ ...seed, name: d.name.trim() }),
        );
      }
      case "load":
        slots = Object.keys(localStorage)
          .filter((k) => k.startsWith("firm:"))
          .map((k) => JSON.parse(localStorage[k]));
        return modal("ロードゲーム", list());
      case "open":
        return openGame(slots[i]);
      case "exit":
        g = null;
        break;
      case "close":
        return dialog.close();
      case "cloud":
        return await cloud();
      case "logout":
        await db.auth.signOut();
        dialog.close();
        break;
      case "go":
        dialog.close();
        page = i;
        break;
      case "next":
        advance(g);
        break;
      case "hire":
        g.people[i].hired = true;
        break;
      case "team":
        return team(i);
      case "release":
        return modal(
          "割当解除",
          "この仕事を停止します。進行中の開発は進捗を失います。",
          "解除する",
          () => {
            g.units[i].task = null;
            g.units[i].status = "待機中";
            save();
          },
        );
      case "task":
        return task(g.units[i]);
      case "loan":
      case "repay": {
        let loan = act === "loan",
          max = loan ? 5000 - g.debt : Math.min(g.debt, g.cash);
        if (max < 1)
          return modal(
            "銀行",
            loan ? "限度額に達しました" : "返済できる残高がありません",
          );
        return modal(
          loan ? "借入" : "返済",
          field(
            "amount",
            "金額（万円） 上限 " + max,
            "number",
            "min=1 max=" + max,
          ),
          "確定",
          (d) => {
            let value = d.amount * (loan ? 1 : -1);
            g.cash += value;
            g.debt += value;
            save();
          },
        );
      }
    }
    if (g) save();
    render();
  } catch (err) {
    modal("エラー", esc(err.message));
  }
});
render();
