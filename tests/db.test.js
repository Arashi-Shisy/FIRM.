import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
test("schema replay and save isolation", async () => {
  let db = new PGlite();
  await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql as $$select current_setting('app.uid')::uuid$$;
grant usage on schema auth to authenticated;`);
  let dir = "supabase/migrations/";
  for (let f of readdirSync(dir).sort())
    await db.exec(readFileSync(dir + f, "utf8").trim());
  const id = crypto.randomUUID();
  await db.exec(
    `insert into auth.users values ('${id}');set role authenticated; set app.uid='${id}';insert into firm_saves(id,state) values ('${id}','{"id":"${id}"}');`,
  );
  assert.equal((await db.query("select * from firm_saves")).rows.length, 1);
  const slot = crypto.randomUUID();
  await db.exec(
    `insert into firm_saves(id,state) values ('${slot}','{"id":"${slot}","world":"${id}"}')`,
  );
  const update = `update firm_saves set revision=2 where id='${slot}' and revision=1 returning revision`;
  assert.equal((await db.query(update)).rows.length, 1);
  assert.equal((await db.query(update)).rows.length, 0);
  assert.equal(
    (await db.query(`select revision from firm_saves where id='${id}'`)).rows[0]
      .revision,
    1,
  );
  await db.exec(`set app.uid='${crypto.randomUUID()}'`);
  assert.equal((await db.query("select * from firm_saves")).rows.length, 0);
  assert.equal(
    (await db.query("update firm_saves set revision=2 returning id")).rows
      .length,
    0,
  );
  await db.close();
});
