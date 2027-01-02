import { A, openBook, closeBook, settle, post, carrying } from "./accounting";
import { field } from "./catalog";
import { committed } from "./entry";
import { auditYenGroupBasis } from "./yenGroupBasis";
import {
  addMoney,
  fromLegacyMan,
  mulDivMoney,
  sumMoney,
  assertMoney,
} from "./money";
import { appendYenEmptyEntity } from "./startups";
import { assertYenStockPrice } from "./stockPricing";
import { firmState } from "./business";
import {
  disposeYenFacility,
  disposeYenFacilityCohort,
  yenEquipmentSummary,
} from "./yenEquipment";
import { auditFieldStaffWorld } from "./fieldStaff";
import { auditFacilityCohortWorld } from "./facilityCohorts";
import type { Game } from "./types";

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}

// Same external founding capital as incorporate. The entry planner chooses
// a market separately; it never supplies the paid-in capital or a wallet.
export function startYenFirm(source: Game, founder: number, item: number) {
  const id = source.companies.length,
    person = source.people[founder],
    p = source.economy.profiles[founder];
  check(
    Number.isSafeInteger(founder) &&
      p?.founder &&
      person &&
      !person.hired &&
      person.unit == null &&
      !p.retired &&
      p.executive == null &&
      p.employer == null &&
      Number.isSafeInteger(p.age) &&
      p.age > 0 &&
      assertMoney(person.salary) >= 0 &&
      [p.management, p.knowledge, p.sense].every(Number.isFinite) &&
      p.management + p.knowledge + p.sense >= 205 &&
      !source.economy.firms.some(
        (f) => f.business?.management?.founder === founder,
      ) &&
      ![
        source.units,
        ...source.economy.firms.map((f) => f.business!.units),
      ].some((us) => us.some((u) => u.ids.includes(founder))) &&
      ![
        source.economy.groups,
        ...source.economy.firms.map((f) => f.business!.groups),
      ].some((os) => os.some((o) => o.manager === founder)),
    "円創業者の実所属または創業条件が不正です",
  );
  check(
    Number.isSafeInteger(item) && source.items[item] && !source.items[item].own,
    "円創業の対象市場が不明です",
  );
  const g = appendYenEmptyEntity(source, p.founder),
    e = g.economy,
    f = e.firms[id],
    x = e.exchange![id],
    profile = e.profiles[founder];
  const capital = fromLegacyMan(1000, "JPY");
  f.book = openBook(capital, 0, 0, 0, capital, "JPY");
  f.assets = capital;
  x.issued = x.founder = 10;
  f.price = x.price = mulDivMoney(capital, 1, x.issued, "round");
  assertYenStockPrice({ issued: x.issued, lot: x.lot ?? 1 }, x.price);
  profile.executive = id;
  profile.career.push("第" + g.week + "週 " + p.founder + " 創業");
  Object.assign(f.ceo, {
    person: founder,
    name: person.name,
    age: p.age,
    strategy: "成長投資",
  });
  f.business!.management = {
    specialty: field(g.items[item]),
    founder,
    entry: { stage: "準備", since: g.week, stalled: 0, attempts: 0 },
    events: [
      {
        week: g.week,
        market: item,
        text: p.founder + "を資本金1,000万円で創業",
      },
    ],
  };
  auditYenGroupBasis(g);
  return g;
}

// A solvent, independent founder-owned firm may wind down after its desks,
// employment and commitments have ended. A failed book uses windDown instead.
export function closeYenStartup(source: Game, id: number) {
  const { a, graph } = auditYenGroupBasis(source),
    old = source.economy.firms[id],
    business = old?.business,
    m = business?.management,
    x = a.stocks[id];
  check(
    Number.isSafeInteger(id) &&
      business &&
      m?.entry?.closing &&
      m.founder != null &&
      old.ceo.person === m.founder &&
      source.economy.profiles[m.founder].executive === id &&
      !business.direct &&
      id !== source.controlledId &&
      !x.listed &&
      x.founder > 0 &&
      x.founder === x.issued - x.treasury &&
      !old.book.closed &&
      old.book.failed == null &&
      !old.book.delta.some(Boolean) &&
      !old.book.balance[A.Unpaid] &&
      !old.book.balance[A.Securities] &&
      !graph.investments.get(id)?.length &&
      !business.units.length &&
      !business.groups.length &&
      !source.economy.profiles.some((p) => p.employer === id) &&
      !committed(source, id) &&
      !source.group?.moves.some((r) => r.from === id || r.to === id) &&
      !source.group?.loans.some(
        (l) => l.amount && (l.from === id || l.to === id),
      ),
    "円自主廃業の所有・所属・残存契約または未精算の依存があります",
  );
  const g = structuredClone(source),
    f = g.economy.firms[id],
    b = f.book,
    office = f.business!,
    owner = g.economy.exchange![id];
  auditFieldStaffWorld(g);
  auditFacilityCohortWorld(g);
  yenEquipmentSummary(b);
  settle(b);
  const state = firmState(g, id);
  for (const [, , spec] of [...b.equipment]) {
    check(spec, "用途不明の設備があります");
    disposeYenFacility(state, spec.key, spec.capacity > 10);
  }
  for (const c of [...(b.facilityCohorts ?? [])])
    disposeYenFacilityCohort(state, c.id, c.count);
  const items = Object.values(office.inventory);
  check(
    items.every((p) => !p.deferred && !p.weekly) &&
      sumMoney(items.map((p) => carrying(p, "JPY"))) === b.balance[A.Inventory],
    "円自主廃業の在庫が不正です",
  );
  post(b, A.Disposal, A.Inventory, b.balance[A.Inventory]);
  for (const p of items) {
    p.qty = 0;
    p.book = 0;
    delete p.origins;
    delete p.batches;
  }
  b.stock = {};
  post(b, A.Loan, A.Cash, -b.balance[A.Loan]);
  const amount = b.balance[A.Cash];
  check(amount >= 0, "自主廃業の返済資金が不足しています");
  owner.founderCash = addMoney(owner.founderCash, amount);
  owner.founder = 0;
  owner.treasury = owner.issued;
  post(b, A.Capital, A.Retained, -b.balance[A.Capital]);
  post(b, A.Retained, A.Treasury, b.balance[A.Treasury]);
  post(b, A.Retained, A.Cash, amount);
  closeBook(b, g.week);
  check(
    b.balance.every((n) => n === 0),
    "自主廃業後の残高が不一致です",
  );
  f.assets = f.debt = 0;
  b.failed = g.week;
  b.closed = true;
  const profile = g.economy.profiles[m.founder];
  delete profile.executive;
  profile.career.push(
    "第" + g.week + "週 " + g.companies[id].name + " 自主廃業",
  );
  (f.formerExecutives ??= []).push({
    ...f.ceo,
    reason: "自主廃業",
    retiredWeek: g.week,
  });
  delete f.ceo.person;
  const management = office.management!;
  delete management.entry!.closing;
  management.entry!.stage = "自主廃業";
  management.events.push({
    week: g.week,
    text: "自主廃業。残余財産" + amount + "円を分配",
  });
  auditYenGroupBasis(g);
  return g;
}
