import { type DatabaseService, DatabaseLive, DatabaseServiceTag } from "@icpc-trainer/db";
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import { JudgeAPIError, type Judge } from "../judges/judges.js";
import { runContestFinderCatalogSyncJob } from "../src/contestFinderCatalogSync.js";

const withDatabase = async <A>(run: (database: DatabaseService) => Promise<A>): Promise<A> => {
  const program = Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    return yield* Effect.promise(() => run(database));
  });

  return await Effect.runPromise(program.pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));
};

const testJudge = (syncContestFinderCatalog: Judge["syncContestFinderCatalog"]): Judge => ({
  sync: async function* () {},
  syncFriendSubmissions: () => Effect.succeed({
    friendsProcessed: 0
  }),
  syncContestFinderCatalog,
  refetchContest: () => Effect.void
});

describe("runContestFinderCatalogSyncJob", () => {
  it("runs every judge catalog sync", async () => {
    await withDatabase(async (database) => {
      const result = await runContestFinderCatalogSyncJob(database, {
        codeforces: testJudge(() => Effect.succeed({
          contestsUpserted: 2,
          regularContestsImported: 1,
          regularProblemsImported: 3
        })),
        qoj: testJudge(() => Effect.succeed({
          contestsUpserted: 4,
          regularContestsImported: 0,
          regularProblemsImported: 0
        }))
      });

      expect(result).toEqual({
        ok: true,
        providers: [
          {
            provider: "codeforces",
            ok: true,
            contestsUpserted: 2,
            regularContestsImported: 1,
            regularProblemsImported: 3
          },
          {
            provider: "qoj",
            ok: true,
            contestsUpserted: 4,
            regularContestsImported: 0,
            regularProblemsImported: 0
          }
        ]
      });
    });
  });

  it("isolates CLIST failures and redacts unexpected upstream errors", async () => {
    const judge = testJudge(() => Effect.succeed({
      contestsUpserted: 1, regularContestsImported: 0, regularProblemsImported: 0
    }));
    const request = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("sensitive-credential"));
    try {
      await withDatabase(async database => {
        const result = await runContestFinderCatalogSyncJob(database, { codeforces: judge, qoj: judge },
          { username: "example", apiKey: "sensitive-credential" });
        expect(result.ok).toBe(false);
        expect(result.providers.map(p => p.ok)).toEqual([true, true]);
        expect(result.leetcode?.ok).toBe(false);
        expect(JSON.stringify(result)).not.toContain("sensitive-credential");
      });
    } finally {
      request.mockRestore();
    }
  });

  it("reports a judge failure as a failed job result", async () => {
    await withDatabase(async (database) => {
      const result = await runContestFinderCatalogSyncJob(database, {
        codeforces: testJudge(() => Effect.succeed({
          contestsUpserted: 2,
          regularContestsImported: 1,
          regularProblemsImported: 3
        })),
        qoj: testJudge(() => Effect.fail(new Error("QOJ catalog unavailable")))
      });

      expect(result).toEqual({
        ok: false,
        providers: [
          {
            provider: "codeforces",
            ok: true,
            contestsUpserted: 2,
            regularContestsImported: 1,
            regularProblemsImported: 3
          },
          {
            provider: "qoj",
            ok: false,
            contestsUpserted: 0,
            regularContestsImported: 0,
            regularProblemsImported: 0,
            error: "QOJ catalog unavailable"
          }
        ]
      });
    });
  });

  it("unwraps Effect fiber failures to report judge error details", async () => {
    await withDatabase(async (database) => {
      const result = await runContestFinderCatalogSyncJob(database, {
        codeforces: testJudge(() => Effect.succeed({
          contestsUpserted: 2,
          regularContestsImported: 1,
          regularProblemsImported: 3
        })),
        qoj: testJudge(() => Effect.fail(
          new JudgeAPIError({
            judgeId: "qoj",
            cause: "QOJ returned HTTP 403: Cloudflare challenge"
          })
        ))
      });

      expect(result.providers[1]).toEqual({
        provider: "qoj",
        ok: false,
        contestsUpserted: 0,
        regularContestsImported: 0,
        regularProblemsImported: 0,
        error: "Judge API rejected the request for qoj. QOJ returned HTTP 403: Cloudflare challenge"
      });
    });
  });
});
