import { DatabaseLive, DatabaseServiceTag, schema } from "@icpc-trainer/db";
import { JUDGES, SUBMISSION_STATUSES, USER_TYPES } from "@icpc-trainer/shared";
import { sql } from "drizzle-orm";
import { Effect } from "effect";
import { expect, it } from "vitest";
import { appRouter, type JournalEntry } from "../src/index.js";
import { attachJudgeUser, createTestAppUser } from "./testAppUser.js";

const entry: JournalEntry = {
  context: "team", reasons: ["bug", "editorial"], note: "We missed an index.",
  tags: ["graphs"]
};

it("isolates journal entries even on a shared profile and counts only the first profile acceptance", async () => {
  const program = Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    yield* Effect.promise(async () => {
      const { db } = database;
      const judges = { validateCredentials: async () => undefined };
      const first = await createTestAppUser(database, "first");
      const second = await createTestAppUser(database, "second");
      const a = appRouter.createCaller({ database, judges, appUser: first }).problemJournal;
      const b = appRouter.createCaller({ database, judges, appUser: second }).problemJournal;
      const timestamp = new Date("2026-01-01");
      const base = { createdAt: timestamp, updatedAt: timestamp, judge: JUDGES.Codeforces };
      const contest = await db.insert(schema.contests).values({ ...base, judgeId: "1", name: "Practice", link: "#" }).returning().get();
      const problem = { ...base, contestId: contest.id, name: "Pairs", judgeId: "1A", rating: 900, solves: 1, link: "#" };
      const { id } = await db.insert(schema.problems).values(problem).returning().get();
      const hidden = await db.insert(schema.problems).values({ ...problem, judge: JUDGES.Qoj }).returning().get();
      await db.insert(schema.problemTags).values([{ problemId: id, tag: "graphs" }, { problemId: hidden.id, tag: "hidden" }]);
      const profile = await db.insert(schema.users).values({ ...base, username: "shared" }).returning().get();
      const friend = await db.insert(schema.users).values({ ...base, username: "friend" }).returning().get();
      for (const owner of [first, second]) await attachJudgeUser(database, owner.id, profile.id, USER_TYPES.Profile);
      await attachJudgeUser(database, first.id, friend.id, USER_TYPES.Friend);
      const accept = (userId: number, index: number) => db.insert(schema.submissions).values({
        ...base, userId, problemId: id, judgeId: String(index), status: SUBMISSION_STATUSES.AC,
        submittedAt: new Date(timestamp.getTime() + index * 1000)
      });
      await accept(friend.id, 0);
      await expect(a.save({ problemId: id, entry })).rejects.toMatchObject({ code: "NOT_FOUND" });
      await accept(profile.id, 1);
      await accept(profile.id, 2);
      expect(await a.firstSolves()).toEqual({ [id]: timestamp.getTime() + 1000 });
      await expect(appRouter.createCaller({ database, judges }).problemJournal.index()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
      await expect(a.save({ problemId: hidden.id, entry })).rejects.toMatchObject({ code: "NOT_FOUND" });
      for (const reasons of [[], ["misread", "misread"], ["smooth", "bug"], ["smooth", "editorial"], ["unsure"], ["handoff"]] as JournalEntry["reasons"][]) {
        await expect(a.save({ problemId: id, entry: { ...entry, reasons } })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      }
      for (const tag of ["custom", "hidden"]) {
        await expect(a.save({ problemId: id, entry: { ...entry, tags: ["graphs", tag] } })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      }
      await a.save({ problemId: id, entry });
      expect(await b.index()).toEqual([]);
      expect(await b.read(id)).toBeNull();
      await b.save({ problemId: id, entry: null });
      expect(await a.read(id)).toEqual(entry);
      await db.update(schema.problemJournal).set({ tags: ["legacy"], reasons: sql`'["handoff"]'` });
      expect(await a.read(id)).toEqual({ ...entry, reasons: [], tags: ["legacy"] });
      const retained = { ...entry, reasons: ["editorial"], tags: ["legacy"] } satisfies JournalEntry;
      await a.save({ problemId: id, entry: retained });
      expect(await a.read(id)).toEqual(retained);
      await expect(b.save({ problemId: id, entry: retained })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await a.save({ problemId: id, entry: { ...entry, reasons: ["smooth"] } });
      expect(await a.index()).toEqual([id]);
      expect((await a.read(id))?.reasons).toEqual(["smooth"]);
      await a.save({ problemId: id, entry: null });
      expect(await a.read(id)).toBeNull();

      const mine = appRouter.createCaller({ database, judges, appUser: first }).privateProblems;
      const personal = await mine.add({ link: "https://cses.fi/problemset/task/1001/", title: "Private task", rating: 950 });
      const input = { problemId: personal.id, entry };
      await expect(a.save(input)).rejects.toMatchObject({ code: "NOT_FOUND" });
      await mine.complete({ id: personal.id, completed: true });
      await a.save(input);
      expect(await a.read(personal.id)).toEqual(entry);
      await expect(b.save(input)).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(await b.read(personal.id)).toBeNull();
      expect(await a.firstSolves()).not.toHaveProperty(String(personal.id));
      await mine.complete({ id: personal.id, completed: false });
      expect(await a.index()).toEqual([]);
      expect(await a.read(personal.id)).toBeNull();
    });
  });
  await Effect.runPromise(program.pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));
});
