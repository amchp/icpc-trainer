import { createClient } from "@libsql/client";
import { migrateDatabase, schema } from "@icpc-trainer/db";
import { drizzle } from "drizzle-orm/libsql";
import { Effect } from "effect";
import { expect, it, vi, onTestFinished } from "vitest";
import { candidatesSql, refreshModes, saveModesSql, verifiedMode } from "../../judges/contestHistoryRefresh.js";

const attempt = {
  id: 1, user_id: 1, username: "Solo", judge_id: "50", submitted_at: 111000, contest: "7", problem: "7A"
};
const entry = { id: 50, contestId: 7, creationTimeSeconds: 111, problem: { index: "A", name: "Task" }, verdict: "OK",
  author: { participantType: "VIRTUAL", startTimeSeconds: 100, teamId: 8, members: [{ handle: "solo" }] } };

it("requires the judge's clock, owner, exact submission and final verdict", () => {
  expect(verifiedMode(attempt, entry)).toMatchObject({ mode: "VIRTUAL", start: 100, team: 8 });
  expect(verifiedMode(attempt, { ...entry, author: { ...entry.author, participantType: "OUT_OF_COMPETITION" } }))
    .toMatchObject({ mode: "OUT_OF_COMPETITION", start: null, team: null });
  for (const change of [{ username: "other" }, { judge_id: "51" }, { submitted_at: 110000 }, { contest: "8" }, { problem: "7B" }])
    expect(verifiedMode({ ...attempt, ...change }, entry)).toBeUndefined();
  for (const change of [{ ghost: true }, { startTimeSeconds: 112 }, { startTimeSeconds: undefined }])
    expect(verifiedMode(attempt, { ...entry, author: { ...entry.author, ...change } })).toBeUndefined();
  expect(verifiedMode(attempt, { ...entry, verdict: "TESTING" })).toBeUndefined();
});

it("refreshes eligible attempts once without seeding sync cursors or overwriting concurrent changes", async () => {
  const db = createClient({ url: ":memory:" });
  onTestFinished(() => { db.close(); vi.unstubAllGlobals(); });
  await Effect.runPromise(migrateDatabase(drizzle(db, { schema })));
  await db.executeMultiple(`
    insert into users(id, username, judge, created_at, updated_at) values(1,'Solo','codeforces',0,0);
    insert into app_users(id, clerk_user_id, created_at, updated_at) values(1,'viewer',0,0);
    insert into app_user_judge_users values(1,1,'profile',0,0);
    insert into contests(id, judge_id, judge, name, link, created_at, updated_at) values(1,'7','codeforces','test','#',0,0);
    insert into problems(id, judge_id, judge, link, contest_id, solves, rating, created_at, updated_at)
      values(1,'7A','codeforces','#',1,0,0,0,0);
    insert into submissions values(1,'50','codeforces',1,1,'AC',111000,0,0);
    insert into user_contest_states(user_id,contest_id,submission_count,accepted_count,simulated,updated_at) values(1,1,2,1,1,0);
  `);
  const get = vi.fn(async () => Response.json({ status: "OK", result: [entry] }));
  vi.stubGlobal("fetch", get);
  const options = { after: 0, limit: 1, apply: true };
  get.mockResolvedValueOnce(Response.json({ comment: "handle not found" }, { status: 400 }));
  expect(await refreshModes(db, options)).toMatchObject({ unmatched: 1, saved: 0 });
  get.mockResolvedValueOnce(Response.json({ comment: "Call limit exceeded" }, { status: 429 }));
  await expect(refreshModes(db, options)).rejects.toThrow("Codeforces history unavailable");
  expect(await refreshModes(db, { ...options, apply: false })).toMatchObject({ matched: 1, saved: 0 });
  expect(await refreshModes(db, options)).toMatchObject({ saved: 1 });
  expect(await refreshModes(db, options)).toMatchObject({ requests: 0 });
  await db.execute("update contest_submission_modes set checked_at = 0");
  expect(await refreshModes(db, options)).toMatchObject({ requests: 1, saved: 1 });
  expect((await db.execute("select * from judge_submission_history")).rows).toHaveLength(0);
  const verified = verifiedMode(attempt, entry)!;
  const write = (start: number) => db.execute({ sql: saveModesSql, args: [Date.now() + 10000, JSON.stringify([{ ...verified, start }])] });
  expect((await write(101)).rowsAffected).toBe(0);
  expect((await db.execute("select * from contest_submission_modes")).rows[0]).toMatchObject({ virtual_start_seconds: 100 });
  await db.execute("update submissions set submitted_at = 112000");
  expect((await write(100)).rowsAffected).toBe(0);
  expect((await db.execute("select * from contest_submission_modes")).rows).toHaveLength(0);
  await db.execute("update user_contest_states set simulated = 0");
  expect((await db.execute({ sql: candidatesSql, args: [0, Date.now()] })).rows).toHaveLength(0);
});
