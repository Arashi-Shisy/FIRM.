export const roles = ["開発", "生産", "営業", "小売", "採用", "広報"];
export const groups = {
  情報機器: "スマートフォン ノートPC デスクトップPC",
  家電: "冷蔵庫 洗濯機 TV 掃除機",
  アパレル: "アウター トップス ボトムス 靴",
  化学: "食器用洗剤 洗濯洗剤 コスメ",
  自動車: "コンパクトカー SUV セダン スーパーカー",
};
export const mats = ["電子部品", "鋼材", "繊維", "化学原料", "合金"];
const rand = (n) => Math.floor(Math.random() * n);
export function world() {
  let items = mats.map((name, i) => ({ name, price: 4 + i, mat: true, q: 60 }));
  Object.values(groups).forEach((list, i) =>
    list
      .split(" ")
      .forEach((name, j) =>
        items.push({
          name,
          price: (i === 4 ? 70 : 18) + j * 3 + i,
          input: i,
          q: 60,
        }),
      ),
  );
  let people = Array.from({ length: 48 }, (_, i) => ({
    name:
      "佐藤 鈴木 高橋 吉田 清水 林 山本 森".split(" ")[i % 8] +
      " " +
      "葵 智也 玲奈 陽太 凛 結衣".split(" ")[Math.floor(i / 8)],
    skills: roles.map(() => 30 + rand(70)),
    salary: 3 + rand(4),
  }));
  return {
    id: crypto.randomUUID(),
    week: 1,
    cash: 1000,
    debt: 0,
    brand: 0,
    stock: 100,
    people,
    items,
    units: [],
    history: [],
    companies: [
      "東都物産",
      "北辰商事",
      "青葉産業",
      "大和流通",
      "中央貿易",
      "京浜商会",
    ].map((name) => ({ name, rate: 95 + rand(11) })),
  };
}
export function skill(g, u) {
  return Math.round(
    u.ids.reduce((s, id) => s + g.people[id].skills[u.role], 0) /
      Math.sqrt(u.ids.length),
  );
}
export function assign(g, u, t) {
  if (u.task) throw Error("先に割当を解除してください");
  if (u.role === 2 && t.buy && g.items[t.item].own)
    throw Error("自社製品は仕入れできません");
  u.task = t;
  u.status = "次週から稼働";
}
export function quote(g, t) {
  let p = g.items[t.item];
  return Math.round(
    ((p.price * g.companies[t.company].rate) / 100) *
      (t.buy ? 1 : 0.92 + (p.q - 60) / 200 + (p.ad || 0) / 200 + g.brand / 500),
  );
}
export function advance(g) {
  let before = g.cash,
    sales = 0,
    wages = g.people.reduce((a, p) => a + (p.hired ? p.salary : 0), 0),
    interest = Math.ceil(g.debt * 0.002);
  g.cash -= wages + interest;
  const pay = (n) => {
    if (g.cash < n) return false;
    g.cash -= n;
    return true;
  };
  function run(u) {
    let t = u.task,
      s = skill(g, u),
      p = g.items[t.item],
      cap = 3 + Math.floor(s / 12);
    if (t.done) return "完了・解除待ち";
    switch (u.role) {
      case 0: {
        if (!pay(12)) return "開発費不足";
        t.progress = (t.progress || 0) + Math.round(10 + s * 0.38);
        if (t.progress < 100) return "開発 " + t.progress + "%";
        if (p.own) {
          p.q += Math.max(1, Math.round(s / 10));
          p.version++;
        } else
          g.items.push({
            ...p,
            name: t.name,
            category: p.name,
            own: true,
            input: t.input,
            q: 40 + Math.round(s * 0.6),
            qty: 0,
            version: 1,
            ad: 0,
          });
        t.done = true;
        return "開発完了";
      }
      case 1: {
        let a = g.items[p.input],
          n = a ? Math.min(cap, a.qty || 0) : cap;
        if (!n) return "投入在庫なし";
        if (a) a.qty -= n;
        else if (!pay(n * 2)) return "生産費不足";
        p.qty = (p.qty || 0) + n;
        p.batch = Math.round(
          ((p.batch || 0) * (p.qty - n)) / p.qty + (s * n) / p.qty,
        );
        return n + " 個 生産";
      }
      case 2: {
        let n = Math.min(cap, t.count, t.buy ? Infinity : p.qty || 0),
          sum = n * quote(g, t);
        if (!n) return "販売在庫なし";
        if (t.buy) {
          if (!pay(sum)) return "仕入資金不足";
          p.qty = (p.qty || 0) + n;
        } else {
          p.qty -= n;
          g.cash += sum;
          sales += sum;
        }
        return (t.buy ? "仕入 " : "売却 ") + n + " 個 / " + sum + "万円";
      }
      case 3: {
        let total = 0;
        for (let id of t.list) {
          let a = g.items[id],
            n = Math.min(
              a.qty || 0,
              Math.max(
                1,
                Math.floor(
                  (cap +
                    g.brand / 10 +
                    (a.ad || 0) +
                    a.q / 20 +
                    (a.batch || 0) / 50) *
                    (1.65 - t.rate / 100),
                ),
              ),
            );
          total += n * Math.round((a.price * t.rate) / 100);
          a.qty = (a.qty || 0) - n;
        }
        sales += total;
        g.cash += total;
        return "店頭売上 " + total + "万円";
      }
      case 4: {
        let a = g.people
          .filter((x) => !x.hired && !x.known)
          .slice(0, 1 + Math.floor(s / 30));
        a.forEach((x) => (x.known = true));
        return a.length + " 名を調査";
      }
      case 5: {
        if (!pay(5)) return "広報費不足";
        let n = Math.ceil(s / 15);
        if (t.mode === 0) p.ad = Math.min(30, (p.ad || 0) + n);
        if (t.mode === 1) g.brand = Math.min(100, g.brand + n);
        if (t.mode === 2) {
          g.stock += n;
          g.items
            .filter((x) => x.own)
            .forEach((x) => (x.ad = Math.min(30, (x.ad || 0) + n)));
          return "製品・株式市場に発信「" + t.message + "」";
        }
        return t.mode === 0 ? "広告効果 " + p.ad : "ブランド " + g.brand;
      }
    }
  }
  let active = g.units.filter((u) => u.task);
  const order = (u) => [0, 2, u.task.buy ? 1 : 3, 4, 0, 0][u.role];
  active.sort(
    (a, b) =>
      order(a) - order(b) ||
      Number(!!g.items[a.task.item]?.own) - Number(!!g.items[b.task.item]?.own),
  );
  for (let u of active) u.status = run(u);
  g.items.forEach((p) => {
    if (p.ad) p.ad--;
  });
  g.companies.forEach(
    (c) => (c.rate = Math.min(110, Math.max(90, c.rate + rand(7) - 3))),
  );
  let net = g.cash - before;
  g.stock = Math.max(1, g.stock + Math.sign(net));
  g.history.push({
    week: g.week++,
    cash: g.cash,
    sales,
    wages,
    interest,
    net,
    stock: g.stock,
    log: active.map((u) => u.name + "　" + u.status),
  });
}
