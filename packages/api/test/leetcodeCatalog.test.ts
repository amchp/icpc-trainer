import { DatabaseLive, DatabaseServiceTag, schema } from "@icpc-trainer/db";
import { Effect } from "effect";
import { expect, it, vi } from "vitest";

import { appRouter } from "../src/index.js";
import { createTestAppUser } from "./testAppUser.js";

it("requires a signed-in user and returns the same public catalog regardless of private saves", async () => {
  await Effect.runPromise(Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    yield* Effect.promise(async () => {
      const ctx = { database, judges: { validateCredentials: vi.fn() } };
      const user = appRouter.createCaller({ ...ctx, appUser: await createTestAppUser(database) });
      const other = appRouter.createCaller({ ...ctx, appUser: await createTestAppUser(database, "other") });
      await expect(appRouter.createCaller(ctx).findProblems.leetcode()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
      expect(await user.findProblems.leetcode()).toBeNull();
      const entries = [{ id: 98, name: "Pairs", slug: "pairs", rating: 1250, contestStats: { accepted: 73, total: 125 } }];
      await database.db.insert(schema.leetcodeCatalog).values({ id: 1, entries, reconciledAt: 123, checkedAt: 456 });
      await expect(user.privateProblems.add({
        title: "My pairs", link: "https://leetcode.com/contest/week/problems/pairs/", rating: 1000
      })).rejects.toMatchObject({ code: "CONFLICT" });
      await user.privateProblems.add({ title: "Other", link: "https://cses.fi/problemset/task/1/", rating: 1000 });
      expect(await other.privateProblems.list()).toEqual([]);
      for (const viewer of [user, other]) {
        expect(await viewer.findProblems.leetcode()).toEqual({ entries, checkedAt: 456 });
        expect((await viewer.findProblems.snapshot()).catalog?.problems).toEqual([]);
      }
    });
  }).pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));
});

it("isolates judge actions by account, supports reset and protects both types of solves", async () => {
  await Effect.runPromise(Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    yield* Effect.promise(async () => {
      const ctx = { database, judges: { validateCredentials: vi.fn() } };
      const owner = await createTestAppUser(database);
      const mine = appRouter.createCaller({ ...ctx, appUser: owner });
      const other = appRouter.createCaller({ ...ctx, appUser: await createTestAppUser(database, "other") });
      const input = { clistId: 98, status: "review_later" as const };
      await expect(appRouter.createCaller(ctx).leetcode.setProblemStatus(input)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
      await expect(mine.leetcode.setProblemStatus(input)).rejects.toMatchObject({ code: "NOT_FOUND" });
      const entries = [{ id: 98, name: "Pairs", slug: "pairs", rating: 1250 }];
      await database.db.insert(schema.leetcodeCatalog).values({ id: 1, entries, reconciledAt: 1, checkedAt: 1 });
      await mine.leetcode.setProblemStatus(input);
      expect(await mine.leetcode.reviews()).toEqual([input]);
      expect(await other.leetcode.reviews()).toEqual([]);
      await mine.leetcode.setProblemStatus({ ...input, status: "in_progress" });
      expect(await mine.leetcode.reviews()).toEqual([{ clistId: 98, status: "in_progress" }]);
      await mine.leetcode.setProblemStatus({ ...input, status: null });
      expect(await mine.leetcode.reviews()).toEqual([]);
      await database.db.insert(schema.leetcodeProgress).values({
        appUserId: owner.id, username: "sample", solves: [{ id: 98, slug: "old-name" }],
        failed: false, checkedAt: 1, attemptedAt: 1
      });
      await expect(mine.leetcode.setProblemStatus(input)).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await mine.leetcode.disconnect();
      await mine.leetcode.importSolved({ slugs: ["pairs"] });
      await expect(mine.leetcode.setProblemStatus(input)).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(await mine.privateProblems.list()).toEqual([]);
      expect(await mine.leetcode.reviews()).toEqual([]);
    });
  }).pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));
});
