import type { Game } from "./types";
import { A, assets, carrying, closedStatements } from "./accounting";
import { auditYenGroupBasis } from "./yenGroupBasis";
import { auditFieldStaffWorld, economyScale } from "./fieldStaff";
import { auditFacilityCohortWorld } from "./facilityCohorts";
import { yenEquipmentSummary } from "./yenEquipment";
import { sumMoney, subtractMoney } from "./money";
import { validateYenCompanyRefs } from "./startups";
import { yenScaleProfile } from "./yenScaleProfile";
import { verifyCurrentYenContract } from "./yenContractSuccession";

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}

// Only explicitly marked integration saves. Public restore continues to reject
// yen worlds until the normal game loop and every money view are connected.
export function auditYenCheckpoint(g: Game) {
  const home = g.companies.length;
  check(
    g.moneyUnit === "JPY" &&
      economyScale(g) === "expanded-v1" &&
      typeof g.id === "string" &&
      g.id.length &&
      typeof g.name === "string" &&
      g.name.length &&
      Array.isArray(g.history) &&
      Number.isSafeInteger(g.seed) &&
      g.seed >= 0 &&
      g.seed <= 0xffffffff &&
      !g.homeView &&
      (g.controlledId == null || g.controlledId === home),
    "円保存には拡張世界の正本と乱数状態が必要です",
  );
  const mass=g.yenPopulation!==undefined;
  check(g.yenMatureSeed===undefined||(mass&&g.yenMatureSeed===true),"円成熟世界版が不正です");
  check(!mass||(Number.isSafeInteger(g.yenPopulation)&&g.yenPopulation!>0),"円量産人口が不正です");
  const validateProfile=(p:import("./types").Item)=>{
    check(mass?p.yenMassProfile==="mass-v1":p.yenMassProfile===undefined,"円量産品目版が一致しません");
    if(mass)yenScaleProfile(p);
  };
  const { a } = auditYenGroupBasis(g);
  validateYenCompanyRefs(g);
  auditFieldStaffWorld(g);
  auditFacilityCohortWorld(g);
  const assigned = new Set<number>(),
    units = new Set<object>(),
    items = new Set<object>();
  for (const [i, b] of a.books.entries()) {
    const f = g.economy.firms[i],
      business = f?.business;
    if (f)
      check(
        f.assets === assets(b.balance, "JPY") &&
          f.debt === subtractMoney(-b.balance[A.Loan], b.internalDebt ?? 0),
        "円保存の実資産・債務が不一致です",
      );
    yenEquipmentSummary(b);
    if (!b.closed) closedStatements(b, 1);
    const inventory = i === home ? g.items : Object.values(business!.inventory);
    const total = sumMoney(
      inventory.map((p) => {
        validateProfile(p);
        const cost = carrying(p, "JPY"),
          qty = p.qty ?? 0;
        check(
          !items.has(p) &&
            Number.isSafeInteger(p.price) &&
            p.price > 0 &&
            (p.yenProcessing===undefined||(Number.isSafeInteger(p.yenProcessing)&&p.yenProcessing>0)) &&
            Number.isSafeInteger(p.deferred ?? 0) &&
            (qty ? (p.deferred ?? 0) <= cost : !p.deferred),
          "円保存の品目・原価・繰延が不正です",
        );
        items.add(p);
        for (const lots of [p.origins, p.batches]) {
          if (lots)
            check(
              lots.every((l) => Number.isSafeInteger(l.qty) && l.qty > 0) &&
                sumMoney(lots.map((l) => l.qty)) <= qty,
              "円保存の在庫内訳が不正です",
            );
        }
        return cost;
      }),
    );
    check(total === b.balance[A.Inventory], "円保存の在庫元帳が不一致です");
    const staff = (id: number) => {
      const person = g.people[id],
        p = g.economy.profiles[id];
      check(
        Number.isSafeInteger(id) &&
          person &&
          p &&
          !p.retired &&
          p.executive == null &&
          !assigned.has(id) &&
          (i === home
            ? person.hired && p.employer == null
            : !person.hired && p.employer === i),
        "円保存の人員が重複または所属不明です",
      );
      assigned.add(id);
    };
    for (const u of i === home ? g.units : business!.units) {
      check(
        !units.has(u) &&
          !(u.task && u.vacancy) &&
          (!u.task || u.task.role === u.role) &&
          (!u.vacancy || u.vacancy.role === u.role),
        "円保存のユニットが重複または役割不一致です",
      );
      units.add(u);
      u.ids.forEach(staff);
    }
    for (const o of i === home ? g.economy.groups : business!.groups)
      if (o.manager != null) staff(o.manager);
  }
  for (const [i, p] of g.people.entries()) {
    const profile = g.economy.profiles[i];
    check(
      Number.isSafeInteger(p.salary) &&
        p.salary >= 0 &&
        !(p.hired && profile.employer != null),
      "円保存の給与・所属が不正です",
    );
  }
  const ids = new Set<number>();
  for (const c of g.economy.contracts) {
    check(
      Number.isSafeInteger(c.id) &&
        !ids.has(c.id) &&
        [c.count, c.price, c.due, c.delivered, c.amount, c.profit].every(
          Number.isSafeInteger,
        ),
      "円保存の契約記録が不正です",
    );
    ids.add(c.id);
    if (c.status === "active" || c.status === "pending")
      verifyCurrentYenContract(g, c);
  }
}
