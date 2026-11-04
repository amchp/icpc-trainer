import { appUserJudgeUsers, DatabaseLive, DatabaseServiceTag, schema } from "@icpc-trainer/db";
import { JUDGES, USER_TYPES } from "@icpc-trainer/shared";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import { appRouter } from "../src/index.js";
import { createTestAppUser } from "./testAppUser.js";

const { users } = schema;

describe("user roster routers", () => {
  it("starts friend submission sync after saving the friend and skips rejected additions", async () => {
    const program = Effect.gen(function* () {
      const database = yield* DatabaseServiceTag;
      yield* database.migrate;
      const appUser = yield* Effect.promise(() => createTestAppUser(database));
      const startFriendSubmissionSync = vi.fn(async (input: { readonly appUserId: number }) => {
        const links = await database.db.select().from(appUserJudgeUsers)
          .where(eq(appUserJudgeUsers.appUserId, input.appUserId)).all();
        expect(links).toMatchObject([{ role: USER_TYPES.Friend }]);
      });
      const caller = appRouter.createCaller({
        database,
        appUser,
        judges: {
          validateCredentials: async () => undefined,
          startFriendSubmissionSync
        }
      });

      const roster = yield* Effect.promise(() => caller.friends.add({
        username: "tourist",
        judge: JUDGES.Codeforces
      }));
      expect(roster.users).toMatchObject([{ username: "tourist", judge: JUDGES.Codeforces }]);
      expect(startFriendSubmissionSync).toHaveBeenCalledExactlyOnceWith({ appUserId: appUser.id });

      yield* Effect.promise(() => expect(caller.friends.add({
        username: "tourist",
        judge: JUDGES.Codeforces
      })).rejects.toThrow("tourist is already saved as a friend user."));
      expect(startFriendSubmissionSync).toHaveBeenCalledTimes(1);
    });

    await Effect.runPromise(program.pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));
  });

  it("adds profiles through a create-only endpoint", async () => {
    const program = Effect.gen(function* () {
      const database = yield* DatabaseServiceTag;
      yield* database.migrate;
      const appUser = yield* Effect.promise(() => createTestAppUser(database));
      const caller = appRouter.createCaller({
        database,
        appUser,
        judges: {
          validateCredentials: async () => undefined
        }
      });

      yield* Effect.promise(() => caller.profiles.add({
        username: "tourist",
        judge: JUDGES.Codeforces
      }));

      yield* Effect.promise(() =>
        expect(caller.profiles.add({
          username: "tourist",
          judge: JUDGES.Codeforces
        })).rejects.toThrow("tourist is already saved as a profile.")
      );

      return {
        users: yield* Effect.promise(() => database.db.select().from(users).where(eq(users.username, "tourist")).all()),
        roles: yield* Effect.promise(() => database.db.select().from(appUserJudgeUsers).all())
      };
    });

    const result = await Effect.runPromise(
      program.pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))),
    );

    expect(result.users).toHaveLength(1);
    expect(result.users[0]).toMatchObject({
      username: "tourist",
      judge: JUDGES.Codeforces
    });
    expect(result.roles).toMatchObject([{ role: USER_TYPES.Profile }]);
  });

  it("returns a conflict when adding a friend that already exists as another user type", async () => {
    const program = Effect.gen(function* () {
      const database = yield* DatabaseServiceTag;
      yield* database.migrate;
      const appUser = yield* Effect.promise(() => createTestAppUser(database));
      const caller = appRouter.createCaller({
        database,
        appUser,
        judges: {
          validateCredentials: async () => undefined
        }
      });

      yield* Effect.promise(() => caller.profiles.add({
        username: "tourist",
        judge: JUDGES.Codeforces
      }));

      yield* Effect.promise(() =>
        expect(caller.friends.add({
          username: "tourist",
          judge: JUDGES.Codeforces
        })).rejects.toThrow("tourist is already saved as a profile.")
      );

      return {
        users: yield* Effect.promise(() => database.db.select().from(users).where(eq(users.username, "tourist")).all()),
        roles: yield* Effect.promise(() => database.db.select().from(appUserJudgeUsers).all())
      };
    });

    const result = await Effect.runPromise(
      program.pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))),
    );

    expect(result.users).toHaveLength(1);
    expect(result.users[0]).toMatchObject({
      username: "tourist",
      judge: JUDGES.Codeforces
    });
    expect(result.roles).toMatchObject([{ role: USER_TYPES.Profile }]);
  });
});
