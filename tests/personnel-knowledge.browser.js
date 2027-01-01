import assert from "node:assert/strict";
import { chromium } from "playwright";
import { preview, createServer } from "vite";
import { world, apply, advance } from "../src/engine/index.ts";
import {
  applicantAssessment,
  observationLabel,
  viewerCompany,
} from "../src/engine/personnelKnowledge.ts";
let g = world("人材開示検証", 42, "career-ui", { companies: 20 });
for (let i = 0; i < 2; i++)
  g = apply(g, { type: "hire", id: i, job: 1, salary: 12 });
for (let i = 0; i < 13; i++) advance(g);
const company = viewerCompany(g);
for (const [i, name, weeks] of [
  [0, "観測済社員", 13],
  [1, "未観測社員", 0],
]) {
  g.people[i].name = name;
  g.people[i].known = true; // Old save's blanket evaluation must not bypass masking.
  g.people[i].skills[1] = 80;
  const profile = g.economy.profiles[i];
  profile.assignments = weeks
    ? [
        {
          company,
          from: g.week - 13,
          to: g.week - 1,
          place: "班",
          job: "生産 / スマートフォン",
          active: 13,
        },
      ]
    : [];
  if (weeks)
    profile.reviews = [
      {
        company,
        quarterEnd: g.week - 1,
        lastWeek: g.week - 1,
        counts: { exceeded: 0, met: 9, below: 0, blocked: 4, unobserved: 0 },
        constraints: { "素材・供給": 4 },
      },
    ];
  profile.sense = 99;
  profile.growth = 100;
}
const applicant = g.people.findIndex(
  (p, i) =>
    !p.hired &&
    !g.economy.profiles[i].retired &&
    !g.economy.profiles[i].founder &&
    g.economy.profiles[i].employer == null &&
    g.economy.profiles[i].executive == null,
);
assert.ok(applicant >= 0);
g.people[applicant].name = "採用検証応募者";
g.economy.profiles[applicant].preference = 1;
g.people[applicant].known = true;
g.people[applicant].skills[1] = 77;
const expected = observationLabel(
  applicantAssessment(g, company, applicant, 1, 0),
);
const built = process.env.BUILT === "1";
const server = built
  ? await preview({
      base: "/FIRM/",
      preview: { host: "127.0.0.1", port: 5211 },
    })
  : await createServer({ server: { host: "127.0.0.1", port: 5211 } });
if (!built) await server.listen();
const browser = await chromium.launch(
  process.env.FIRM_BROWSER_EXECUTABLE
    ? {
        executablePath: process.env.FIRM_BROWSER_EXECUTABLE,
        args: ["--no-sandbox", "--disable-gpu"],
      }
    : process.platform === "win32"
      ? { channel: "msedge" }
      : {},
);
try {
  const p = await browser.newPage({ viewport: { width: 1180, height: 750 } }),
    errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(server.resolvedUrls.local[0]);
  await p.evaluate(
    ([id, json]) => localStorage.setItem("firm:" + id, json),
    [g.id, JSON.stringify(g)],
  );
  await p.getByRole("button", { name: "ロードゲーム", exact: true }).click();
  await p.locator("dialog .saveList section button").first().click();
  await p
    .getByRole("button", { name: "人事・採用", exact: true })
    .first()
    .click();
  const dialog = p.locator("dialog[open]");
  const open = async (name) => {
    await p
      .locator("tbody button.entity")
      .filter({ hasText: name })
      .first()
      .click();
    await dialog.locator(".skills").waitFor();
  };
  const close = async () =>
    dialog.getByRole("button", { name: "×", exact: true }).click();
  await open("観測済社員");
  assert.match(
    await dialog.innerText(),
    /キャリア志向 (専門|管理職|挑戦|安定)志向/,
  );
  assert.match(await dialog.locator(".skills").innerText(), /生産\s*80/);
  assert.match(await dialog.locator(".skills").innerText(), /開発\s*—/);
  assert.doesNotMatch(await dialog.innerText(), /センス|成長性/);
  assert.equal(
    await dialog.getByRole("button", { name: "評価", exact: true }).count(),
    0,
  );
  await dialog.getByRole("button", { name: "評価・待遇", exact: true }).click();
  assert.match(await dialog.innerText(), /期待通り/);
  assert.match(await dialog.innerText(), /素材・供給 4週/);
  await dialog.getByRole("button", { name: "経歴・功績", exact: true }).click();
  await dialog.getByText("担当履歴", { exact: true }).waitFor();
  await close();
  await open("未観測社員");
  assert.match(await dialog.locator(".skills").innerText(), /生産\s*—/);
  await close();
  await p.getByRole("button", { name: "給与見直し", exact: true }).click();
  await dialog.getByLabel("見直し方針").selectOption("2");
  assert.match(await dialog.innerText(), /週次給与増/);
  assert.match(await dialog.innerText(), /104万円/);
  assert.match(await dialog.innerText(), /次週の資金見通し/);
  await p.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  await dialog.getByRole("button", { name: "昇給を確定" }).click();
  await p.setViewportSize({ width: 1180, height: 750 });
  await p.getByRole("button", { name: "採用・経歴", exact: true }).click();
  await p.getByLabel("氏名を検索").fill("採用検証応募者");
  await open("採用検証応募者");
  assert.match(
    await dialog.innerText(),
    /キャリア志向 (専門|管理職|挑戦|安定)志向/,
  );
  const first = await dialog.locator(".skills").innerText();
  assert.ok(first.includes(expected), first);
  assert.doesNotMatch(await dialog.innerText(), /センス|成長性/);
  await close();
  await open("採用検証応募者");
  assert.equal(await dialog.locator(".skills").innerText(), first);
  await p.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  assert.deepEqual(errors, []);
  console.log(
    "人材開示：旧評価フラグ非依存・実働観測・採用査定固定・スマホ OK",
  );
} finally {
  await browser.close();
  await server.close();
}
