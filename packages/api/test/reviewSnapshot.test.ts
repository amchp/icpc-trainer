import { DatabaseLive, DatabaseServiceTag, schema } from "@icpc-trainer/db";
import { JUDGES, SUBMISSION_STATUSES, USER_TYPES } from "@icpc-trainer/shared";
import { Effect } from "effect";
import { expect, it } from "vitest";

import { appRouter } from "../src/index.js";
import { attachJudgeUser, createTestAppUser } from "./testAppUser.js";

it("exports only the signed-in user's timestamped profile attempts, newest first", async () => {
  await Effect.runPromise(Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    yield* Effect.promise(async () => {
      const judges = { validateCredentials: async () => undefined };
      await expect(appRouter.createCaller({ database, judges }).account.reviewSnapshot())
        .rejects.toMatchObject({ code: "UNAUTHORIZED" });
      const owner = await createTestAppUser(database);
      const other = await createTestAppUser(database, "other");
      const { db } = database;
      const now = new Date("2026-01-01");
      const base = { createdAt: now, updatedAt: now, judge: JUDGES.Qoj };
      const profile = await db.insert(schema.users).values({ ...base, username: "mine" }).returning().get();
      const friend = await db.insert(schema.users).values({ ...base, username: "friend" }).returning().get();
      await attachJudgeUser(database, owner.id, profile.id, USER_TYPES.Profile);
      await attachJudgeUser(database, owner.id, friend.id, USER_TYPES.Friend);
      await attachJudgeUser(database, other.id, friend.id, USER_TYPES.Profile);
      const insert = (userId: number, ms: number) => db.insert(schema.judgeSubmissionHistory).values({
        judgeProblemId: "21", problemName: "Pairs", userId, judgeId: String(ms),
        submittedAt: new Date(ms), isPending: ms === 4,
        status: ms === 2 ? SUBMISSION_STATUSES.AC : SUBMISSION_STATUSES.WA
      });
      await insert(profile.id, 0);
      await insert(profile.id, 1);
      await insert(profile.id, 2);
      await insert(friend.id, 3);
      await insert(profile.id, 4);
      const snapshot = await appRouter.createCaller({ database, judges, appUser: owner }).account.reviewSnapshot();
      const row = { judge: "qoj", problem: "21", name: "Pairs", profile: "mine" };
      expect(snapshot).toEqual({
        version: 1, exportedAt: expect.any(String), truncated: false,
        attempts: [
          { ...row, status: "AC", submittedAt: new Date(2).toISOString() },
          { ...row, status: "WA", submittedAt: new Date(1).toISOString() }
        ]
      });
    });
  }).pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));
});
