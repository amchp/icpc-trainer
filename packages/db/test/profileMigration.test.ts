import { migrate } from "drizzle-orm/libsql/migrator";
import { sql } from "drizzle-orm";
import { Effect } from "effect";
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { DatabaseLive, DatabaseServiceTag, schema } from "../src/index.js";

it("migrates existing team relationships to profiles while preserving friends and ownership", async () => {
  const program = Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    const previousMigrations = yield* Effect.acquireRelease(
      Effect.sync(() => mkdtempSync(join(tmpdir(), "icpc-profile-migration-"))),
      (folder) => Effect.sync(() => rmSync(folder, { recursive: true, force: true }))
    );
    const source = fileURLToPath(new URL("../drizzle/", import.meta.url));
    const journal = JSON.parse(readFileSync(join(source, "meta/_journal.json"), "utf8"));
    journal.entries = journal.entries.filter((entry: { idx: number }) => entry.idx <= 5);
    mkdirSync(join(previousMigrations, "meta"));
    writeFileSync(join(previousMigrations, "meta/_journal.json"), JSON.stringify(journal));
    for (const entry of journal.entries) copyFileSync(join(source, `${entry.tag}.sql`), join(previousMigrations, `${entry.tag}.sql`));
    yield* Effect.promise(() => migrate(database.db, { migrationsFolder: previousMigrations }));
    const now = new Date("2026-01-01T00:00:00Z");
    const [owner] = yield* Effect.promise(() => database.db.insert(schema.appUsers).values({ clerkUserId: "migration-owner", createdAt: now, updatedAt: now }).returning());
    const [otherOwner] = yield* Effect.promise(() => database.db.insert(schema.appUsers).values({ clerkUserId: "other-owner", createdAt: now, updatedAt: now }).returning());
    const [user] = yield* Effect.promise(() => database.db.insert(schema.users).values({ username: "tourist", judge: "codeforces", createdAt: now, updatedAt: now }).returning());
    yield* Effect.promise(() => database.db.run(sql`insert into app_user_judge_users (app_user_id, user_id, role, created_at, updated_at) values (${owner!.id}, ${user!.id}, 'team', ${now.getTime()}, ${now.getTime()}), (${otherOwner!.id}, ${user!.id}, 'friend', ${now.getTime()}, ${now.getTime()})`));
    yield* database.migrate;
    const rows = yield* Effect.promise(() => database.db.select().from(schema.appUserJudgeUsers).all());
    expect(rows).toEqual(expect.arrayContaining([
      { appUserId: owner!.id, userId: user!.id, role: "profile", createdAt: now, updatedAt: now },
      { appUserId: otherOwner!.id, userId: user!.id, role: "friend", createdAt: now, updatedAt: now }
    ]));
    yield* database.migrate;
    expect(yield* Effect.promise(() => database.db.select().from(schema.appUserJudgeUsers).all())).toHaveLength(2);
  });
  await Effect.runPromise(Effect.scoped(program).pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));
});
