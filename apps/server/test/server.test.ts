import { DatabaseLive, DatabaseServiceTag } from "@icpc-trainer/db";
import { sql } from "drizzle-orm";
import { Effect } from "effect";
import process from "node:process";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  JudgeAPIError,
  JudgeCredentialError,
  type Judge,
  JudgeNotFoundError,
  JudgeUnavailableError
} from "../judges/judges.js";
import type { ServerConfig } from "../src/config.js";
import { formatJudgeError } from "../src/judgeErrorFormatting.js";
import { startServer } from "../src/server.js";
import { testServerConfig } from "./testServerConfig.js";

const originalCredentialKey = process.env.ICPC_TRAINER_CREDENTIAL_KEY;

const testJudge = (syncContestFinderCatalog: Judge["syncContestFinderCatalog"]): Judge => ({
  sync: async function* () {},
  syncFriendSubmissions: () => Effect.succeed({
    friendsProcessed: 0
  }),
  syncContestFinderCatalog,
  refetchContest: () => Effect.void
});

const withTestServer = async <A>(
  config: ServerConfig,
  options: Parameters<typeof startServer>[1],
  run: (url: string) => Promise<A>
): Promise<A> => {
  const program = Effect.gen(function* () {
    const started = yield* startServer(config, options);
    return yield* Effect.promise(() => run(started.url));
  });

  return await Effect.runPromise(
    program.pipe(
      Effect.provide(DatabaseLive({ url: ":memory:" })),
      Effect.scoped
    )
  );
};

afterEach(() => {
  vi.unstubAllGlobals();
  if (originalCredentialKey === undefined) {
    delete process.env.ICPC_TRAINER_CREDENTIAL_KEY;
  } else {
    process.env.ICPC_TRAINER_CREDENTIAL_KEY = originalCredentialKey;
  }
});

describe("formatJudgeError", () => {
  it("formats credential errors with the provider detail", () => {
    expect(
      formatJudgeError(
        new JudgeCredentialError({
          judgeId: "104217",
          cause: "Contest is private. Access denied."
        })
      )
    ).toBe("Credential error for 104217. Contest is private. Access denied.");
  });

  it("formats common judge failures without Effect fiber wrapper text", () => {
    expect(
      formatJudgeError(new JudgeNotFoundError({ resource: "contest", judgeId: "999999" }))
    ).toBe("Contest not found on judge: 999999.");
    expect(formatJudgeError(new JudgeAPIError({ judgeId: "codeforces", cause: "Rate limit" }))).toBe(
      "Judge API rejected the request for codeforces. Rate limit"
    );
    expect(
      formatJudgeError(new JudgeUnavailableError({ judgeId: "qoj", cause: new Error("HTTP 502") }))
    ).toBe("Judge is unavailable for qoj. HTTP 502");
  });

});

describe("internal task endpoints", () => {
  it("rejects catalog sync requests without TASK_TOKEN authorization", async () => {
    let syncCalls = 0;

    const response = await withTestServer(
      testServerConfig("task-secret"),
      {
        judgeRegistry: {
          codeforces: testJudge(() => {
            syncCalls += 1;
            return Effect.succeed({
              contestsUpserted: 1,
              regularContestsImported: 0,
              regularProblemsImported: 0
            });
          }),
          qoj: testJudge(() => {
            syncCalls += 1;
            return Effect.succeed({
              contestsUpserted: 1,
              regularContestsImported: 0,
              regularProblemsImported: 0
            });
          })
        }
      },
      (url) => fetch(`${url}/internal/tasks/catalog-sync`, { method: "POST" })
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ ok: false, error: "Unauthorized." });
    expect(syncCalls).toBe(0);
  });

  it("runs every judge catalog sync from the protected task endpoint", async () => {
    const syncedProviders: string[] = [];

    const response = await withTestServer(
      testServerConfig("task-secret"),
      {
        judgeRegistry: {
          codeforces: testJudge(() => {
            syncedProviders.push("codeforces");
            return Effect.succeed({
              contestsUpserted: 2,
              regularContestsImported: 1,
              regularProblemsImported: 3
            });
          }),
          qoj: testJudge(() => {
            syncedProviders.push("qoj");
            return Effect.succeed({
              contestsUpserted: 4,
              regularContestsImported: 0,
              regularProblemsImported: 0
            });
          })
        }
      },
      (url) => fetch(`${url}/internal/tasks/catalog-sync`, {
        method: "POST",
        headers: {
          authorization: "Bearer task-secret"
        }
      })
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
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
    expect(syncedProviders).toEqual(["codeforces", "qoj"]);
  });

  it("does not expose the catalog sync endpoint when TASK_TOKEN is not configured", async () => {
    const response = await withTestServer(
      testServerConfig(),
      {
        judgeRegistry: {
          codeforces: testJudge(() => Effect.succeed({
            contestsUpserted: 1,
            regularContestsImported: 0,
            regularProblemsImported: 0
          })),
          qoj: testJudge(() => Effect.succeed({
            contestsUpserted: 1,
            regularContestsImported: 0,
            regularProblemsImported: 0
          }))
        }
      },
      (url) => fetch(`${url}/internal/tasks/catalog-sync`, {
        method: "POST",
        headers: {
          authorization: "Bearer task-secret"
        }
      })
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ ok: false, error: "TASK_TOKEN is not configured." });
  });
});

it("negotiates compressed tRPC batches while preserving identity responses", async () => {
  await withTestServer(testServerConfig(), {}, async (url) => {
    const batch = Array(16).fill("health.ping").join(",");
    for (const encoding of ["gzip", "br", "identity"]) {
      const response = await fetch(`${url}/trpc/${batch}?batch=1`, { headers: { "accept-encoding": encoding } });
      expect(response.status).toBe(200);
      expect(response.headers.get("content-encoding")).toBe(encoding === "identity" ? null : encoding);
      expect(response.headers.get("vary")).toContain("Accept-Encoding");
      expect(await response.json()).toEqual(Array(16).fill({
        result: { data: expect.objectContaining({ ok: true, database: "ok" }) }
      }));
    }
  });
});

describe("database readiness", () => {
  it("refuses remote-style startup when the migration journal is behind", async () => {
    const config = {
      ...testServerConfig(),
      database: {
        ...testServerConfig().database,
        autoMigrate: false
      }
    };

    const program = Effect.gen(function* () {
      const database = yield* DatabaseServiceTag;
      yield* database.migrate;
      yield* Effect.promise(() => database.db.run(sql`
        delete from __drizzle_migrations
        where created_at = (select max(created_at) from __drizzle_migrations)
      `));
      return yield* startServer(config);
    });

    await expect(Effect.runPromise(program.pipe(
      Effect.provide(DatabaseLive({ url: ":memory:" })),
      Effect.scoped
    ))).rejects.toThrow("Remote database is not migrated or is unavailable");
  });

  it("starts in remote mode after migrations and serves a healthy readiness response", async () => {
    const config = {
      ...testServerConfig(),
      database: {
        ...testServerConfig().database,
        autoMigrate: false
      }
    };
    const program = Effect.gen(function* () {
      const database = yield* DatabaseServiceTag;
      yield* database.migrate;
      const started = yield* startServer(config);
      return yield* Effect.promise(() => fetch(`${started.url}/health`));
    });

    const response = await Effect.runPromise(program.pipe(
      Effect.provide(DatabaseLive({ url: ":memory:" })),
      Effect.scoped
    ));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ ok: true, database: "ok" });
  });

  it("returns a non-200 readiness response if the migration journal becomes stale", async () => {
    const program = Effect.gen(function* () {
      const database = yield* DatabaseServiceTag;
      const started = yield* startServer(testServerConfig());
      yield* Effect.promise(() => database.db.run(sql`
        delete from __drizzle_migrations
        where created_at = (select max(created_at) from __drizzle_migrations)
      `));
      return yield* Effect.promise(() => fetch(`${started.url}/health`));
    });

    const response = await Effect.runPromise(program.pipe(
      Effect.provide(DatabaseLive({ url: ":memory:" })),
      Effect.scoped
    ));

    expect(response.status).not.toBe(200);
  });
});
