import { DatabaseLive, DatabaseServiceTag, schema } from "@icpc-trainer/db";
import { JUDGES, SUBMISSION_STATUSES, USER_TYPES } from "@icpc-trainer/shared";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { expect, it, vi } from "vitest";
import { appRouter } from "../src/index.js";
import { decodeProgress, forEachProblem, rebuildProblemProgress } from "../src/problemProgress.js";
import { attachJudgeUser, createTestAppUser } from "./testAppUser.js";

const { users, problems, submissions, contests, problemTags, problemProgress, userContestStates } = schema;

it("versions shared and private data independently and recovers stale and invalid snapshots", async () => {
  let trips = 0;
  await Effect.runPromise(Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    yield* Effect.promise(async () => {
      const { db } = database;
      const owner = await createTestAppUser(database);
      const other = await createTestAppUser(database, "other");
      const ctx = { database, judges: { validateCredentials: vi.fn() } };
      const caller = appRouter.createCaller({ ...ctx, appUser: owner });
      const snapshot = caller.findProblems.snapshot;
      await expect(appRouter.createCaller(ctx).findProblems.snapshot()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
      const date = new Date(123456);
      const base = { createdAt: date, updatedAt: date, judge: JUDGES.Codeforces };
      const [profile, friend, qoj] = await db.insert(users).values([
        { ...base, username: "profile" }, { ...base, username: "friend" },
        { ...base, username: "qoj", judge: JUDGES.Qoj }
      ]).returning();
      await attachJudgeUser(database, owner.id, profile!.id, USER_TYPES.Profile);
      await attachJudgeUser(database, owner.id, friend!.id, USER_TYPES.Friend);
      await attachJudgeUser(database, owner.id, qoj!.id, USER_TYPES.Profile);
      const [round, extra] = await db.insert(contests).values([
        { ...base, judgeId: "1", name: "Contest", link: "/1" },
        { ...base, judgeId: "1", name: "QOJ", link: "/2", judge: JUDGES.Qoj }
      ]).returning();
      const problem = { ...base, contestId: round!.id, name: "Problem", link: "/A", solves: 1, rating: 900 };
      await db.insert(problems).values([
        { ...problem, id: 1, judgeId: "A" },
        { ...problem, id: 1000000000, judgeId: "B" },
        { ...problem, id: 2, judgeId: "A", judge: JUDGES.Qoj, contestId: extra!.id }
      ]);
      const before = await snapshot();
      expect(before.catalog?.problems).toHaveLength(2);
      expect(before.personal?.extra.problems).toHaveLength(0);
      const submission = { ...base, problemId: 1, userId: profile!.id, status: SUBMISSION_STATUSES.AC, submittedAt: date };
      await db.insert(submissions).values([
        { ...submission, judgeId: "one" }, { ...submission, judgeId: "two" },
        { ...submission, judgeId: "three", userId: friend!.id },
        { ...submission, judgeId: "four", userId: friend!.id },
        { ...submission, judgeId: "five", problemId: 1000000000, status: SUBMISSION_STATUSES.WA },
        { ...submission, judgeId: "six", problemId: 2, judge: JUDGES.Qoj, userId: qoj!.id }
      ]);
      await expect(appRouter.createCaller(ctx).findProblems.team()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
      const team = await caller.findProblems.team();
      expect(team.members).toEqual([
        { id: profile!.id, judge: JUDGES.Codeforces, handle: "profile", submissions: [[1, date.getTime()], [1000000000, null]] },
        { id: qoj!.id, judge: JUDGES.Qoj, handle: "qoj", submissions: [] }
      ]);
      const otherTeam = await appRouter.createCaller({ ...ctx, appUser: other }).findProblems.team();
      expect(otherTeam.members).toEqual([]);
      const next = await snapshot(before.versions);
      expect(next.catalog).toBeUndefined();
      expect(next.personal).toMatchObject({ attempted: "Aw==", solved: "AQ==", friendCounts: [1, 0] });
      trips = 0;
      expect(await snapshot(next.versions)).toEqual({ versions: next.versions });
      expect(trips).toBe(1);
      await db.update(problemProgress).set({ bits: "invalid" });
      expect((await snapshot()).personal).toEqual(next.personal);
      const repaired = await db.select().from(problemProgress);
      expect(repaired).toHaveLength(3);
      for (const r of repaired) {
        expect(r.builtRevision).toEqual(r.revision);
        expect(r.bits!.length).toBeLessThan(2000);
      }
      await db.delete(submissions).where(eq(submissions.judgeId, "one"));
      expect((await snapshot()).personal?.solved).toBe("AQ==");
      await db.update(submissions).set({ status: SUBMISSION_STATUSES.WA }).where(eq(submissions.judgeId, "two"));
      expect((await snapshot()).personal?.solved).toBe("AA==");
      await db.insert(userContestStates).values({
        userId: qoj!.id, contestId: extra!.id, simulated: true, submissionCount: 2,
        distinctProblemCount: 2, acceptedCount: 1, updatedAt: date
      });
      const withQoj = await caller.findProblems.team();
      expect(withQoj.members[1]!.submissions).toEqual([[2, date.getTime()]]);
      const visible = await snapshot(next.versions);
      expect(visible.personal?.extra.problems).toHaveLength(1);
      expect(visible.personal?.solved).toBe("BA==");
      const input = { judge: JUDGES.Codeforces, problemJudgeId: "B" };
      await caller.upsolving.setProblemStatus({ ...input, status: "review_later" });
      const reviewed = await snapshot(visible.versions);
      expect(reviewed.personal?.manual).toEqual({ 1000000000: "review_later" });
      const isolated = await appRouter.createCaller({ ...ctx, appUser: other }).findProblems.snapshot(reviewed.versions);
      expect(isolated.personal).toMatchObject({ friendCounts: [0, 0], manual: {}, extra: { problems: [] } });
      await caller.upsolving.setProblemStatus({ ...input, status: null });
      const cleared = await snapshot(reviewed.versions);
      expect(cleared.personal?.manual).toEqual({});
      await db.update(problems).set({ rating: 1500 }).where(eq(problems.id, 1));
      const stats = await snapshot(cleared.versions);
      expect(stats.statistics?.[0]?.[0]).toBe(1500);
      expect(stats.catalog).toBeUndefined();
      expect(stats.personal).toBeUndefined();
      await db.insert(problemTags).values({ problemId: 1, tag: "math" });
      const tagged = await snapshot(stats.versions);
      expect(tagged.catalog?.tags).toEqual(["math"]);
      expect(tagged.statistics).toEqual(stats.statistics);
      expect(tagged.personal).toEqual(cleared.personal);
      await db.delete(schema.appUserJudgeUsers).where(eq(schema.appUserJudgeUsers.userId, friend!.id));
      expect((await snapshot(tagged.versions)).personal?.friendCounts).toEqual([0, 0, 0]);
    });
  }).pipe(Effect.provide(DatabaseLive({ url: ":memory:", onQuery: () => { trips++; } }))));
});

it("keeps the newer progress when a verdict changes during a rebuild", async () => {
  await Effect.runPromise(Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    yield* Effect.promise(async () => {
      const { db } = database;
      const date = new Date();
      const base = { judge: JUDGES.Codeforces, createdAt: date, updatedAt: date };
      const [user] = await db.insert(users).values({ ...base, username: "profile" }).returning();
      const [round] = await db.insert(contests).values({ ...base, judgeId: "1", name: "Round", link: "/1" }).returning();
      const [problem] = await db.insert(problems).values({
        ...base, contestId: round!.id, judgeId: "1A", name: "A", link: "/1A", solves: 0, rating: 900
      }).returning();
      await db.insert(submissions).values({ ...base, judgeId: "11", userId: user!.id, problemId: problem!.id,
        submittedAt: date, status: SUBMISSION_STATUSES.WA });

      // Let a second sync commit and publish after the first read its facts.
      const batch = db.batch.bind(db);
      const spy = vi.spyOn(db, "batch").mockImplementationOnce(async statements => {
        const earlier = await batch(statements);
        await db.update(submissions).set({ status: SUBMISSION_STATUSES.AC });
        await rebuildProblemProgress(database, [user!.id]);
        return earlier;
      });
      try {
        await rebuildProblemProgress(database, [user!.id]);
      } finally {
        spy.mockRestore();
      }
      const [progress] = await db.select().from(problemProgress);
      expect(progress).toMatchObject({ revision: 2, builtRevision: 2 });
      const solved: number[] = [];
      forEachProblem(decodeProgress(progress!)!, true, id => solved.push(id));
      expect(solved).toEqual([problem!.id]);
    });
  }).pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));
});

it("keeps timed practice evidence private and separate from lifetime Friends counts", async () => {
  await Effect.runPromise(Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    yield* Effect.promise(async () => {
      const { db } = database;
      const owner = await createTestAppUser(database);
      const other = await createTestAppUser(database, "other");
      const start = new Date("2026-01-01T01:00:00Z");
      const base = { createdAt: start, updatedAt: start, judge: JUDGES.Codeforces };
      const handles = await db.insert(users).values(["me", "alt", "one", "two", "late", "visitor"].map(
        username => ({ ...base, username })
      )).returning();
      const [round] = await db.insert(contests).values({ ...base, judgeId: "10", name: "Gym", link: "/10" }).returning();
      const tasks = await db.insert(problems).values(["A", "B", "C"].map(judgeId => ({
        ...base, judgeId, name: judgeId, contestId: round!.id, link: "/" + judgeId, rating: 1600, solves: 2
      }))).returning();
      for (const [i, handle] of handles.entries()) {
        await attachJudgeUser(database, owner.id, handle.id, i < 2 ? USER_TYPES.Profile : USER_TYPES.Friend);
        if (i < 2) await db.insert(userContestStates).values({ userId: handle.id, contestId: round!.id,
          simulated: true, distinctProblemCount: 2, submissionCount: 2, acceptedCount: 1, updatedAt: start });
        const submit = (task: number, minutes: number, ac = true) => db.insert(submissions).values({
          ...base, userId: handle.id, problemId: tasks[task]!.id, judgeId: handle.id + "-" + minutes,
          submittedAt: new Date(+start + (minutes + i * 600) * 60_000),
          status: ac ? SUBMISSION_STATUSES.AC : SUBMISSION_STATUSES.WA
        });
        await submit(0, 0, false);
        await submit(1, i === 5 ? 301 : 10, false);
        await submit(i === 1 ? 2 : 1, i === 4 || i === 5 ? 300 : 20);
        await submit(1, 400);
      }
      const snapshot = appRouter.createCaller({ database, appUser: owner }).findProblems.snapshot;
      const cold = await snapshot();
      expect(cold.personal?.friendCounts).toEqual([0, 4, 0]);
      expect(cold.personal?.practice).toEqual({
        runs: [[round!.id, +start, tasks[1]!.id]],
        participants: { [round!.id]: 3 }, solves: { [tasks[1]!.id]: 2 }
      });
      await db.update(problemProgress).set({ bits: "[1]" });
      expect((await snapshot()).personal).toEqual(cold.personal);
      const isolated = await appRouter.createCaller({ database, appUser: other }).findProblems.snapshot(cold.versions);
      expect(isolated.personal?.practice).toEqual({ runs: [], participants: {}, solves: {} });
      await db.delete(schema.appUserJudgeUsers).where(eq(schema.appUserJudgeUsers.userId, handles[2]!.id));
      expect((await snapshot(cold.versions)).personal?.practice).toMatchObject({ participants: {}, solves: {} });
    });
  }).pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));
});

it("keeps practice cutoffs personal and gives any profile's timed run precedence", async () => {
  await Effect.runPromise(Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    yield* Effect.promise(async () => {
      const { db } = database;
      const first = await createTestAppUser(database);
      const second = await createTestAppUser(database, "second");
      const date = new Date(123456);
      const base = { createdAt: date, updatedAt: date, judge: JUDGES.Codeforces };
      const [shared, other] = await db.insert(users).values([
        { ...base, username: "shared" }, { ...base, username: "other" }
      ]).returning();
      for (const viewer of [first, second]) await attachJudgeUser(database, viewer.id, shared!.id, USER_TYPES.Profile);
      await attachJudgeUser(database, first.id, other!.id, USER_TYPES.Profile);
      await attachJudgeUser(database, second.id, other!.id, USER_TYPES.Friend);
      const [contest] = await db.insert(contests).values({ ...base, judgeId: "9", name: "Round", link: "/9" }).returning();
      const contestId = contest!.id;
      await db.insert(userContestStates).values({
        userId: shared!.id, contestId, simulated: true, practiceOnly: true,
        submissionCount: 2, distinctProblemCount: 2, acceptedCount: 1, updatedAt: date
      });
      const one = appRouter.createCaller({ database, appUser: first }).findProblems.snapshot;
      const two = appRouter.createCaller({ database, appUser: second }).findProblems.snapshot;
      const before = await one();
      await db.insert(schema.practiceImports).values([
        { appUserId: first.id, contestId, cutoff: 1200 }, { appUserId: second.id, contestId, cutoff: 900 }
      ]);
      const practice = await one(before.versions);
      expect(practice.personal?.practiceCutoffs).toEqual({ [contestId]: 1200 });
      expect((await two()).personal?.practiceCutoffs).toEqual({ [contestId]: 900 });
      // Even a single submission with unknown mode rules out practice-only.
      await db.insert(userContestStates).values({
        userId: other!.id, contestId, simulated: false,
        submissionCount: 1, distinctProblemCount: 1, acceptedCount: 0, updatedAt: date
      });
      const mixed = await one(practice.versions);
      expect(mixed.personal?.simulated).toEqual([contestId]);
      expect(mixed.personal?.practiceCutoffs).toBeUndefined();
      expect((await two()).personal?.practiceCutoffs).toEqual({ [contestId]: 900 });
    });
  }).pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));
});
