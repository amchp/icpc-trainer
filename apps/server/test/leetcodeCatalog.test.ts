import { DatabaseLive, DatabaseServiceTag, schema, type DatabaseService } from "@icpc-trainer/db";
import { Effect } from "effect";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fetchClistSolves, syncLeetcodeCatalog } from "../src/leetcodeCatalog.js";

vi.mock("node:timers/promises", async importOriginal => ({
  ...await importOriginal<typeof import("node:timers/promises")>(),
  setTimeout: vi.fn(async () => {})
}));

const withDatabase = (run: (database: DatabaseService) => Promise<void>) =>
  Effect.runPromise(Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    yield* Effect.promise(() => run(database));
  }).pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));

const credentials = { username: "test", apiKey: "example" };
const get = vi.fn<typeof fetch>();
const problem = (id: number) => ({
  id, name: "Problem " + id, slug: "p-" + id, resource: "leetcode.com", rating: 1000 + id,
  url: null, archive_url: "https://leetcode.com/problems/p-" + id + "/",
  note: "private", system_solved: true, is_favorite: true
});
const page = (offset: number, total: number, ...objects: unknown[]) =>
  Response.json({ meta: { limit: 2, offset, total_count: total, next: "/irrelevant" }, objects });
const read = (database: DatabaseService) => database.db.select().from(schema.leetcodeCatalog).get();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubGlobal("fetch", get.mockReset());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("shares an active import, reads through the short last page and keeps only public fields", async () => {
  await withDatabase(async database => {
    get.mockResolvedValueOnce(page(0, 3, { ...problem(3), n_accepted: 12, n_total: 18, n_attempts: 13 }, problem(2)))
      .mockResolvedValueOnce(page(2, 3, { ...problem(1), rating: null }));
    const run = syncLeetcodeCatalog(database, credentials);
    expect(syncLeetcodeCatalog(database, credentials)).toBe(run);
    expect(await run).toEqual({ full: true, count: 3, scanned: 3 });
    expect(get).toHaveBeenCalledTimes(2);
    expect(delay).toHaveBeenCalledWith(6100);
    const [url, options] = get.mock.calls[0]!;
    expect(String(url)).toBe("https://clist.by/api/v4/problem/?resource=leetcode.com&format=json&order_by=-id&limit=100&offset=0&total_count=true");
    expect(options).toMatchObject({ headers: { Authorization: "ApiKey test:example" }, redirect: "error" });
    expect(String(get.mock.calls[1]![0])).toContain("offset=2");
    expect((await read(database))?.entries).toEqual([
      { id: 3, name: "Problem 3", slug: "p-3", rating: 1003, contestStats: { accepted: 12, total: 18 } },
      { id: 2, name: "Problem 2", slug: "p-2", rating: 1002, contestStats: null },
      { id: 1, name: "Problem 1", slug: "p-1", rating: null, contestStats: null }
    ]);
  });
});

it("backfills old snapshots once, keeps zero solves and skips unusable contest counts", async () => {
  await withDatabase(async database => {
    const entries = [6, 5, 4, 3, 2, 1].map(id => ({ id, slug: "p-" + id, name: "P", rating: 1200 }));
    const now = Date.now() - 1;
    await database.db.insert(schema.leetcodeCatalog).values({ id: 1, entries, checkedAt: now, reconciledAt: now });
    const stats = (id: number, n_accepted: number | null, n_total: number | null) =>
      ({ ...problem(id), n_accepted, n_total });
    get.mockResolvedValueOnce(page(0, 6, stats(6, 0, 100), stats(5, 0, 0)))
      .mockResolvedValueOnce(page(2, 6, stats(4, null, 23), stats(3, 42, null)))
      .mockResolvedValueOnce(page(4, 6, stats(2, 12, 10), stats(1, 8, 8)));
    expect(await syncLeetcodeCatalog(database, credentials)).toEqual({ count: 6, scanned: 6, full: true });
    expect((await read(database))?.entries.map(e => e.contestStats)).toEqual([
      { accepted: 0, total: 100 }, null, null, null, null, { accepted: 8, total: 8 }
    ]);
    vi.advanceTimersByTime(86400000);
    get.mockResolvedValueOnce(page(0, 6, stats(6, 1, 100), stats(5, null, null)));
    expect(await syncLeetcodeCatalog(database, credentials)).toEqual({ count: 6, scanned: 2, full: false });
    const updated = (await read(database))!.entries;
    expect(updated[0]?.contestStats).toEqual({ accepted: 1, total: 100 });
    expect(updated.at(-1)?.contestStats).toEqual({ accepted: 8, total: 8 });
  });
});

it("merges new IDs idempotently and reconciles old corrections weekly and removals on a count change", async () => {
  await withDatabase(async database => {
    const sync = () => syncLeetcodeCatalog(database, credentials);
    get.mockResolvedValueOnce(page(0, 2, problem(3), problem(1)));
    await sync();
    for (let i = 0; i < 2; i++) {
      vi.advanceTimersByTime(86400000);
      get.mockResolvedValueOnce(page(0, 3, problem(4), problem(3)));
      expect(await sync()).toEqual({ count: 3, scanned: 2, full: false });
      expect((await read(database))?.entries.map(p => p.id)).toEqual([4, 3, 1]);
    }
    vi.advanceTimersByTime(5 * 86400000);
    get.mockResolvedValueOnce(page(0, 3, problem(4), problem(3)))
      .mockResolvedValueOnce(page(2, 3, { ...problem(1), rating: 1111 }));
    expect((await sync()).full).toBe(true);
    expect((await read(database))?.entries.at(-1)?.rating).toBe(1111);
    vi.advanceTimersByTime(86400000);
    get.mockResolvedValueOnce(page(0, 3, problem(5), problem(4)))
      .mockResolvedValueOnce(page(2, 3, problem(1)));
    expect((await sync()).full).toBe(true);
    expect((await read(database))?.entries.map(p => p.id)).toEqual([5, 4, 1]);
  });
});

it("retains the last good snapshot on unstable pagination, rejected links and throttling", async () => {
  await withDatabase(async database => {
    const sync = () => syncLeetcodeCatalog(database, credentials);
    get.mockResolvedValueOnce(page(0, 1, problem(1)));
    await sync();
    const previous = await read(database);
    vi.advanceTimersByTime(86400000);
    for (const bad of [
      page(2, 3), page(0, 3, problem(1)), page(2, 3, problem(2)),
      page(2, 3, { ...problem(2), id: 1 }),
      page(2, 3, { ...problem(1), archive_url: "https://example.org/problems/p-1/" }),
      page(2, 3, { ...problem(1), resource: "other" }),
      new Response("private", { status: 429 })
    ]) {
      get.mockResolvedValueOnce(page(0, 3, problem(3), problem(2))).mockResolvedValueOnce(bad);
      await expect(sync()).rejects.toThrow(/CLIST/);
      expect(await read(database)).toEqual(previous);
    }
  });
});

it("fetches only the authenticated coder's system solves, stripping extra fields on every page", async () => {
  get.mockResolvedValueOnce(page(0, 3, problem(3), problem(2))).mockResolvedValueOnce(page(2, 3, problem(1)));
  expect(await fetchClistSolves(credentials)).toEqual({ total: 3, solves: [
    { id: 3, slug: "p-3" }, { id: 2, slug: "p-2" }, { id: 1, slug: "p-1" }
  ] });
  for (const [url, options] of get.mock.calls) {
    const request = new URL(String(url));
    expect(request.origin).toBe("https://clist.by");
    expect(request.searchParams.get("system_solved")).toBe("true");
    expect(request.searchParams.get("resource")).toBe("leetcode.com");
    expect(options?.headers).toEqual({ Authorization: "ApiKey test:example" });
  }
  get.mockResolvedValueOnce(page(0, 1, { ...problem(4), system_solved: false, user_solved: true }));
  await expect(fetchClistSolves(credentials)).rejects.toThrow(/solve flags/);
  get.mockResolvedValueOnce(page(0, 0));
  expect(await fetchClistSolves(credentials)).toEqual({ total: 0, solves: [] });
  get.mockResolvedValueOnce(new Response("", { status: 401 }));
  expect(await fetchClistSolves(credentials)).toBeNull();
  get.mockResolvedValueOnce(new Response("", { status: 429 }));
  await expect(fetchClistSolves(credentials)).rejects.toThrow(/429/);
});

it("reads exactly one authenticated page per follow-up, even with a next link and a large total", async () => {
  get.mockResolvedValueOnce(page(0, 415, problem(888), problem(777)));
  expect(await fetchClistSolves(credentials, 0)).toEqual({
    total: 415, solves: [{ id: 888, slug: "p-888" }, { id: 777, slug: "p-777" }]
  });
  expect(get).toHaveBeenCalledTimes(1);
  get.mockResolvedValueOnce(page(2, 415, problem(666), problem(555)));
  await fetchClistSolves(credentials, 2);
  expect(get).toHaveBeenCalledTimes(2);
  expect(String(get.mock.calls[1]![0])).toContain("offset=2&system_solved=true&total_count=true");
  get.mockResolvedValueOnce(page(4, 415, problem(444)));
  await expect(fetchClistSolves(credentials, 4)).rejects.toThrow(/Incomplete/);
  expect(get).toHaveBeenCalledTimes(3);
});
