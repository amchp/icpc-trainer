import { DatabaseLive, DatabaseServiceTag, schema } from "@icpc-trainer/db";
import { Effect } from "effect";
import { afterEach, expect, it, vi } from "vitest";
import { appRouter } from "../src/index.js";
import type { FetchClistSolves } from "../src/leetcode.js";
import { createTestAppUser } from "./testAppUser.js";

const credentials = { username: "tester", apiKey: "private-key" };
const first = { solves: [{ id: 7, slug: "pairs" }], total: 1 };
const next = { solves: [{ id: 8, slug: "trees" }, ...first.solves], total: 2 };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it("isolates personal progress, rate limits checks and never overwrites good data on an upstream failure", async () => {
  vi.stubEnv("ICPC_TRAINER_CREDENTIAL_KEY", Buffer.alloc(32, 7).toString("base64"));
  vi.useFakeTimers({ toFake: ["Date"] });
  await Effect.runPromise(Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    yield* Effect.promise(async () => {
      const fetchClistSolves = vi.fn<FetchClistSolves>().mockResolvedValue(first);
      const ctx = { database, fetchClistSolves, judges: { validateCredentials: vi.fn() } };
      const mine = appRouter.createCaller({ ...ctx, appUser: await createTestAppUser(database) }).leetcode;
      const other = appRouter.createCaller({ ...ctx, appUser: await createTestAppUser(database, "other") }).leetcode;
      await expect(appRouter.createCaller(ctx).leetcode.connect(credentials)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
      const result = await mine.connect(credentials);
      expect(result?.solves).toEqual(first.solves);
      expect(result?.reviewed).toBe(false);
      const review = { checkedAt: result!.checkedAt };
      await expect(other.confirmSolves(review)).rejects.toMatchObject({ code: "CONFLICT" });
      await mine.confirmSolves(review);
      expect((await mine.status())?.reviewed).toBe(true);
      expect(JSON.stringify(result)).not.toContain(credentials.apiKey);
      const stored = await database.db.select().from(schema.leetcodeProgress).get();
      expect(stored?.encryptedKey).toMatch(/^icpct-v1:/);
      expect(await other.status()).toBeNull();
      expect(await other.sync({ manual: true })).toBeNull();
      await other.disconnect();
      await mine.sync({ manual: false });
      expect(fetchClistSolves).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(600000);
      fetchClistSolves.mockResolvedValueOnce(next);
      await Promise.all([mine.sync({ manual: false }), mine.sync({ manual: false })]);
      expect(fetchClistSolves).toHaveBeenCalledTimes(2);
      expect(fetchClistSolves).toHaveBeenLastCalledWith(credentials, 0);
      expect(await mine.status()).toMatchObject({ solves: next.solves, reviewed: true });
      await expect(mine.confirmSolves(review)).rejects.toMatchObject({ code: "CONFLICT" });
      expect(await database.db.select().from(schema.leetcodeCatalog)).toEqual([]);
      expect(await database.db.select().from(schema.submissions)).toEqual([]);
      vi.advanceTimersByTime(61000);
      fetchClistSolves.mockRejectedValueOnce(new Error(credentials.apiKey));
      expect(await mine.sync({ manual: true })).toMatchObject({ failed: true, expired: false, solves: next.solves });
      vi.advanceTimersByTime(600000);
      fetchClistSolves.mockResolvedValueOnce(null);
      expect(await mine.sync({ manual: false })).toMatchObject({ failed: true, expired: true, solves: next.solves });
      expect((await database.db.select().from(schema.leetcodeProgress).get())?.encryptedKey).toBeNull();
      fetchClistSolves.mockResolvedValueOnce(null);
      await expect(mine.connect(credentials)).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect((await mine.status())?.solves).toEqual(next.solves);
      expect((await mine.connect(credentials))?.reviewed).toBe(false);
      vi.advanceTimersByTime(600000);
      const pending = Promise.withResolvers<typeof next>();
      const started = Promise.withResolvers<void>();
      fetchClistSolves.mockImplementationOnce(() => { started.resolve(); return pending.promise; });
      const job = mine.sync({ manual: false });
      await started.promise;
      await mine.disconnect();
      pending.resolve(next);
      await job;
      expect(await mine.status()).toBeNull();
    });
  }).pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));
});

it("stops at a matching suffix, resumes missing older solves once per sync and never publishes an unstable prefix", async () => {
  vi.stubEnv("ICPC_TRAINER_CREDENTIAL_KEY", Buffer.alloc(32, 7).toString("base64"));
  vi.useFakeTimers({ toFake: ["Date"] });
  await Effect.runPromise(Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    yield* Effect.promise(async () => {
      const page = (total: number, ...ids: number[]) => ({ total, solves: ids.map(id => ({ id, slug: "p-" + id })) });
      const initial = page(5, 10, 8, 6, 4, 2);
      const fetchClistSolves = vi.fn<FetchClistSolves>().mockResolvedValueOnce(initial);
      const mine = appRouter.createCaller({
        database, appUser: await createTestAppUser(database), fetchClistSolves, judges: { validateCredentials: vi.fn() }
      }).leetcode;
      await mine.connect(credentials);
      async function check(offset: number, incoming: ReturnType<typeof page>) {
        vi.advanceTimersByTime(600000);
        const before = fetchClistSolves.mock.calls.length;
        fetchClistSolves.mockResolvedValueOnce(incoming);
        const result = await mine.sync({ manual: true });
        expect(fetchClistSolves).toHaveBeenCalledTimes(before + 1);
        expect(fetchClistSolves).toHaveBeenLastCalledWith(credentials, offset);
        return result;
      }
      expect(await check(0, page(5, 10, 8))).toMatchObject({ remaining: 0, solves: initial.solves });
      const added = page(6, 11, 10, 8, 6, 4, 2);
      const updated = await check(0, page(6, 11, 10));
      expect(updated).toMatchObject({ remaining: 0, solves: added.solves });
      // Solving an older problem leaves the first page identical but increases total_count.
      expect(await check(0, page(7, 11, 10))).toMatchObject({
        remaining: 5, checkedAt: updated?.checkedAt, solves: added.solves
      });
      expect(await check(2, page(7, 8, 6))).toMatchObject({ remaining: 3, solves: added.solves });
      vi.advanceTimersByTime(600000);
      fetchClistSolves.mockRejectedValueOnce(new Error("unavailable"));
      expect(await mine.sync({ manual: false })).toMatchObject({ failed: true, remaining: 3, solves: added.solves });
      const full = page(7, 11, 10, 8, 6, 5, 4, 2);
      expect(await check(4, page(7, 5, 4))).toMatchObject({ remaining: 0, failed: false, solves: full.solves });
      expect(await check(0, page(8, 11, 10))).toMatchObject({ remaining: 6 });
      expect(await check(2, page(9, 9, 8))).toMatchObject({ failed: true, remaining: 0, solves: full.solves });
      expect(await check(0, page(8, 11, 10))).toMatchObject({ remaining: 6 });
      expect(await check(2, page(8, 10, 8))).toMatchObject({ failed: true, remaining: 0, solves: full.solves });
      await check(0, page(8, 11, 10));
      fetchClistSolves.mockResolvedValueOnce(first);
      expect(await mine.connect(credentials)).toMatchObject({ remaining: 0, solves: first.solves });
    });
  }).pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));
});

it("stores imported solves separately, preserving edits and skipping duplicates without a CLIST connection", async () => {
  await Effect.runPromise(Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    yield* Effect.promise(async () => {
      const ctx = { database, judges: { validateCredentials: vi.fn() } };
      const mine = appRouter.createCaller({ ...ctx, appUser: await createTestAppUser(database) });
      const other = appRouter.createCaller({ ...ctx, appUser: await createTestAppUser(database, "other") });
      const entries = Array.from({ length: 100 }, (_, id) => ({ id: id + 1, name: "Item " + id, slug: "item-" + id, rating: 1200 }));
      const custom = await mine.privateProblems.add({
        title: "My task", rating: 999, link: "https://leetcode.com/contest/week/problems/item-0/", tags: []
      });
      await database.db.insert(schema.leetcodeCatalog).values({ id: 1, entries, checkedAt: 1, reconciledAt: 1 });
      const input = { slugs: entries.map(p => p.slug) };
      await expect(appRouter.createCaller(ctx).leetcode.importSolved(input)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
      await expect(mine.leetcode.importSolved({ slugs: ["item-2", "../unknown"] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(mine.leetcode.importSolved({ slugs: [...input.slugs, "item-0"] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(await mine.privateProblems.list()).toEqual([custom]);
      expect(await mine.leetcode.importSolved({ ...input, difficulties: { "item-1": "HARD" } })).toEqual({ imported: 100 });
      expect(await mine.leetcode.importSolved({ slugs: ["item-0", "item-0", "item-5"] })).toEqual({ imported: 0 });
      expect(await mine.privateProblems.list()).toEqual([custom]);
      expect(await mine.leetcode.imports()).toHaveLength(100);
      expect(await other.leetcode.imports()).toEqual([]);
      await expect(appRouter.createCaller(ctx).leetcode.imports()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
      await mine.leetcode.disconnect();
      expect(await mine.leetcode.imports()).toHaveLength(100);
      expect(await other.privateProblems.list()).toEqual([]);
      expect(await mine.leetcode.status()).toBeNull();
      expect(await database.db.select().from(schema.submissions)).toEqual([]);
      expect((await mine.findProblems.snapshot()).catalog?.problems).toEqual([]);
    });
  }).pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));
});

it("assigns private difficulty defaults for missing problems without publishing them", async () => {
  await Effect.runPromise(Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    yield* Effect.promise(async () => {
      const mine = appRouter.createCaller({ database, judges: { validateCredentials: vi.fn() }, appUser: await createTestAppUser(database) });
      const slugs = ["first", "second", "third", "fourth"];
      await expect(mine.leetcode.importSolved({ slugs, difficulties: { other: "EASY" } })).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect(await mine.leetcode.importSolved({ slugs, difficulties: {
        first: "EASY", second: "MEDIUM", third: "HARD"
      } })).toEqual({ imported: 4 });
      expect(await mine.leetcode.importSolved({ slugs })).toEqual({ imported: 0 });
      expect(await mine.privateProblems.list()).toEqual([]);
      const saved = await mine.leetcode.imports();
      expect(Object.fromEntries(saved.map(row => [row.slug, row.fallbackRating]))).toEqual({
        first: 400, second: 1200, third: 2000, fourth: 1200
      });
      expect(await database.db.select().from(schema.leetcodeCatalog)).toEqual([]);
    });
  }).pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));
});
