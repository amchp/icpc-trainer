import { DatabaseLive, DatabaseServiceTag, type DatabaseService } from "@icpc-trainer/db";
import { sql } from "drizzle-orm";
import { SQLiteAsyncDialect } from "drizzle-orm/sqlite-core";
import { Effect } from "effect";
import { expect, it, vi } from "vitest";

import { appRouter } from "../src/index.js";
import { createTestAppUser } from "./testAppUser.js";

// Generate the data inside SQLite so fixture construction stays out of the timings.
// Each of five profiles and four friends submitted to 300 overlapping rounds.
async function seed({ db }: DatabaseService, appUserId: number) {
  await db.run(sql`with recursive handles(id) as (values(1) union all select id+1 from handles where id < 9)
    insert into users (id, username, judge, created_at, updated_at)
    select id, 'handle-' || id, 'codeforces', 0, 0 from handles`);
  await db.run(sql`insert into app_user_judge_users (app_user_id, user_id, role, created_at, updated_at)
    select ${appUserId}, id, case when id <= 5 then 'profile' else 'friend' end, 0, 0 from users`);
  await db.run(sql`with recursive rounds(id) as (values(1) union all select id+1 from rounds where id < 1000)
    insert into contests (id, judge_id, judge, name, link, created_at, updated_at)
    select id, id, 'codeforces', 'Round ' || id, '/contest/' || id, 0, 0 from rounds`);
  await db.run(sql`with letters(i) as (values(0),(1),(2),(3),(4),(5),(6),(7),(8),(9))
    insert into problems (judge_id, judge, contest_id, name, link, rating, solves, solve_percentage, created_at, updated_at)
    select id || char(65+i), judge, id, 'Problem ' || i, link || '/' || i, 800+100*i, 100-i, 80-i, 0, 0
    from contests cross join letters order by id, i`);
  await db.run(sql`insert into problem_tags (problem_id, tag) select id, 'math' from problems`);
  await db.run(sql`insert into user_contest_states
      (user_id, contest_id, simulated, submission_count, accepted_count, distinct_problem_count, updated_at)
    select u.id, c.id, 1, 10, 5, 10, 0 from users u cross join contests c where (u.id + c.id) % 10 < 3`);
  await db.run(sql`insert into submissions
      (judge_id, judge, problem_id, user_id, status, submitted_at, created_at, updated_at)
    select s.user_id || '-' || p.id, p.judge, p.id, s.user_id, case when p.id % 2 = 1 then 'AC' else 'WA' end, 0, 0, 0
    from user_contest_states s join problems p on p.contest_id = s.contest_id`);
}

async function medianMs(read: () => Promise<unknown>) {
  await read();
  const samples = [];
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    await read();
    samples.push(performance.now() - start);
  }
  return samples.sort((a, b) => a - b)[2]!;
}

it("keeps repeat Problems reads fast with 10,000 problems and 27,000 submissions", async () => {
  await Effect.runPromise(Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    yield* Effect.promise(async () => {
      const appUser = await createTestAppUser(database);
      await seed(database, appUser.id);
      const caller = appRouter.createCaller({ database, appUser });
      const cold = await caller.findProblems.snapshot();
      expect(cold.catalog?.problems).toHaveLength(10_000);
      expect(cold.personal?.simulated).toHaveLength(700);
      expect(cold.personal?.friendCounts.slice(0, 2)).toEqual([1, 0]);
      const { catalog, statistics } = cold.versions;
      const refresh = () => caller.findProblems.snapshot({ catalog, statistics });
      const unchanged = () => caller.findProblems.snapshot(cold.versions);

      // A single batched statement could hide a full history scan. Check the
      // generated SQL separately so the spy doesn't affect the timed samples.
      const compile = vi.spyOn(SQLiteAsyncDialect.prototype, "sqlToQuery");
      try {
        expect(await refresh()).toEqual({ versions: cold.versions, personal: cold.personal });
        expect(compile).toHaveBeenCalled();
        for (const { value } of compile.mock.results) {
          expect(value.sql).not.toMatch(/\b(submissions|judge_submission_history)\b/i);
        }
        compile.mockClear();
        const team = await caller.findProblems.team();
        expect(team.members).toHaveLength(5);
        for (const member of team.members) expect(member.submissions).toHaveLength(3000);
        for (const { value } of compile.mock.results) {
          expect(value.sql).not.toMatch(/\b(submissions|judge_submission_history)\b/i);
        }
        console.info("Team picker JSON bytes", Buffer.byteLength(JSON.stringify(team)));
        compile.mockClear();
        expect(await unchanged()).toEqual({ versions: cold.versions });
        expect(compile).toHaveBeenCalled();
        for (const { value } of compile.mock.results) {
          expect(value.sql).not.toMatch(/\b(submissions|judge_submission_history|problems|problem_tags|bits)\b/i);
        }
      } finally {
        compile.mockRestore();
      }

      // Compare medians on the same runner to tolerate different CI machine speeds.
      const teamMs = await medianMs(() => caller.findProblems.team());
      const fullMs = await medianMs(() => Promise.all([caller.findProblems.overview(), caller.upsolving.overview()]));
      const refreshMs = await medianMs(refresh);
      const unchangedMs = await medianMs(unchanged);
      console.info("Problems API medians (ms)", { fullMs, refreshMs, unchangedMs, teamMs });
      expect(refreshMs, "cached catalog with fresh progress").toBeLessThan(fullMs / 10);
      expect(unchangedMs, "version check only").toBeLessThan(fullMs / 50);
    });
  }).pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));
}, 20_000);
