import { DatabaseLive, DatabaseServiceTag, schema } from "@icpc-trainer/db";
import { JUDGES, SUBMISSION_STATUSES, USER_TYPES } from "@icpc-trainer/shared";
import { sql } from "drizzle-orm";
import { Effect } from "effect";
import { expect, it, vi } from "vitest";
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

it("counts mistakes across distinct solves and enforces private monthly reviews with undo", async () => {
  const program = Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    yield* Effect.promise(async () => {
      const { db } = database;
      const judges = { validateCredentials: async () => undefined };
      const owner = await createTestAppUser(database, "reviewer");
      const other = await createTestAppUser(database, "other");
      const a = appRouter.createCaller({ database, judges, appUser: owner }).problemJournal;
      const b = appRouter.createCaller({ database, judges, appUser: other }).problemJournal;
      const time = new Date("2024-01-31T23:00:00Z");
      const base = { createdAt: time, updatedAt: time, judge: JUDGES.Codeforces };
      const contest = await db.insert(schema.contests).values({ ...base, judgeId: "1", name: "Cup", link: "#" }).returning().get();
      const profile = await db.insert(schema.users).values({ ...base, username: "shared" }).returning().get();
      for (const user of [owner, other]) await attachJudgeUser(database, user.id, profile.id, USER_TYPES.Profile);
      const solve = async (judgeId: string) => {
        const { id } = await db.insert(schema.problems).values({
          ...base, contestId: contest.id, name: judgeId, judgeId, rating: 1800, solves: 1, link: "#"
        }).returning().get();
        await db.insert(schema.submissions).values([1, 2].map(i => ({
          ...base, userId: profile.id, problemId: id, judgeId: judgeId + i, status: SUBMISSION_STATUSES.AC, submittedAt: time
        })));
        await a.save({ problemId: id, entry: { ...entry, tags: [], reasons: ["bug"] } });
        return id;
      };
      const problemId = await solve("1A");
      expect(await a.revisits()).toEqual([]);
      const second = await solve("1B");
      await a.save({ problemId: second, entry: { ...entry, tags: [] } });
      expect(await a.revisits()).toEqual(expect.arrayContaining([
        { id: problemId, editorial: false, recurring: true, solvedAt: time.getTime(), state: null },
        { id: second, editorial: true, recurring: true, solvedAt: time.getTime(), state: null }
      ]));
      const input = { problemId, expectedAt: null, action: "hint" } as const;
      await expect(b.recordRevisit(input)).rejects.toMatchObject({ code: "NOT_FOUND" });
      const now = vi.spyOn(Date, "now");
      try {
        now.mockReturnValue(Date.parse("2024-02-28T23:59:59Z"));
        await expect(a.recordRevisit(input)).rejects.toMatchObject({ code: "CONFLICT" });
        now.mockReturnValue(Date.parse("2024-02-29"));
        const deferred = await a.recordRevisit({ ...input, action: "defer" });
        expect(deferred?.reviews).toEqual([]);
        await a.recordRevisit({ problemId, expectedAt: deferred!.at, action: "undo" });
        const first = await a.recordRevisit(input);
        await expect(a.recordRevisit(input)).rejects.toMatchObject({ code: "CONFLICT" });
        const again = { ...input, expectedAt: first!.at };
        await expect(a.recordRevisit(again)).rejects.toMatchObject({ code: "CONFLICT" });
        now.mockReturnValue(Date.parse("2024-03-29"));
        const last = await a.recordRevisit(again);
        expect(last?.reviews).toEqual(["hint", "hint"]);
        now.mockReturnValue(Date.parse("2024-05-01"));
        await expect(a.recordRevisit({ ...input, expectedAt: last!.at })).rejects.toMatchObject({ code: "CONFLICT" });
        expect((await a.read(problemId))?.note).toBe(entry.note);
      } finally {
        now.mockRestore();
      }
    });
  });
  await Effect.runPromise(program.pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));
});
