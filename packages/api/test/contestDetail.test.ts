import { DatabaseLive, DatabaseServiceTag, schema } from "@icpc-trainer/db";
import { JUDGES, SUBMISSION_STATUSES, USER_TYPES } from "@icpc-trainer/shared";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { expect, it, vi } from "vitest";
import { appRouter } from "../src/index.js";
import { attachJudgeUser, createTestAppUser } from "./testAppUser.js";

it("loads standings only for authenticated, simulated profile contests and never sends QOJ to Codeforces", async () => {
  const job = Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    yield* Effect.promise(async () => {
      const viewer = await createTestAppUser(database, "viewer");
      const other = await createTestAppUser(database, "other");
      const now = new Date();
      const times = { createdAt: now, updatedAt: now };
      for (const judge of [JUDGES.Codeforces, JUDGES.Qoj]) {
        const user = await database.db.insert(schema.users).values({ judge, username: "handle", ...times }).returning().get();
        await attachJudgeUser(database, viewer.id, user.id, USER_TYPES.Profile);
        await attachJudgeUser(database, other.id, user.id, USER_TYPES.Friend);
        const contest = await database.db.insert(schema.contests)
          .values({ judge, judgeId: "42", durationSeconds: 7200, link: "https://example.org", name: "Cup", ...times }).returning().get();
        const friend = await database.db.insert(schema.users).values({ judge, username: "friend", ...times }).returning().get();
        await attachJudgeUser(database, viewer.id, friend.id, USER_TYPES.Friend);
        if (judge === JUDGES.Codeforces) {
          const problem = await database.db.insert(schema.problems).values({
            judge, judgeId: "42A", contestId: contest.id, link: "https://example.org/problem/A", rating: 0, solves: 1, ...times
          }).returning().get();
          const attempt = { judge, userId: user.id, problemId: problem.id, submittedAt: now, status: SUBMISSION_STATUSES.TLE, ...times };
          const submitted = await database.db.insert(schema.submissions).values([
            { ...attempt, judgeId: "1" }, { ...attempt, judgeId: "2", userId: friend.id }, { ...attempt, judgeId: "3" },
            { ...attempt, judgeId: "4" }
          ]).returning();
          await database.db.insert(schema.contestSubmissionModes).values([
            { submissionId: submitted[0]!.id, mode: "VIRTUAL", virtualStartSeconds: 100, virtualTeamId: 5, checkedAt: 1 },
            { submissionId: submitted[1]!.id, mode: "PRACTICE", checkedAt: 1 },
            { submissionId: submitted[3]!.id, mode: "PRACTICE", checkedAt: 1 }
          ]);
          await database.db.insert(schema.judgeSubmissionHistory).values({
            userId: user.id, judgeId: "5", judgeContestId: "42", judgeProblemId: "42B", problemName: "B", submittedAt: now,
            status: SUBMISSION_STATUSES.AC, virtualStartSeconds: 100, virtualTeamId: 5
          });
          await database.db.insert(schema.judgeSubmissionHistory).values({
            userId: friend.id, judgeId: "2", judgeProblemId: "42A", problemName: "A", submittedAt: now,
            status: SUBMISSION_STATUSES.TLE, virtualStartSeconds: 123, virtualTeamId: 7
          });
          await database.db.insert(schema.judgeSubmissionHistory).values({
            userId: user.id, judgeId: "3", judgeProblemId: "42A", problemName: "A", submittedAt: now,
            status: SUBMISSION_STATUSES.WA, isPending: true
          });
        } else {
          const tasks = await database.db.insert(schema.problems).values(["A", "B", "C"].map((name, index) => ({
            judge, judgeId: String(index + 1), contestId: contest.id, name,
            link: `https://qoj.ac/problem/${index + 1}`, rating: 0, solves: 5, ...times
          }))).returning();
          const event = { judgeId: "52", judgeProblemId: "1", judgeContestId: "42", problemName: "A", submittedAt: now, status: SUBMISSION_STATUSES.RTE };
          await database.db.insert(schema.judgeSubmissionHistory).values([
            { ...event, userId: user.id }, { ...event, userId: friend.id, judgeId: "53" },
            { ...event, userId: user.id, judgeId: "54", judgeContestId: "123" }
          ]);
          const record = { judge, userId: user.id, submittedAt: new Date(0), ...times };
          await database.db.insert(schema.submissions).values([
            { ...record, judgeId: "profile-ac-1", problemId: tasks[0]!.id, status: SUBMISSION_STATUSES.AC },
            { ...record, judgeId: "profile-tried-1", problemId: tasks[0]!.id, status: SUBMISSION_STATUSES.WA },
            { ...record, judgeId: "profile-tried-2", problemId: tasks[1]!.id, status: SUBMISSION_STATUSES.WA },
            { ...record, judgeId: "profile-ac-3", problemId: tasks[2]!.id, status: SUBMISSION_STATUSES.AC, userId: friend.id }
          ]);
        }
        await database.db.insert(schema.userContestStates).values({
          contestId: contest.id, userId: user.id, simulated: true, distinctProblemCount: 2,
          submissionCount: 2, acceptedCount: 1, updatedAt: now
        });
      }
      const contestTimeline = vi.fn(async () => ({ state: "practice" as const }));
      const qojTimeline = vi.fn(async () => ({ state: "totals" as const }));
      const judges = { validateCredentials: async () => {}, contestTimeline, qojTimeline };
      const input = { judge: JUDGES.Codeforces, judgeId: "42" };
      await expect(appRouter.createCaller({database, judges}).contestFinder.detail(input)).rejects.toMatchObject({code:"UNAUTHORIZED"});
      await expect(appRouter.createCaller({database, judges, appUser:other}).contestFinder.detail(input)).rejects.toMatchObject({code:"NOT_FOUND"});
      const api = appRouter.createCaller({ database, judges, appUser: viewer });
      expect(await api.contestFinder.detail({...input,judge:JUDGES.Qoj})).toMatchObject({
        timeline: { state: "totals" },
        catalog: [
          { name: "A", progress: "accepted", solves: 5 },
          { name: "B", progress: "tried" },
          { name: "C", progress: null }
        ]
      });
      expect(contestTimeline).not.toHaveBeenCalled();
      expect(qojTimeline).toHaveBeenCalledWith(expect.objectContaining({
        durationSeconds: 7200,
        submissions: [{ id: "52", handle: "handle", problemId: "1", submittedAt: now, verdict: "RTE" }]
      }));
      await api.contestFinder.detail(input);
      expect(contestTimeline).toHaveBeenCalledWith({ appUserId: viewer.id, contestId: "42", profiles: ["handle"],
        friendSubmissions: [{ id: "2", handle: "friend", problemId: "42A", submittedAt: now, verdict: "TLE",
          virtualStartSeconds: 123, virtualTeamId: 7 }],
        submissions: [{ id: "1", handle: "handle", problemId: "42A", submittedAt: now, verdict: "TLE",
          virtualStartSeconds: 100, virtualTeamId: 5 },
          { id: "5", handle: "handle", problemId: "42B", submittedAt: now, verdict: "AC",
            virtualStartSeconds: 100, virtualTeamId: 5 }]
      });

      // Once all Profile attempts are positively identified as untimed,
      // progress remains visible without a standings request.
      await database.db.update(schema.judgeSubmissionHistory)
        .set({ isPractice: true, virtualStartSeconds: null, virtualTeamId: null })
        .where(eq(schema.judgeSubmissionHistory.judgeId, "5"));
      for (const mode of ["OUT_OF_COMPETITION", "PRACTICE"] as const) {
        await database.db.update(schema.contestSubmissionModes)
          .set({ mode, virtualStartSeconds: null, virtualTeamId: null });
        expect(await api.contestFinder.detail(input)).toMatchObject({
          timeline: { state: mode === "PRACTICE" ? "practice" : "unofficial" },
          catalog: [{ progress: "tried" }]
        });
      }
      expect(contestTimeline).toHaveBeenCalledTimes(1);
    });
  });
  await Effect.runPromise(job.pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));
});
