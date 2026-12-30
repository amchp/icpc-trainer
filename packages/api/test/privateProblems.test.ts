import { DatabaseLive, DatabaseServiceTag, schema } from "@icpc-trainer/db";
import { JUDGES } from "@icpc-trainer/shared";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { expect, it, vi } from "vitest";
import { appRouter } from "../src/index.js";
import { createTestAppUser } from "./testAppUser.js";

const input = {
  link: "https://leetcode.com/problems/two-sum/description/?envType=study-plan",
  title: "Two Sum", rating: 1200, tags: ["arrays", "arrays"]
};

it("isolates links, edits and personal progress without invalidating shared training data", async () => {
  await Effect.runPromise(Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    yield* Effect.promise(async () => {
      const ctx = { database, judges: { validateCredentials: vi.fn() } };
      const user = appRouter.createCaller({ ...ctx, appUser: await createTestAppUser(database) });
      const other = appRouter.createCaller({ ...ctx, appUser: await createTestAppUser(database, "other") });
      const mine = user.privateProblems;
      const theirs = other.privateProblems;
      const empty = await user.findProblems.snapshot();
      const now = new Date();
      const base = { judge: JUDGES.Codeforces, createdAt: now, updatedAt: now };
      const [contest] = await database.db.insert(schema.contests).values({ ...base, judgeId: "4", name: "Round", link: "/4" }).returning();
      const [shared] = await database.db.insert(schema.problems).values({ ...base, contestId: contest!.id, judgeId: "4A",
        name: "Watermelon", link: "/4/A", solves: 0, rating: 800 }).returning();
      await database.db.insert(schema.problemTags).values(["arrays", "dp"].map(tag => ({ problemId: shared!.id, tag })));
      const before = await user.findProblems.snapshot(empty.versions);
      expect(before.catalog?.problems).toHaveLength(1);
      await expect(appRouter.createCaller(ctx).privateProblems.list()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
      for (const link of ["javascript:alert(1)", "https://user:pw@foo.test/task", "https://leetcode.com/problems/"]) {
        await expect(mine.add({ ...input, link })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      }
      await expect(mine.add({ ...input, appUserId: 2 } as typeof input)).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(mine.add({ ...input, judge: "Codeforces" } as typeof input)).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(mine.add({ ...input, title: " " })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      for (const rating of [0, -1, 2.5, Number.MAX_SAFE_INTEGER + 1]) {
        await expect(mine.add({ ...input, rating })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      }
      for (const contest of ["Practice", "javascript:alert(1)", "https://user:pw@foo.test/round"]) {
        await expect(mine.add({ ...input, contest })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      }
      await expect(mine.add({ ...input, contestName: "x".repeat(201) })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(mine.add({ ...input, tags: ["dp", "custom"] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      const row = await mine.add({ ...input, contestName: "  Practice  " });
      expect(row).not.toHaveProperty("judge");
      const id = row.id;
      expect(row).toMatchObject({ contestName: "Practice", contest: null, rating: 1200, completed: false, tags: ["arrays"], difficulty: null });
      await expect(mine.add({ ...input, link: "https://leetcode.com/problems/two-sum/" })).rejects.toMatchObject({ code: "CONFLICT" });
      expect(await theirs.list()).toEqual([]);
      expect((await other.findProblems.snapshot()).catalog?.problems).toEqual(before.catalog?.problems);
      expect((await other.findProblems.overview()).rows.map(row => row.problemJudgeId)).toEqual(["4A"]);
      expect((await other.upsolving.overview()).rows).toEqual([]);
      const copy = await theirs.add({ link: input.link, title: input.title, rating: 1500 });
      expect(copy).toMatchObject({ rating: 1500, tags: [], contest: null });
      expect(copy.id).not.toEqual(id);
      const edit = { id, title: "Pairs", rating: 1400, contestName: "Weekly Contest 10", contest: "https://leetcode.com/contest/weekly-contest-10/", tags: ["dp"] };
      await expect(theirs.edit(edit)).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(theirs.complete({ id, completed: true })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(theirs.remove({ id })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(mine.rate({ id, difficulty: "easy" })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(mine.edit({ ...edit, rating: 0 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(mine.edit({ ...edit, contest: "data:text/html,test" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(mine.edit({ ...edit, judge: "LC" } as typeof edit)).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(mine.edit({ ...edit, tags: ["custom"] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await mine.edit(edit);
      await mine.complete({ id, completed: true });
      await expect(theirs.rate({ id, difficulty: "hard" })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await mine.rate({ id, difficulty: "easy" });
      expect(await mine.list()).toMatchObject([{ ...edit, completed: true, difficulty: "easy" }]);
      expect(await database.db.select().from(schema.submissions)).toHaveLength(0);
      await mine.complete({ id, completed: false });
      expect(await mine.list()).toMatchObject([{ completed: false, difficulty: null }]);
      await mine.edit({ ...edit, contest: "" });
      expect(await mine.list()).toMatchObject([{ contest: null, contestName: edit.contestName }]);
      await mine.edit({ ...edit, contestName: "" });
      expect(await mine.list()).toMatchObject([{ contest: edit.contest, contestName: null }]);
      await mine.remove({ id });
      expect(await mine.list()).toEqual([]);
      expect(await theirs.list()).toEqual([copy]);
      expect(await user.findProblems.snapshot(before.versions)).toEqual({ versions: before.versions });

      await expect(mine.remove({ id: shared!.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(mine.add({ ...input, link: "https://codeforces.com/contest/4/problem/A" })).rejects.toMatchObject({ code: "CONFLICT" });
      // Old custom tags can remain on the original record but cannot be assigned again.
      await database.db.update(schema.problems).set({ privateTags: ["legacy"] }).where(eq(schema.problems.id, copy.id));
      const previous = { ...edit, id: copy.id, tags: ["legacy", "dp"] };
      expect((await theirs.edit(previous)).tags).toEqual(previous.tags);
      await theirs.edit({ ...previous, tags: ["dp"] });
      await expect(theirs.edit(previous)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    });
  }).pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));
});
