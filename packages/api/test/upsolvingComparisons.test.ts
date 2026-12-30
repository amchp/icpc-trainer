import { DatabaseLive, DatabaseServiceTag, schema } from "@icpc-trainer/db";
import { JUDGES, SUBMISSION_STATUSES, USER_TYPES } from "@icpc-trainer/shared";
import { Effect } from "effect";
import { expect, it, vi } from "vitest";
import { appRouter, refreshUpsolvingComparisons, type ContestRun, type ContestTimeline } from "../src/index.js";
import { comparisonCounts } from "../src/upsolvingComparisons.js";
import { attachJudgeUser, createTestAppUser } from "./testAppUser.js";

function run(peers: number): ContestRun {
  const problem = { known: peers, solves: 7, timed: 6, median: 130, q1: 60, q3: 200, elapsed: null };
  return {
    profile: "me", size: 1, virtual: true, peers: peers + 20,
    problems: [
      { ...problem, index: "A", judgeId: "100001A", name: "Accepted", solved: true, elapsed: 31 },
      { ...problem, index: "B", judgeId: "100001B", name: "Miss", solved: false,
        attempts: [{ elapsed: 40, verdict: "WA" }, { elapsed: 80, verdict: "TLE" }] },
      { ...problem, index: "C", judgeId: "100001C", name: "Skipped", solved: false }
    ],
    bySolved: [
      { total: 1, peers, stats: { B: { solves: 7, times: [0, 30, 60, 120, 230, 260] } } },
      { total: 2, peers: 20, stats: { B: { solves: 20, times: Array(20).fill(20) } } }
    ]
  };
}

it("selects one matching field, counting timed solves only for attempted misses", () => {
  const counts = (...runs: ContestRun[]) => comparisonCounts({ state: "ready", duration: 300, runs });
  const unknown = run(10);
  unknown.problems[0]!.solved = null;
  expect(counts(run(7), unknown, { ...run(15), comparison: "friends" })).toEqual([]);
  expect(counts(run(8), run(12), run(8))).toEqual([{ judgeId: "100001B", total: 1, teams: 12, timed: 6 }]);
  const qoj = run(8);
  qoj.problems[1]!.judgeId = "531";
  expect(counts({ ...qoj, comparison: "qoj" })).toEqual([{ judgeId: "531", total: 1, teams: 8, timed: 6 }]);
});

it("refreshes personal counts on sync or review without fetching standings from Problems", async () => {
  await Effect.runPromise(Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    yield* Effect.promise(async () => {
      const { db } = database;
      const viewer = await createTestAppUser(database);
      const other = await createTestAppUser(database, "other");
      const now = new Date();
      const base = { judge: JUDGES.Codeforces, createdAt: now, updatedAt: now };
      const user = await db.insert(schema.users).values({ ...base, username: "me" }).returning().get();
      await attachJudgeUser(database, viewer.id, user.id, USER_TYPES.Profile);
      await attachJudgeUser(database, other.id, user.id, USER_TYPES.Profile);
      const contest = await db.insert(schema.contests).values({
        ...base, judgeId: "100001", name: "Cup", link: "/cup"
      }).returning().get();
      const problem = await db.insert(schema.problems).values({
        ...base, contestId: contest.id, judgeId: "100001B", name: "Miss", link: "/B", solves: 4, rating: 1400
      }).returning().get();
      await db.insert(schema.submissions).values({ ...base, judgeId: "1", problemId: problem.id,
        userId: user.id, submittedAt: now, status: SUBMISSION_STATUSES.WA });
      await db.insert(schema.userContestStates).values({
        userId: user.id, contestId: contest.id, submissionCount: 3, acceptedCount: 1, simulated: true,
        distinctProblemCount: 2, lastSubmissionAt: now, updatedAt: now
      });
      const contestTimeline = vi.fn(async (): Promise<ContestTimeline> =>
        ({ state: "ready", duration: 300, runs: [run(8)] }));
      const ctx = { database, appUser: viewer, judges: { validateCredentials: async () => {}, contestTimeline } };
      const api = appRouter.createCaller(ctx);
      const before = await api.findProblems.snapshot();
      expect(contestTimeline).not.toHaveBeenCalled();
      const refresh = () => refreshUpsolvingComparisons(ctx, viewer.id, JUDGES.Codeforces);
      await refresh();
      await refresh();
      const after = await api.findProblems.snapshot(before.versions);
      expect(contestTimeline).toHaveBeenCalledTimes(1);
      expect(after.catalog).toBeUndefined();
      expect(after.personal?.practice?.upsolving).toEqual({ [problem.id]: { total: 1, teams: 8, timed: 6 } });
      const isolated = await appRouter.createCaller({ ...ctx, appUser: other }).findProblems.snapshot();
      expect(isolated.personal?.practice?.upsolving).toBeUndefined();
      const review = () => api.contestFinder.detail({ judge: JUDGES.Codeforces, judgeId: "100001" });
      contestTimeline.mockResolvedValueOnce({ state: "unavailable" });
      await review();
      expect(await api.findProblems.snapshot(after.versions)).toEqual({ versions: after.versions });
      contestTimeline.mockResolvedValueOnce({ state: "ready", duration: 300, runs: [run(7)] });
      await review();
      const sparse = await api.findProblems.snapshot(after.versions);
      expect(sparse.personal).toBeDefined();
      expect(sparse.personal?.practice?.upsolving).toBeUndefined();
    });
  }).pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));
});
