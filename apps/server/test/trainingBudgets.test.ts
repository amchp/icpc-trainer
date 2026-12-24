import { DatabaseLive, DatabaseServiceTag, schema, type DatabaseService } from "@icpc-trainer/db";
import { JUDGES, SUBMISSION_STATUSES, USER_TYPES } from "@icpc-trainer/shared";
import { Effect } from "effect";
import { get } from "node:http";
import { gunzipSync } from "node:zlib";
import { expect, it, vi } from "vitest";

import * as auth from "../src/auth.js";
import { startServer } from "../src/server.js";
import { createTestAppUser } from "./testAppUser.js";
import { testServerConfig } from "./testServerConfig.js";

async function seed({ db }: DatabaseService, appUserId: number) {
  const now = new Date("2026-01-01T00:00:00Z");
  const base = { judge: JUDGES.Codeforces, createdAt: now, updatedAt: now };
  const users = await db.insert(schema.users).values(Array.from({ length: 61 }, (_, i) => ({
    ...base, username: `user-${i}`
  }))).returning();
  await db.insert(schema.appUserJudgeUsers).values(users.map(({ id }, i) => ({
    appUserId, userId: id, role: i === 0 ? USER_TYPES.Profile : USER_TYPES.Friend, createdAt: now, updatedAt: now
  })));
  const contests = await db.insert(schema.contests).values(Array.from({ length: 120 }, (_, i) => ({
    ...base, judgeId: String(i), name: `Training round ${i}`, link: `https://codeforces.com/contest/${i}`
  }))).returning();
  const problems = await db.insert(schema.problems).values(contests.flatMap((contest) =>
    Array.from("ABCDEFGHIJ", (letter, i) => ({
      ...base, contestId: contest.id, judgeId: contest.judgeId + letter,
      name: `Problem ${letter} in round ${contest.judgeId}`, link: `${contest.link}/problem/${letter}`,
      rating: 800 + i * 100, solves: 1000 - i, solvePercentage: 70 - i
    }))
  )).returning();
  await db.insert(schema.problemTags).values(problems.flatMap(({ id }) =>
    ["math", "dp", "greedy"].map((tag) => ({ problemId: id, tag }))));
  await db.insert(schema.userContestStates).values(contests.map(({ id }, i) => ({
    userId: users[i < 60 ? 0 : i - 59]!.id, contestId: id, simulated: i < 60,
    submissionCount: 2, distinctProblemCount: 2, acceptedCount: 0, updatedAt: now
  })));
  await db.insert(schema.submissions).values([
    ...contests.slice(0, 60).flatMap((contest) => problems.filter((p) => p.contestId === contest.id).slice(0, 2)
      .map((p) => ({ userId: users[0]!.id, problemId: p.id, status: SUBMISSION_STATUSES.WA }))),
    ...users.slice(1).map(({ id }) => ({ userId: id, problemId: problems[0]!.id, status: SUBMISSION_STATUSES.AC }))
  ].map((row, i) => ({ ...base, ...row, judgeId: String(i), submittedAt: now })));
}

// fetch transparently decodes gzip. Count the actual HTTP body before decoding.
function getBatch(url: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    get(url, { headers: { "accept-encoding": "gzip" } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("error", reject);
      res.on("end", () => {
        if (res.statusCode !== 200 || res.headers["content-encoding"] !== "gzip") {
          reject(new Error(`Expected gzip HTTP 200, got ${res.statusCode} ${res.headers["content-encoding"]}`));
        } else resolve(Buffer.concat(chunks));
      });
    }).on("error", reject);
  });
}

it("bounds training page transfers, database round trips and statement counts", async () => {
  let trips = 0;
  let statements = 0;
  const layer = DatabaseLive({ url: ":memory:", onQuery: (count) => { trips++; statements += count; } });
  await Effect.runPromise(Effect.gen(function* () {
    const db = yield* DatabaseServiceTag;
    const server = yield* startServer(testServerConfig());
    yield* Effect.promise(async () => {
      const user = await createTestAppUser(db);
      await seed(db, user.id);
      const login = vi.spyOn(auth, "appUserFromHttpRequest").mockResolvedValue(user);
      try {
        const url = server.url + "/trpc/findProblems.snapshot";
        const snapshot = async (input: object) => {
          trips = statements = 0;
          const body = await getBatch(url + "?" + new URLSearchParams({ input: JSON.stringify(input) }));
          const decoded = gunzipSync(body);
          const data = JSON.parse(decoded.toString()).result.data;
          console.info("problem snapshot", { trips, statements, gzip: body.length, raw: decoded.length });
          return { data, bytes: body.length };
        };
        const cold = await snapshot({});
        expect(cold.data.catalog.problems).toHaveLength(1200);
        expect(cold.data.personal.friendCounts[0]).toBe(60);
        expect(cold.bytes).toBeLessThan(20_000);
        expect(trips).toBeLessThanOrEqual(6);
        expect(statements).toBeLessThanOrEqual(14);
        const { versions } = cold.data;
        const warm = await snapshot({ catalog: versions.catalog, statistics: versions.statistics });
        expect(warm.data).toEqual({ versions, personal: cold.data.personal });
        expect(warm.bytes).toBeLessThan(1_000);
        expect(statements).toBeLessThanOrEqual(8);
        expect(trips).toBeLessThanOrEqual(2);
        trips = statements = 0;
        const unchanged = await fetch(url + "?" + new URLSearchParams({ input: JSON.stringify(versions) }));
        expect(await unchanged.json()).toEqual({ result: { data: { versions } } });
        expect(trips).toBe(1);
        expect(statements).toBe(2);
        for (const { path, counts, sql, bytes, raw, previewOnly } of [
          { path: "findProblems.overview,upsolving.overview", counts: [1200, 600], sql: 4, bytes: [3200, 32000], raw: [47000, 630000] },
          { path: "findProblems.overview,upsolving.problemPreview", counts: [1200, 50], sql: 2, bytes: [2200], raw: [33000], previewOnly: true },
          { path: "contestFinder.overview,upsolving.contests", counts: [60, 60], sql: 2, bytes: [2000, 2300], raw: [24000, 29000] },
          { path: "leaderboard.list", counts: [60], sql: 1, bytes: [600, 650], raw: [4900, 5800] }
        ]) {
          for (const preview of previewOnly ? [true] : [true, false]) {
            const input = counts.map(() => ({
              ...(path === "leaderboard.list" ? { scope: "all" } : {}),
              ...(preview ? { limit: 50 } : {})
            }));
            const params = new URLSearchParams({ batch: "1", input: JSON.stringify({ ...input }) });
            trips = statements = 0;
            const body = await getBatch(`${server.url}/trpc/${path}?${params}`);
            const decoded = gunzipSync(body);
            const responses = JSON.parse(decoded.toString());
            const label = `${path} ${preview ? "preview" : "full"}`;
            expect(responses, label).toHaveLength(counts.length);
            counts.forEach((count, i) => {
              const data = responses[i].result.data;
              expect(data.rows ?? data.contests, label).toHaveLength(preview ? 50 : count);
              if (path.split(",")[i] === "upsolving.overview") {
                expect(data.contests, label).toHaveLength(preview ? 50 : 60);
              }
            });
            console.info(label, { trips, statements, gzip: body.length, raw: decoded.length });
            expect(trips, label).toBeGreaterThan(0);
            expect(trips, label).toBeLessThanOrEqual(counts.length);
            expect(statements, label).toBeLessThanOrEqual(sql);
            expect(decoded.length, label).toBeLessThanOrEqual(raw[preview ? 0 : 1]!);
            expect(body.length, label).toBeLessThanOrEqual(bytes[preview ? 0 : 1]!);
          }
        }
      } finally {
        login.mockRestore();
      }
    });
  }).pipe(Effect.provide(layer), Effect.scoped));
});
