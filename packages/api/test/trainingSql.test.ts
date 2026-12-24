import { DatabaseLive, DatabaseServiceTag } from "@icpc-trainer/db";
import { createClient, type InStatement } from "@libsql/client";
import { SQLiteAsyncDialect } from "drizzle-orm/sqlite-core";
import { Effect } from "effect";
import { expect, it, vi } from "vitest";

import { appRouter } from "../src/index.js";
import { createTestAppUser } from "./testAppUser.js";

it("avoids aggregate ORDER BY rejected by hosted Turso in training queries", async () => {
  const plans: InStatement[] = [];
  await Effect.runPromise(Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    yield* Effect.promise(async () => {
      const appUser = await createTestAppUser(database);
      const caller = appRouter.createCaller({ database, appUser, judges: { validateCredentials: vi.fn() } });
      // Capture Drizzle's generated SQL for both individual statements and batches.
      const compile = vi.spyOn(SQLiteAsyncDialect.prototype, "sqlToQuery");
      const capture = async (run: () => Promise<unknown>) => {
        compile.mockClear();
        await run();
        expect(compile).toHaveBeenCalled();
        for (const { value } of compile.mock.results) {
          expect(value.sql).not.toMatch(/\bjson_group_array\s*\([^)]*\border\s+by\b/i);
          plans.push({ sql: `EXPLAIN QUERY PLAN ${value.sql}`, args: value.params });
        }
      };
      try {
        await capture(() => caller.findProblems.snapshot());
        for (const read of [caller.findProblems.overview, caller.upsolving.problemPreview,
          caller.upsolving.overview, caller.contestFinder.overview, caller.upsolving.contests]) {
          for (const input of [{ limit: 50 }, undefined]) {
            await capture(() => read(input));
          }
        }
      } finally {
        compile.mockRestore();
      }
    });
  }).pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));

  const url = process.env.TURSO_CHECK_URL;
  const authToken = process.env.TURSO_CHECK_AUTH_TOKEN;
  if (!url && !authToken) return;
  if (!url?.startsWith("libsql://") || !authToken) {
    throw new Error("Set both TURSO_CHECK_URL (libsql://) and TURSO_CHECK_AUTH_TOKEN.");
  }
  const remote = createClient({ url, authToken });
  try {
    await remote.batch(plans, "read");
  } finally {
    remote.close();
  }
});
