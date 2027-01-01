import { DatabaseLive, DatabaseServiceTag, schema } from "@icpc-trainer/db";
import { JUDGES, SUBMISSION_STATUSES as verdict, USER_TYPES } from "@icpc-trainer/shared";
import { Effect } from "effect";
import { expect, it } from "vitest";
import { appRouter } from "../src/index.js";
import { attachJudgeUser, createTestAppUser } from "./testAppUser.js";

it("scopes weekly activity to selected roster members, prioritizes timed history and shares personal problem status", async () => {
  const program = Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    yield* Effect.promise(async () => {
      const { db } = database;
      const owner = await createTestAppUser(database, "owner");
      const other = await createTestAppUser(database, "other");
      const judges = { validateCredentials: async () => undefined };
      const caller = appRouter.createCaller({ database, appUser: owner, judges });
      const second = appRouter.createCaller({ database, appUser: other, judges });
      await expect(appRouter.createCaller({ database, judges }).recap.roster()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
      const start = Date.UTC(2026, 1, 2), end = start + 86400000;
      const base = { createdAt: new Date(start), updatedAt: new Date(start), judge: JUDGES.Codeforces };
      const [me, friend, stranger, qoj] = await db.insert(schema.users).values([
        { ...base, username: "me" }, { ...base, username: "friend" }, { ...base, username: "stranger" },
        { ...base, username: "qoj", judge: JUDGES.Qoj }
      ]).returning();
      await attachJudgeUser(database, owner.id, me!.id, USER_TYPES.Profile);
      await attachJudgeUser(database, owner.id, friend!.id, USER_TYPES.Friend);
      await attachJudgeUser(database, owner.id, qoj!.id, USER_TYPES.Profile);
      await attachJudgeUser(database, other.id, stranger!.id, USER_TYPES.Profile);
      const contest = await db.insert(schema.contests).values({ ...base, judgeId: "5", name: "Cup", link: "#" }).returning().get();
      const problem = await db.insert(schema.problems).values({ ...base, judgeId: "5A", contestId: contest.id,
        link: "https://codeforces.com/contest/5/problem/A", name: "Rain", solves: 0, rating: 1200 }).returning().get();
      const record = { ...base, problemId: problem.id, status: verdict.WA, submittedAt: new Date(start) };
      await db.insert(schema.submissions).values([
        { ...record, userId: me!.id, judgeId: "1" }, { ...record, userId: me!.id, judgeId: "2" },
        { ...record, userId: stranger!.id, judgeId: "3" }, { ...record, userId: qoj!.id, judge: JUDGES.Qoj, judgeId: "4" }
      ]);
      const feed = { userId: me!.id, judgeContestId: "5", judgeProblemId: "5A", problemName: "Rain", status: verdict.TLE };
      await db.insert(schema.judgeSubmissionHistory).values([
        { ...feed, judgeId: "1", submittedAt: new Date(start + 1) },
        { ...feed, judgeId: "5", submittedAt: new Date(end), isPending: true },
        { ...feed, judgeId: "6", userId: friend!.id, submittedAt: new Date(start + 2), status: verdict.AC },
        { ...feed, judgeId: "7", userId: qoj!.id, judgeProblemId: "896", submittedAt: new Date(start + 3) },
        { ...feed, judgeId: "8", userId: friend!.id, submittedAt: new Date(end) }
      ]);
      const range = { start, end, members: [me!.id, friend!.id, stranger!.id, qoj!.id] };
      expect((await caller.recap.roster()).members).toMatchObject([
        { handle: "friend", latest: end }, { handle: "me", latest: start + 1 }, { handle: "qoj", latest: start + 3 }
      ]);
      expect(await caller.recap.activity(range)).toMatchObject([
        { id: "2", catalogId: problem.id, editable: true, solved: false }, { id: "1", status: "TLE" },
        { id: "6", handle: "friend", status: "AC" }, { id: "7", catalogId: null, editable: false }
      ]);
      const input = { judge: JUDGES.Codeforces, problemJudgeId: "5A" };
      for (const status of ["in_progress", "review_later", null] as const) {
        await caller.upsolving.setProblemStatus({ ...input, status });
        expect(await caller.recap.activity({ ...range, members: [me!.id] })).toMatchObject([{ manual: status }, { manual: status }]);
        expect(await second.recap.activity(range)).toMatchObject([{ handle: "stranger", manual: null }]);
      }
      await db.insert(schema.submissions).values({ ...record, userId: me!.id, judgeId: "9", status: verdict.AC, submittedAt: new Date(end) });
      expect((await caller.recap.activity(range))[0]?.solved).toBe(true);
      await expect(caller.recap.activity({ ...range, end: start + 20 * 86400000 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    });
  });
  await Effect.runPromise(program.pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));
});
