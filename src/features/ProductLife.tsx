import { expertise } from "../engine/design";
import { RelatedNews } from "./News";
import { ProductIcon } from "../components/Visual";
import { PersonLink } from "./Personnel";
import { CompanyLink } from "./Connections";
import { Periods } from "../components/Periods";
import {
  historyBounds,
  historyGroups,
  historySpan,
  historyWindow,
  spanLabel,
} from "../engine/history";
import { productPeriod } from "../engine/lifecycle";
import { useState, type ReactNode } from "react";
import { Chart, Table, useGame, money, Rating } from "../components/ui";
import { Directory } from "../components/Directory";
import {
  itemAt,
  visibleCatalogue,
  preparing,
  publicProduct,
  productState,
  type Ref,
  type Life,
  type Row,
  type Strategy,
} from "../engine/lifecycle";
import { direction, budgets } from "../engine/design";
import { gameDate as date } from "./display";
import { cutoff } from "../engine/stocks";
import { productStats } from "../engine/exchange";
import {
  launchCategory,
  launchInterest,
  launchChoiceBonus,
} from "../engine/launchPlanning";
import { launchAdvice } from "./advice";
import type { Game } from "../engine";

const display = (n: number | null | undefined, i: number) =>
  n == null
    ? "—"
    : i === 6
      ? n.toFixed(1) + "%"
      : i === 7
        ? n + "位"
        : i === 3 || i === 4
          ? money(n)
          : n.toLocaleString() + " 個";
const metrics = [
  "週",
  "生産数",
  "販売数",
  "売上",
  "粗利益",
  "在庫",
  "消費者販売数シェア",
  "市場順位",
];
function overview(g: Game, r: Ref) {
  const p = itemAt(g, r)!,
    l = p.life!,
    b = g.economy.firms[r.company]?.business;
  const stats = productStats(b ?? g, p);
  const row = l.rows.at(-1);
  return {
    "設計性能(点)": p.q,
    "実在庫品質(点)": !p.qty || p.quality == null ? "—" : Math.round(p.quality),
    生産数量倍率: Math.round((p.efficiency ?? 1) * 100) + "%",
    "設計基準単価(万円/個)": money(p.price),
    直販価格: l.price ? money(l.price) : "店舗別",
    ブランド: stats.brand,
    認知度: stats.awareness,
    シェア: display(row?.[6], 6),
    順位: display(row?.[7], 7),
  };
}
export function ProfileView({
  source,
  select,
  close,
  children,
  extraTabs = [],
}: {
  source: Ref;
  select: (r: Ref) => void;
  close: () => void;
  children: ReactNode;
  extraTabs?: { label: string; content: ReactNode }[];
}) {
  const { g } = useGame();
  const { company, sku } = source;
  const own = company === (g.controlledId ?? g.companies.length),
    p = itemAt(g, source)!,
    l = p.life!;
  const [tab, set] = useState(0);
  const ids = [...new Set(l.events.flatMap((e) => e.people ?? []))];
  const category = g.items.findIndex((x) => !x.own && x.name === p.category);
  const family = visibleCatalogue(g, company).filter(
    (r) => itemAt(g, r)?.life?.predecessor === sku,
  );
  const state = productState(p);
  const latest = l.rows.at(-1);
  const stats = overview(g, source);
  const summary = own ? l : l.published;
  const members = (people: number[]) =>
    people.map((i) => g.people[i]?.name ?? "不明").join("・");
  if (!own && preparing(p))
    return (
      <div className="product-life">
        {publicProduct(p) ? (
          <>
            <h3>{p.name}　発表済み</h3>
            <p>
              開発元　
              <CompanyLink id={company} />
            </p>
            <p>
              発表日　{date(l.launch!.announced!)}　発売予定　
              {l.launch!.scheduled == null ? "未定" : date(l.launch!.scheduled)}
            </p>
            <p>
              市場期待度　{Math.round(launchInterest(p, g.week) * 100)} / 100 点
            </p>
            <Table
              titles="設計性能(点) 基準価格(万円/個)"
              rows={[[p.q, money(p.price)]]}
            />
            <RelatedNews target={{ product: source }} />
          </>
        ) : (
          <p>未発表製品の情報は非公開です。</p>
        )}
      </div>
    );
  return (
    <div className="product-life">
      <div className="identity">
        <ProductIcon p={p} />
        <div>
          <strong>{p.name}</strong>　{p.category}　v{p.version ?? 1}　
          <span className={state === "販売可能" ? "enough" : "warn"}>
            {state}
          </span>
          <br /> 開発元　
          <CompanyLink id={company} />
          　発売{" "}
          {p.launched == null
            ? preparing(p)
              ? "未発売"
              : "不明"
            : date(p.launched)}
          {l.launch && (
            <>
              　開発完了 {date(l.launch.completed)}
              {l.launch.announced != null && (
                <>　発表 {date(l.launch.announced)}</>
              )}
              {own && l.launch.scheduled != null && (
                <>　発売予定 {date(l.launch.scheduled)}</>
              )}
            </>
          )}
        </div>
      </div>
      <div className="tabs detailTabs">
        {[
          "概要",
          "実績",
          "沿革",
          "比較",
          ...(own ? ["戦略"] : []),
          ...extraTabs.map((t) => t.label),
        ].map((label, i) => (
          <button
            type="button"
            className={tab === i ? "on" : ""}
            key={i}
            onClick={() => set(i)}
          >
            {label}
          </button>
        ))}
        <RelatedNews target={{ product: source }} />
      </div>
      {tab === 0 && (
        <>
          <p>
            開発・改良　
            {ids.length
              ? ids.map((id) => <PersonLink key={id} id={id} />)
              : "担当記録なし"}
          </p>
          {summary && (
            <p>
              累計販売 <b>{display(summary.total[2], 2)}</b>　累計売上{" "}
              <b>{display(summary.total[3], 3)}</b>　{!own && "（公表分）"}
            </p>
          )}
          {own && (
            <p>
              自社実効技術（関連込み・点）　{Math.round(expertise(g, p))} / 100
            </p>
          )}
          {l.focus != null && (
            <p>
              {direction(l.focus)}　開発投資 {budgets[l.effort ?? 1].name}
            </p>
          )}
          {l.predecessor != null && (
            <button
              type="button"
              onClick={() => select({ company, sku: l.predecessor! })}
            >
              先代　{itemAt(g, { company, sku: l.predecessor })?.name}
            </button>
          )}
          {family.map((r) => (
            <button type="button" key={r.sku} onClick={() => select(r)}>
              後継　{itemAt(g, r)?.name}
            </button>
          ))}
          <Table
            titles="直販価格 最新シェア 順位 最高シェア"
            rows={[
              [
                l.price ? money(l.price) : "店舗別",
                display(latest?.[6], 6),
                display(latest?.[7], 7),
                display(l.best[6], 6),
              ],
            ]}
          />
          <small>
            製品ブランドは企業ブランド＋製品別評判。認知度は人口比ではなく指標（ともに0〜100点）。
          </small>
          {!own && (
            <Table
              titles="設計性能(点) 実在庫品質(点) 生産数量倍率(%) 設計基準単価(万円/個) ブランド(点) 認知度(点)"
              rows={[
                [
                  <Rating value={p.q} />,
                  stats["実在庫品質(点)"],
                  stats.生産数量倍率,
                  money(p.price),
                  stats.ブランド,
                  stats.認知度,
                ],
              ]}
            />
          )}
          {children}
        </>
      )}
      {tab === 1 && <Results life={l} own={own} />}
      {tab === 2 && (
        <Directory
          limit={10}
          data={l.events
            .filter(
              (e) =>
                own ||
                (!e.private &&
                  (e.week <= cutoff(g.week) ||
                    !/(初販売|初生産|販売 .*突破)/.test(e.text))),
            )
            .reverse()}
          search={(e) => e.text + members(e.people ?? [])}
          titles="時期 出来事・担当者"
          row={(e) => [
            date(e.week),
            <div className="milestone">
              {e.text}
              {e.people && (
                <div>
                  {e.people.map((id) => (
                    <PersonLink key={id} id={id} />
                  ))}
                </div>
              )}
            </div>,
          ]}
        />
      )}
      {tab === 3 && <Compare source={source} select={select} />}
      {tab === 4 && own && (
        <Actions sku={sku} category={category} close={close} />
      )}
      {extraTabs[tab - (own ? 5 : 4)]?.content}
    </div>
  );
}
function Results({ life: l, own }: { life: Life; own: boolean }) {
  const { g } = useGame();
  const [index, plot] = useState(2);
  const data = own ? l : l.published;
  const rows = own ? l.rows : l.rows.filter((r) => r[0] <= cutoff(g.week));
  const [period, change] = useState(13);
  const [end, setEnd] = useState<number>();
  const weekly = index >= 6 ? l.rows : rows;
  const quarters = (l.quarters ?? []).filter(
    (r) => own || index >= 6 || r[0] <= cutoff(g.week),
  );
  const current = weekly.filter(
    (r) => r[0] > (quarters.at(-1)?.[0] ?? -Infinity),
  );
  const long = [
    ...quarters,
    ...historyGroups(current, (r) => r[0], 13).map(productPeriod),
  ];
  const latest = weekly.at(-1)?.[0] ?? long.at(-1)?.[0] ?? g.week;
  const first = Math.min(weekly[0]?.[0] ?? latest, long[0]?.[0] ?? latest);
  const bounds = historyBounds(period, first, latest, end);
  const span = historySpan(period, bounds, weekly[0]?.[0] ?? Infinity);
  const records =
    span === 1
      ? weekly
      : span === 13
        ? long
        : historyGroups(long, (r) => r[0], 52).map(productPeriod);
  const history = historyWindow(records, (r) => r[0], bounds);
  const values = history.filter((r) => r[index] != null);
  const last = history.at(-1);
  const toValue = (r: Row) => (index === 7 ? -r[index]! : r[index]!);
  return (
    <>
      <p>
        {date(l.since)} から集計　
        {own ? "" : "他社の生産・販売・財務は公表済みの週まで"}
      </p>
      <Table
        titles="指標 最新週 累計 最高週 記録週"
        rows={metrics.slice(1).map((label, k) => {
          const i = k + 1,
            stats = i >= 6 ? l : data;
          return [
            <button
              type="button"
              className={i === index ? "on" : ""}
              onClick={() => plot(i)}
            >
              {label}
            </button>,
            display((i >= 6 ? l.rows : rows).at(-1)?.[i], i),
            i === 5 || i === 7
              ? "対象外"
              : display(
                  i === 6 && l.volume
                    ? ((l.consumers ?? 0) * 100) / l.volume
                    : data?.total[i],
                  i,
                ),
            display(stats?.best[i], i),
            stats?.best[i] != null ? date(stats.bestWeek[i]) : "—",
          ];
        })}
      />
      <h3>
        {metrics[index]}　{display(last?.[index], index)}
      </h3>
      <Periods
        value={period}
        onChange={change}
        first={first}
        last={latest}
        end={end}
        onEnd={setEnd}
        grain={spanLabel(span)}
        longLabel={latest - first + 1 > 260 ? "全期間・年度" : "全期間・四半期"}
      />
      {values.length > 1 ? (
        <Chart
          data={values.map(toValue)}
          labels={[
            date(values[0][0]) + "　" + display(values[0][index], index),
            date(values.at(-1)![0]) +
              "　" +
              display(values.at(-1)![index], index),
          ]}
        />
      ) : (
        <p>記録が2期分揃うと推移を表示します。</p>
      )}
      <small>
        在庫は時点残高、順位は最高順位。販売は法人向け卸売と消費者向け店頭販売の合計。シェア・順位は消費者への販売数で集計。累計シェアは集計期間全体の販売数比。—は未集計・非公開または対象外。四半期・年度は数量・金額を合計し、在庫は期末、順位は期間最高位を表示。四半期シェアは週平均、年度シェアは保存された四半期値の平均（加重シェアではない）。
      </small>
      <Directory
        limit={6}
        data={history.slice().reverse()}
        titles={(span === 1 ? "対象週 " : "集計末週 ") + metrics[index]}
        search={(r) => date(r[0])}
        row={(r) => [date(r[0]), display(r[index], index)]}
      />
    </>
  );
}
function Compare({
  source,
  select,
}: {
  source: Ref;
  select: (r: Ref) => void;
}) {
  const { g } = useGame();
  const p = itemAt(g, source)!;
  const candidates = Array.from({ length: g.companies.length + 1 }, (_, i) =>
    visibleCatalogue(g, g.companies.length - i),
  )
    .flat()
    .filter(
      (r) =>
        (r.company !== source.company || r.sku !== source.sku) &&
        itemAt(g, r)?.category === p.category &&
        !preparing(itemAt(g, r)),
    );
  const [chosen, pick] = useState<Ref>();
  const other = chosen ?? candidates[0];
  if (!other) return <p>同じカテゴリに他の製品はありません。</p>;
  const a = overview(g, source),
    b = overview(g, other);
  const title = (r: Ref) => itemAt(g, r)!.name;
  return (
    <>
      <Directory
        limit={5}
        data={candidates}
        titles="比較対象 開発元"
        search={(r) => title(r) + (g.companies[r.company]?.name ?? g.name)}
        row={(r) => [
          <button
            type="button"
            className={
              r.company === other.company && r.sku === other.sku ? "on" : ""
            }
            onClick={() => pick(r)}
          >
            {title(r)}
          </button>,
          g.companies[r.company]?.name ?? g.name,
        ]}
      />
      <p>
        <b>{p.name}</b>　／　
        <button type="button" onClick={() => select(other)}>
          {title(other)} の詳細
        </button>
      </p>
      <small>
        自社は最新、他社の数量・財務は公表時点。消費者販売数シェアは前週。
      </small>
      <Table
        titles="指標 選択製品 比較対象"
        rows={Object.entries(a).map(([k, v]) => [k, v, b[k as keyof typeof b]])}
      />
    </>
  );
}
function Actions({
  sku,
  category,
  close,
}: {
  sku: number;
  category: number;
  close: () => void;
}) {
  const { g, open, dispatch } = useGame();
  const p = g.items[sku],
    l = p.life!;
  const pending = preparing(p);
  const [price, set] = useState(l.price ?? p.price),
    [confirm, ask] = useState<"stop" | "end">(),
    [error, warn] = useState("");
  const [weeks, setWeeks] = useState(
    l.launch?.scheduled == null
      ? launchCategory(p).weeks
      : Math.max(1, l.launch.scheduled - g.week),
  );
  const ready = pending ? launchAdvice(g, sku) : undefined;
  function send(action: Strategy["action"], price?: number, week?: number) {
    try {
      dispatch({ type: "product", action, item: sku, price, week });
      ask(undefined);
      warn("");
    } catch (e) {
      warn((e as Error).message);
    }
  }
  function pick(role: 0 | 1 | 2 | 3 | 5, label: string, next = false) {
    close();
    const target = next ? category : sku;
    open({
      kind: "pick",
      step: {
        target,
        category,
        specific: !next,
        role,
        label,
        predecessor: next ? sku : undefined,
        buy: false,
        test: (t) =>
          t.role === role &&
          (t.role === 3 ? t.list.includes(sku) : t.item === target) &&
          (t.role !== 0 || t.predecessor === (next ? sku : undefined)) &&
          (t.role !== 5 || t.mode === 0),
      },
    });
  }
  return (
    <>
      <h3>製品戦略</h3>
      {pending && (
        <>
          <p>
            <b>{productState(p)}</b>　初期在庫 {p.qty ?? 0} 個　発売予定{" "}
            {l.launch!.scheduled == null ? "未定" : date(l.launch!.scheduled)}
          </p>
          <p>
            発売前に生産・販売先の割当・価格の設定ができます。実際の販売・継続契約は発売後です。
          </p>
          <div className="tabs">
            <button
              type="button"
              disabled={l.launch!.announced != null}
              onClick={() => send("announce")}
            >
              {l.launch!.announced == null ? "製品を発表" : "発表済み"}
            </button>
            <button type="button" onClick={() => send("launch")}>
              今すぐ発売
            </button>
          </div>
          <div className="tabs">
            <label>
              発売予定（今から何週後）
              <input
                type="number"
                min={1}
                max={52}
                value={weeks || ""}
                onChange={(e) => setWeeks(+e.target.value)}
              />
            </label>
            <button
              type="button"
              disabled={
                !Number.isInteger(weeks) ||
                weeks < 1 ||
                weeks > 52 ||
                l.launch!.scheduled === g.week + weeks
              }
              onClick={() => send("schedule", undefined, g.week + weeks)}
            >
              発売予定を設定
            </button>
            {l.launch!.scheduled != null && (
              <button type="button" onClick={() => send("schedule")}>
                予約解除
              </button>
            )}
          </div>
          {ready && (
            <>
              <Table
                titles="実在庫(個) 販売枠目安(個/週) 初期在庫目安(個)"
                rows={[[p.qty ?? 0, ready.weekly, ready.target]]}
              />
              <p>
                <b>凪の助言：{ready.message.split("\n")[0]}</b>
              </p>
              <p>{ready.message.split("\n").slice(1).join(" ")}</p>
            </>
          )}
          {l.launch!.announced != null && (
            <p>
              市場期待度 {Math.round(100 * launchInterest(p, g.week))} / 100
              点　発売時の購入選択に一時反映。延期で低下します。
            </p>
          )}
          {!p.qty && (
            <small className="warn">
              在庫がありません。発売後に欠品する可能性があります。
            </small>
          )}
          <small>
            発表は任意です。発表後は製品広告を設定できます。発売予定を設定した場合、該当週の週送り開始時に販売解禁します。
          </small>
        </>
      )}
      <div className="tabs">
        {!pending && (
          <button type="button" onClick={() => pick(0, "後継製品の開発", true)}>
            後継製品を開発
          </button>
        )}
        {l.productionEnd == null && (
          <>
            {!pending && (
              <button type="button" onClick={() => pick(0, "改良")}>
                改良
              </button>
            )}
            <button type="button" onClick={() => pick(1, "生産")}>
              生産
            </button>
          </>
        )}
        {l.salesEnd == null && (
          <>
            {(!pending || l.launch?.announced != null) && (
              <button type="button" onClick={() => pick(5, "製品広告")}>
                広告
              </button>
            )}
            <button type="button" onClick={() => pick(2, "法人向け卸売")}>
              法人向け卸売を割当
            </button>
            <button type="button" onClick={() => pick(3, "店舗")}>
              店舗
            </button>
          </>
        )}
      </div>
      {!pending && !!launchChoiceBonus(p, g.week) && (
        <p>
          発売時の期待効果：購入選択の重み +
          {(launchChoiceBonus(p, g.week) * 100).toFixed(1)}%
        </p>
      )}
      {l.salesEnd == null && (
        <>
          <label>
            自社全店舗の直販価格（万円）　現在{" "}
            {l.price ? money(l.price) : "店舗別"}
            <input
              type="number"
              name="directPrice"
              min={1}
              value={price || ""}
              onChange={(e) => set(+e.target.value)}
            />
          </label>
          <button
            type="button"
            disabled={l.price === price}
            onClick={() => send("price", price)}
          >
            価格を変更
          </button>{" "}
          <button
            type="button"
            disabled={l.price == null}
            onClick={() => send("price")}
          >
            店舗別に戻す
          </button>
          <p>
            平均在庫原価（万円/個） {p.cost == null ? "—" : money(p.cost)}
            　設定後の粗利 / 個 {p.cost == null ? "—" : money(price - p.cost)}
          </p>
          <h3>供給と販売　｜　在庫 {p.qty ?? 0} 個</h3>
          {!pending &&
            (!confirm ? (
              <div className="tabs">
                {l.productionEnd == null && (
                  <button type="button" onClick={() => ask("stop")}>
                    生産終了
                  </button>
                )}
                <button type="button" onClick={() => ask("end")}>
                  販売終了
                </button>
              </div>
            ) : (
              <>
                <p className="warn">
                  {confirm === "stop"
                    ? "生産と改良を停止します。在庫の販売は継続できます。"
                    : "生産・改良・広告・卸売・直販を終了します。在庫と履歴は残ります。"}{" "}
                  関連する割当は解除され、元に戻せません。
                </p>
                <button type="button" onClick={() => send(confirm)}>
                  終了を確定
                </button>{" "}
                <button type="button" onClick={() => ask(undefined)}>
                  戻る
                </button>
              </>
            ))}
        </>
      )}
      {error && <p className="warn">{error}</p>}
    </>
  );
}
