import {
  AppUserIdTag,
  appRouter,
  type JudgeSyncEvent,
  JudgeSyncEventType,
  JudgeSyncStep,
  SyncStepStatus
} from "@icpc-trainer/api";
import { type DatabaseService, DatabaseLive, DatabaseServiceTag, schema } from "@icpc-trainer/db";
import { JUDGES, SUBMISSION_STATUSES, USER_TYPES, type JudgeProvider } from "@icpc-trainer/shared";
import { and, eq, sql } from "drizzle-orm";
import { SQLiteAsyncDialect } from "drizzle-orm/sqlite-core";
import { Effect } from "effect";
import { Buffer } from "node:buffer";
import process from "node:process";
import { afterEach, describe, expect, it, vi } from "vitest";

import { upsertUserContestState } from "../judges/contestParticipation.js";
import { makeCodeforcesJudge } from "../judges/codeforces.js";
import {
  JudgeAPIError,
  type Judge,
  type SyncFriendSubmissionsResult
} from "../judges/judges.js";
import type { QojPlaygroundClient } from "../judges/qoj.js";
import { upsertFetchedContest } from "../judges/sync/catalogImport.js";
import { syncUserSubmissions } from "../judges/sync/persistence.js";
import { syncCodeforcesFriendSubmissions } from "../judges/sync/codeforcesFriendSubmissions.js";
import { createCodeforcesJudgeSync, type CodeforcesSyncOperations } from "../judges/sync/sync_codeforces.js";
import { createQojJudgeSync } from "../judges/sync/sync_qoj.js";
import { createJudgeSyncService, emptySummary, finalEvent } from "../judges/sync/sync.js";
import { createTestAppUser } from "./testAppUser.js";

const { appUserJudgeUsers, contests, problems, problemTags, submissions, userContestStates, users } = schema;

const originalCredentialKey = process.env.ICPC_TRAINER_CREDENTIAL_KEY;

const jsonResponse = (payload: unknown): Response =>
  ({
    ok: true,
    status: 200,
    json: async () => payload
  }) as Response;

const collect = async <T>(iterable: AsyncIterable<T>): Promise<readonly T[]> => {
  const values: T[] = [];
  for await (const value of iterable) {
    values.push(value);
  }
  return values;
};

const expectStepEvent = (
  step: JudgeSyncStep,
  values: {
    readonly stepStatus?: SyncStepStatus;
    readonly current?: string;
    readonly total?: number;
    readonly processed?: number;
  } = {}
): unknown =>
  expect.objectContaining({
    type: JudgeSyncEventType.Step,
    step,
    ...values
  });

const isStepEvent = (
  event: JudgeSyncEvent,
  step: JudgeSyncStep,
  values: {
    readonly stepStatus?: SyncStepStatus;
    readonly current?: string;
    readonly total?: number;
    readonly processed?: number;
  } = {}
): boolean =>
  event.type === JudgeSyncEventType.Step &&
  event.step === step &&
  (values.stepStatus === undefined || event.stepStatus === values.stepStatus) &&
  (values.current === undefined || event.current === values.current) &&
  (values.total === undefined || event.total === values.total) &&
  (values.processed === undefined || event.processed === values.processed);

const nextTick = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};

const withDatabase = async <A>(
  run: (database: DatabaseService, appUserId: number) => Promise<A>,
  options: {
    readonly saveCredentials?: boolean;
    readonly onQuery?: () => void;
  } = {}
): Promise<A> => {
  process.env.ICPC_TRAINER_CREDENTIAL_KEY = Buffer.alloc(32, 7).toString("base64");

  const program = Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    const appUser = yield* Effect.promise(() => createTestAppUser(database));
    if (options.saveCredentials !== false) {
      const caller = appRouter.createCaller({
        database,
        appUser,
        judges: {
          validateCredentials: async () => undefined
        }
      });
      yield* Effect.promise(() =>
        caller.credentials.save({
          provider: "codeforces",
          providerUserKey: "tourist",
          codeforces: {
            apiKey: "key",
            apiSecret: "secret"
          }
        })
      );
    }

    return yield* Effect.promise(() => run(database, appUser.id));
  });

  return await Effect.runPromise(program.pipe(Effect.provide(DatabaseLive({
    url: ":memory:",
    onQuery: options.onQuery
  }))));
};

async function totalChanges(database: DatabaseService) {
  const row = await database.db.get<{ count: number }>(sql`select total_changes() as count`);
  return row.count;
}

const attachProfileUser = async (
  database: DatabaseService,
  appUserId: number,
  username: string,
  judge: JUDGES
): Promise<void> => {
  const user = await database.db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.username, username), eq(users.judge, judge)))
    .get();
  if (user === undefined) {
    throw new Error(`Expected ${judge} user ${username} to exist.`);
  }

  const timestamp = new Date("2025-01-01T00:00:00.000Z");
  await database.db
    .insert(appUserJudgeUsers)
    .values({
      appUserId,
      userId: user.id,
      role: USER_TYPES.Profile,
      createdAt: timestamp,
      updatedAt: timestamp
    })
    .onConflictDoNothing()
    .run();
};

const codeforcesResponse = (result: unknown): Response =>
  jsonResponse({ status: "OK", result });

type CodeforcesTestJudge = CodeforcesSyncOperations;
type TestJudge = CodeforcesTestJudge | QojPlaygroundClient;

const withTestSync = (
  database: DatabaseService,
  provider: JudgeProvider,
  judge: TestJudge | Judge
): Judge => {
  if ("sync" in judge) {
    return judge;
  }

  let syncedJudge: Judge;
  syncedJudge = {
    sync: (input) => provider === "codeforces"
      ? createCodeforcesJudgeSync(database, input, judge as CodeforcesTestJudge)
      : createQojJudgeSync(database, input, judge as QojPlaygroundClient),
    syncFriendSubmissions: () => Effect.succeed({
      friendsProcessed: 0
    } satisfies SyncFriendSubmissionsResult),
    syncContestFinderCatalog: () => Effect.succeed({
      contestsUpserted: 0,
      regularContestsImported: 0,
      regularProblemsImported: 0
    }),
    refetchContest: () => Effect.void
  };

  return syncedJudge;
};

const createSyncService = (
  database: DatabaseService,
  registry: Partial<Record<JudgeProvider, TestJudge | Judge>> = {}
) => createJudgeSyncService({
  codeforces: makeCodeforcesJudge(database),
  ...Object.fromEntries(
    Object.entries(registry).map(([provider, judge]) => [
      provider,
      withTestSync(database, provider as JudgeProvider, judge)
    ])
  )
});

describe("createJudgeSyncService", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalCredentialKey === undefined) {
      delete process.env.ICPC_TRAINER_CREDENTIAL_KEY;
    } else {
      process.env.ICPC_TRAINER_CREDENTIAL_KEY = originalCredentialKey;
    }
  });

  it("recomputes training ratings without compounding them or replacing regular CF ratings", async () => {
    await withDatabase(async (database) => {
      const refresh = (judge: JUDGES, judgeId: string, link: string, rating?: number) =>
        Effect.runPromise(upsertFetchedContest(database, judge, {
          judgeId, link, name: "Round", participants: 242, stars: 4,
          problems: [{ judgeId: judgeId + "A", link: link + "/problem/A", name: "A", solves: 161, rating }]
        }));
      await refresh(JUDGES.Codeforces, "566", "https://codeforces.com/contest/566", 1350);
      const refreshAll = async () => {
        await refresh(JUDGES.Codeforces, "566", "https://codeforces.com/contest/566");
        await refresh(JUDGES.Qoj, "3347", "https://qoj.ac/contest/3347");
        await refresh(JUDGES.Codeforces, "100566", "https://codeforces.com/gym/100566");
      };
      await refreshAll();
      const before = await totalChanges(database);
      await refreshAll();
      expect(await totalChanges(database)).toBe(before);
      const result = await database.db.select({
        id: problems.judgeId, rating: problems.rating, percent: problems.solvePercentage
      }).from(problems).orderBy(problems.id);
      expect(result).toEqual([
        { id: "566A", rating: 1350, percent: 67 },
        { id: "3347A", rating: 2100, percent: 67 },
        { id: "100566A", rating: 1900, percent: 67 }
      ]);
    });
  });

  it("keeps published Cup ratings on QOJ sync while refreshing counts and unrated tasks", async () => {
    await withDatabase(async (database) => {
      await database.db.insert(schema.contestFields).values({
        key: "qoj:3347", source: "cup", startedAt: 1000, duration: 18000, format: "ICPC",
        tasks: [{ id: "17159", rating: 2100, publishedRating: 2200 }, { id: "17160", rating: 2500 }],
        revision: "first", capturedAt: Date.now()
      });
      for (const solves of [20, 161]) {
        await Effect.runPromise(upsertFetchedContest(database, JUDGES.Qoj, {
          judgeId: "3347", link: "https://qoj.ac/contest/3347", name: "Stage", participants: 242, stars: 4,
          problems: ["17159", "17160"].map(judgeId => ({
            judgeId, name: judgeId, link: `https://qoj.ac/contest/3347/problem/${judgeId}`, solves
          }))
        }));
      }
      expect(await database.db.select({
        id: problems.judgeId, solves: problems.solves, rating: problems.rating
      }).from(problems).orderBy(problems.judgeId)).toEqual([
        { id: "17159", solves: 161, rating: 2200 },
        { id: "17160", solves: 161, rating: 2100 }
      ]);
    });
  });

  it("skips unchanged participation writes and preserves real submissions over placeholders", async () => {
    await withDatabase(async (database) => {
      const now = new Date("2026-01-01T00:00:00Z");
      const user = await database.db.insert(users).values({
        username: "friend", judge: JUDGES.Codeforces, createdAt: now, updatedAt: now
      }).returning().get();
      const contest = await database.db.insert(contests).values({
        judge: JUDGES.Codeforces, judgeId: "100566", name: "Gym",
        link: "https://codeforces.com/gym/100566", createdAt: now, updatedAt: now
      }).returning().get();
      const save = (entries: Parameters<typeof upsertUserContestState>[3]) =>
        upsertUserContestState(database, user.id, contest.id, entries);
      const attempt = { judgeProblemId: "A", verdict: SUBMISSION_STATUSES.WA, submittedAt: now };
      expect(await save([])).toBe(true);
      expect(await save([attempt])).toBe(true);
      const before = await totalChanges(database);
      expect(await save([attempt])).toBe(true);
      expect(await save([])).toBe(false);
      expect(await totalChanges(database)).toEqual(before);
      await save([{ ...attempt, verdict: SUBMISSION_STATUSES.AC }]);
      expect(await database.db.select().from(userContestStates).get()).toMatchObject({
        submissionCount: 1, acceptedCount: 1, lastSubmissionAt: now
      });
    }, { saveCredentials: false });
  });

  it("completes without Codeforces calls when there are no profiles or friends", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const events = await withDatabase(
      (database, appUserId) => collect(createSyncService(database).sync({ provider: "codeforces", appUserId })),
      { saveCredentials: false }
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(events.at(-1)).toMatchObject({
      type: "completed",
      stepsLeft: 0,
      summary: {
        usersProcessed: 0,
        errors: 0
      }
    });
  });

  it.each(["codeforces", "qoj"] as const)("includes friends in the main %s sync and isolates the roster", async (provider) => {
    await withDatabase(async (database, appUserId) => {
      const judge = provider === "codeforces" ? JUDGES.Codeforces : JUDGES.Qoj;
      const otherJudge = judge === JUDGES.Codeforces ? JUDGES.Qoj : JUDGES.Codeforces;
      const timestamp = new Date("2025-01-01T00:00:00.000Z");
      const otherAppUser = await createTestAppUser(database, "other-app-user");
      const roster = [
        { username: "profiles-user", judge, appUserId, role: USER_TYPES.Profile },
        { username: "friend-user", judge, appUserId, role: USER_TYPES.Friend },
        { username: "generic-user", judge, appUserId, role: USER_TYPES.User },
        { username: "other-friend", judge, appUserId: otherAppUser.id, role: USER_TYPES.Friend },
        { username: "other-judge-friend", judge: otherJudge, appUserId, role: USER_TYPES.Friend }
      ];
      for (const entry of roster) {
        const [user] = await database.db.insert(users).values({
          username: entry.username, judge: entry.judge, createdAt: timestamp, updatedAt: timestamp
        }).returning().all();
        if (user === undefined) throw new Error("Expected seeded roster user.");
        await database.db.insert(appUserJudgeUsers).values({
          appUserId: entry.appUserId, userId: user.id, role: entry.role,
          createdAt: timestamp, updatedAt: timestamp
        }).run();
      }
      const [contest] = await database.db.insert(contests).values({
        judgeId: "100123", judge, name: "Shared contest", link: "https://example.com/contest/100123",
        participants: 10, stars: 1, createdAt: timestamp, updatedAt: timestamp
      }).returning().all();
      if (contest === undefined) throw new Error("Expected seeded contest.");
      await database.db.insert(problems).values({
        judgeId: "100123A", judge, name: "Shared problem", link: "https://example.com/problem/A",
        contestId: contest.id, solves: 1, rating: 1000, createdAt: timestamp, updatedAt: timestamp
      }).run();
      const getSubmissions = vi.fn((input?: { readonly userHandle: string }) => Effect.succeed([{
        judgeId: `${input?.userHandle}-submission`,
        judgeContestId: "100123",
        judgeProblemId: "100123A",
        problemName: "Shared problem",
        verdict: SUBMISSION_STATUSES.AC,
        submittedAt: timestamp
      }]));
      const getContest = vi.fn(() => Effect.fail(new Error("Should use the saved contest.")));
      const testJudge = {
        getSubmissions,
        getContest,
        getContests: () => Effect.succeed([]),
        getUser: (handle: string) => Effect.succeed({ handle })
      };
      const events = await collect(createSyncService(database, { [provider]: testJudge }).sync({ provider, appUserId }));

      expect(getSubmissions.mock.calls.map(([input]) => input?.userHandle).sort())
        .toEqual(["friend-user", "profiles-user"]);
      expect(getContest).not.toHaveBeenCalled();
      expect(events).toContainEqual(expectStepEvent(JudgeSyncStep.Submissions, { current: "friend-user", total: 2 }));
      expect(events.at(-1)).toMatchObject({
        type: "completed", provider, summary: { usersProcessed: 2, submissionsInserted: 2, errors: 0 }
      });
      const rows = await database.db.select({ username: users.username, status: submissions.status })
        .from(submissions).innerJoin(users, eq(users.id, submissions.userId)).all();
      expect(rows).toHaveLength(2);
      expect(rows).toEqual(expect.arrayContaining([
        { username: "profiles-user", status: SUBMISSION_STATUSES.AC },
        { username: "friend-user", status: SUBMISSION_STATUSES.AC }
      ]));

      // Friends still sync when the viewer has no profiles for this judge.
      await database.db.delete(appUserJudgeUsers).where(and(
        eq(appUserJudgeUsers.appUserId, appUserId), eq(appUserJudgeUsers.role, USER_TYPES.Profile)
      )).run();
      getSubmissions.mockClear();
      const friendOnlyEvents = await collect(createSyncService(database, { [provider]: testJudge }).sync({ provider, appUserId }));
      expect(getSubmissions).toHaveBeenCalledExactlyOnceWith(provider === "codeforces"
        ? { userHandle: "friend-user", knownSubmissionIds: new Set(["friend-user-submission"]) }
        : { userHandle: "friend-user" });
      expect(friendOnlyEvents.at(-1)).toMatchObject({
        type: "completed", summary: { usersProcessed: 1, submissionsInserted: 0, submissionsSkipped: 1, errors: 0 }
      });
    }, { saveCredentials: false });
  });

  it("observes idle state before sync starts", async () => {
    const service = createJudgeSyncService({});
    const observer = service.observe({ provider: "codeforces", appUserId: 1 })[Symbol.asyncIterator]();
    const state = await observer.next();

    expect(state.value).toMatchObject({
      type: "state",
      provider: "codeforces",
      status: "idle",
      latestEvent: null
    });
    await observer.return?.();
  });

  it.each(["codeforces", "qoj"] as const)("never looks up missing contest problems for %s friends", async (provider) => {
    await withDatabase(async (database, appUserId) => {
      const judge = provider === "codeforces" ? JUDGES.Codeforces : JUDGES.Qoj;
      const now = new Date("2026-01-01T00:00:00Z");
      const [friend] = await database.db.insert(users).values({
        username: "friend", judge, createdAt: now, updatedAt: now
      }).returning();
      await database.db.insert(appUserJudgeUsers).values({
        appUserId, userId: friend!.id, role: USER_TYPES.Friend, createdAt: now, updatedAt: now
      });
      const getContests = vi.fn(() => Effect.succeed([{ judgeId: "100566", name: "Gym" }]));
      const getContest = vi.fn(() => Effect.fail(new Error("Friend sync must not load problems")));
      const getSubmissions = vi.fn(() => Effect.succeed(["A", "B"].map((index) => ({
        judgeId: index, judgeContestId: "100566", judgeProblemId: `100566${index}`,
        problemName: index, verdict: SUBMISSION_STATUSES.AC, submittedAt: now
      }))));
      const events = await collect(createSyncService(database, { [provider]: {
        getContests, getContest, getSubmissions, getUser: () => Effect.succeed({ handle: "friend" })
      } }).sync({ provider, appUserId }));
      expect(getSubmissions).toHaveBeenCalledTimes(1);
      expect(getContests).not.toHaveBeenCalled();
      expect(getContest).not.toHaveBeenCalled();
      expect(events.at(-1)).toMatchObject({ type: "completed", summary: { usersProcessed: 1, contestsSynced: 0, errors: 0 } });
    }, { saveCredentials: false });
  });

  it("refreshes the practice window when only a submission time changes", async () => {
    await withDatabase(async database => {
      const { db } = database;
      const date = new Date("2026-01-01T00:00:00Z");
      const base = { judge: JUDGES.Codeforces, createdAt: date, updatedAt: date };
      const [user] = await db.insert(users).values({ ...base, username: "profile" }).returning();
      const [contest] = await db.insert(contests).values({ ...base, judgeId: "1", name: "Round", link: "/1" }).returning();
      await db.insert(problems).values({ ...base, contestId: contest!.id, judgeId: "1A", name: "A",
        link: "/1A", solves: 0, rating: 900 });
      const sync = (submittedAt: Date) => Effect.runPromise(syncUserSubmissions(database, "codeforces", base.judge, user!, {
        queueMissingSubmissions: false,
        userSubmissions: [{ judgeId: "1", judgeProblemId: "1A", judgeContestId: "1", problemName: "A",
          verdict: SUBMISSION_STATUSES.AC, submittedAt }]
      }));
      await sync(date);
      const before = await db.select().from(schema.problemProgress).get();
      await sync(new Date(+date + 6 * 3600_000));
      const after = await db.select().from(schema.problemProgress).get();
      expect(after?.revision).toBe(before!.revision + 1);
      expect(after?.builtRevision).toBe(after?.revision);
      expect(after?.bits).not.toEqual(before?.bits);
    }, { saveCredentials: false });
  });

  it("repairs late friend mappings and skips all progress writes on an unchanged sync", async () => {
    let trips = 0;
    await withDatabase(async (database, appUserId) => {
      const { db } = database;
      const date = new Date();
      const base = { judge: JUDGES.Codeforces, createdAt: date, updatedAt: date };
      const [friend] = await db.insert(users).values({ ...base, username: "friend" }).returning();
      const [contest] = await db.insert(contests).values({ ...base, judgeId: "1", name: "Round", link: "/1" }).returning();
      const sync = (first = false) => Effect.runPromise(syncCodeforcesFriendSubmissions(database, friend!, () =>
        Effect.succeed(first ? [{
          judgeId: "100", judgeProblemId: "1A", judgeContestId: "1", problemName: "A",
          virtualStartSeconds: 123, virtualTeamId: 7,
          verdict: SUBMISSION_STATUSES.AC, submittedAt: date
        }] : [])
      ).pipe(Effect.provideService(AppUserIdTag, appUserId)));
      expect((await sync(true)).inserted).toBe(0);
      await db.insert(problems).values({ ...base, contestId: contest!.id, judgeId: "1A", name: "A",
        link: "/1A", solves: 0, rating: 900 });
      expect((await sync()).inserted).toBe(1);
      expect(await db.select().from(schema.judgeSubmissionHistory).get())
        .toMatchObject({ virtualStartSeconds: 123, virtualTeamId: 7 });
      const progress = await db.select().from(schema.problemProgress);
      expect(progress).toEqual([expect.objectContaining({ revision: 1, builtRevision: 1, bits: expect.any(String) })]);
      trips = 0;
      expect(await sync()).toMatchObject({ fetched: 0, inserted: 0, updated: 0, skipped: 1 });
      expect(trips).toBe(1);
      // A single trip could still scan the entire submission history. After
      // warmup the only SQL needed is a point lookup for the handle marker.
      const compile = vi.spyOn(SQLiteAsyncDialect.prototype, "sqlToQuery");
      try {
        expect(await sync()).toMatchObject({ fetched: 0, skipped: 1 });
        const statements = compile.mock.results.map(({ value }) => value.sql);
        expect(statements).toHaveLength(1);
        expect(statements[0]).toMatch(/select .* from "training_versions".*"scope" = .*"owner" = /i);
      } finally {
        compile.mockRestore();
      }
      expect(await db.select().from(schema.problemProgress)).toEqual(progress);

      // Simulate a different process interrupting sync after mapping a row.
      await db.delete(userContestStates).where(eq(userContestStates.userId, friend!.id));
      await sync();
      expect(await db.select().from(userContestStates)).toMatchObject([{ submissionCount: 1 }]);
      await sync();
      await db.delete(submissions).where(eq(submissions.userId, friend!.id));
      expect(await sync()).toMatchObject({ fetched: 0, inserted: 1 });
      await sync();
      await db.delete(schema.judgeSubmissionHistory).where(eq(schema.judgeSubmissionHistory.userId, friend!.id));
      expect(await sync()).toMatchObject({ fetched: 0, skipped: 0 });
    }, { saveCredentials: false, onQuery: () => { trips++; } });
  });

  it("keeps partial friend participation stable until the missing problem arrives", async () => {
    await withDatabase(async (database, appUserId) => {
      const { db } = database;
      const date = new Date();
      const base = { judge: JUDGES.Codeforces, createdAt: date, updatedAt: date };
      const [friend] = await db.insert(users).values({ ...base, username: "partial" }).returning();
      const [contest] = await db.insert(contests).values({ ...base, judgeId: "1", name: "Round", link: "/1" }).returning();
      const add = (id: string) => db.insert(problems).values({ ...base, contestId: contest!.id, judgeId: id,
        name: id, link: "/" + id, solves: 0, rating: 900 });
      const sync = (first = false) => Effect.runPromise(syncCodeforcesFriendSubmissions(database, friend!, () =>
        Effect.succeed(first ? ["1A", "1B"].map((id, i) => ({
          judgeId: String(100 + i), judgeProblemId: id, judgeContestId: "1", problemName: id,
          verdict: SUBMISSION_STATUSES.AC, submittedAt: date
        })) : [])
      ).pipe(Effect.provideService(AppUserIdTag, appUserId)));
      await add("1A");
      expect(await sync(true)).toMatchObject({ inserted: 1 });
      await sync();
      const before = await totalChanges(database);
      expect(await sync()).toMatchObject({ fetched: 0, skipped: 2 });
      expect(await totalChanges(database)).toBe(before);
      expect(await db.select().from(userContestStates)).toMatchObject([{ submissionCount: 2, simulated: true }]);
      // A teammate may sync the same handle as a profile. Retrying 1B must
      // not overwrite the full participation with just the mapped problem.
      await db.insert(appUserJudgeUsers).values({
        appUserId, userId: friend!.id, role: USER_TYPES.Profile, createdAt: date, updatedAt: date
      });
      const events = await collect(createCodeforcesJudgeSync(database, { provider: "codeforces", appUserId }, {
        getSubmissions: () => Effect.succeed([]),
        getContest: () => Effect.fail(new Error("Unexpected contest lookup"))
      }));
      expect(events.at(-1)).toMatchObject({ summary: { errors: 0, submissionsSkipped: 2 } });
      expect(await db.select().from(userContestStates)).toMatchObject([{ submissionCount: 2, simulated: true }]);
      await add("1B");
      expect(await sync()).toMatchObject({ fetched: 0, inserted: 1 });
      expect(await db.select().from(submissions)).toHaveLength(2);
    }, { saveCredentials: false });
  });

  it.each([USER_TYPES.Profile, USER_TYPES.Friend])("syncs %s submissions incrementally without losing earlier Gym participation", async (role) => {
    let round = 0;
    const rawSubmissions = ["C", "B", "A"].map((index, offset) => ({
      id: 100 - offset, contestId: 100566, creationTimeSeconds: 1450000100 - offset,
      problem: { contestId: 100566, index, name: index }, verdict: "OK"
    }));
    const fetchMock = vi.fn(async (value: unknown) => {
      const url = new URL(String(value));
      if (url.pathname === "/api/user.status") return codeforcesResponse(round === 0 ? rawSubmissions.slice(1) : rawSubmissions);
      if (url.pathname === "/api/contest.standings") return codeforcesResponse({
        contest: { id: 100566, name: "Training Gym", type: "ICPC", phase: "FINISHED", difficulty: 2 },
        problems: rawSubmissions.map((submission) => submission.problem), rows: []
      });
      throw new Error(`Unexpected request ${url.pathname}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    await withDatabase(async (database, appUserId) => {
      await database.db.update(appUserJudgeUsers).set({ role }).where(eq(appUserJudgeUsers.appUserId, appUserId));
      const now = new Date("2026-01-01T00:00:00Z");
      await database.db.insert(contests).values({
        judgeId: "100566", judge: JUDGES.Codeforces, name: "Training Gym", link: "https://codeforces.com/gym/100566",
        createdAt: now, updatedAt: now
      });
      const service = createSyncService(database);
      const first = await collect(service.sync({ provider: "codeforces", appUserId }));
      expect(first.at(-1)).toMatchObject({ type: "completed", summary: { submissionsFetched: 2, errors: 0 } });
      round = 1;
      const second = await collect(service.sync({ provider: "codeforces", appUserId }));
      expect(second.at(-1)).toMatchObject({ type: "completed", summary: { submissionsFetched: 1, errors: 0 } });
      const third = await collect(service.sync({ provider: "codeforces", appUserId }));
      expect(third.at(-1)).toMatchObject({ type: "completed", summary: { submissionsFetched: 0, errors: 0 } });
      expect(await database.db.select().from(schema.judgeSubmissionHistory)).toHaveLength(3);
      expect(await database.db.select().from(submissions)).toHaveLength(role === USER_TYPES.Profile ? 3 : 0);
      expect(await database.db.select().from(userContestStates)).toEqual([
        expect.objectContaining({ submissionCount: 3, acceptedCount: 3, distinctProblemCount: 3, simulated: true })
      ]);
      const standingsCalls = fetchMock.mock.calls.filter(([value]) => new URL(String(value)).pathname === "/api/contest.standings");
      expect(standingsCalls).toHaveLength(role === USER_TYPES.Profile ? 1 : 0);
    });
  });

  it("retries profile Gym imports from saved submission history after a failed contest fetch", async () => {
    let failContest = true;
    const fetchMock = vi.fn(async (value: unknown) => {
      const url = new URL(String(value));
      if (url.pathname === "/api/user.status") return codeforcesResponse(["B", "A"].map((index, offset) => ({
        id: 100 - offset, contestId: 100566, creationTimeSeconds: 1450000100 - offset,
        problem: { contestId: 100566, index, name: index }, verdict: "OK"
      })));
      if (failContest) return { ok: true, status: 200, json: async () => ({ status: "FAILED", comment: "Temporary API failure" }) } as Response;
      return codeforcesResponse({
        contest: { id: 100566, name: "Training Gym", type: "ICPC", phase: "FINISHED", difficulty: 2 },
        problems: ["A", "B"].map((index) => ({ contestId: 100566, index, name: index })), rows: []
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    await withDatabase(async (database, appUserId) => {
      const service = createSyncService(database);
      const first = await collect(service.sync({ provider: "codeforces", appUserId }));
      expect(first.at(-1)).toMatchObject({ summary: { errors: 1, submissionsInserted: 0 } });
      failContest = false;
      const second = await collect(service.sync({ provider: "codeforces", appUserId }));
      expect(second.at(-1)).toMatchObject({ summary: { errors: 0, submissionsFetched: 0, submissionsInserted: 2 } });
      expect(await database.db.select().from(submissions)).toHaveLength(2);
    });
  });

  it("fetches past newer known submissions until an outstanding verdict is final", async () => {
    let pending = true;
    vi.stubGlobal("fetch", vi.fn(async (value: unknown) => {
      const url = new URL(String(value));
      if (url.pathname === "/api/user.status") return codeforcesResponse(["C", "B", "A"].map((index, offset) => ({
        id: 100 - offset, contestId: 100566, creationTimeSeconds: 1450000100 - offset,
        problem: { contestId: 100566, index, name: index }, verdict: pending && index === "B" ? "TESTING" : "OK"
      })));
      return codeforcesResponse({
        contest: { id: 100566, name: "Training Gym", type: "ICPC", phase: "FINISHED", difficulty: 2 },
        problems: ["A", "B", "C"].map((index) => ({ contestId: 100566, index, name: index })), rows: []
      });
    }));
    await withDatabase(async (database, appUserId) => {
      const service = createSyncService(database);
      await collect(service.sync({ provider: "codeforces", appUserId }));
      expect(await database.db.select().from(submissions)).toHaveLength(2);
      pending = false;
      const second = await collect(service.sync({ provider: "codeforces", appUserId }));
      expect(second.at(-1)).toMatchObject({ summary: { errors: 0, submissionsFetched: 2, submissionsInserted: 1 } });
      expect(await database.db.select().from(submissions)).toHaveLength(3);
      expect(await database.db.select().from(schema.judgeSubmissionHistory)).toEqual(
        expect.arrayContaining([expect.objectContaining({ judgeId: "99", isPending: false, status: SUBMISSION_STATUSES.AC })])
      );
      const third = await collect(service.sync({ provider: "codeforces", appUserId }));
      expect(third.at(-1)).toMatchObject({ summary: { errors: 0, submissionsFetched: 0 } });
    });
  });

  it("keeps one active sync per provider and sends latest active state to late observers", async () => {
    let runCount = 0;
    let finish: (() => void) | undefined;
    const started: JudgeSyncEvent = {
      type: "started",
      provider: "codeforces",
      stepsTotal: 1,
      stepsLeft: 1
    };
    const completed: JudgeSyncEvent = {
      type: "completed",
      provider: "codeforces",
      stepsTotal: 1,
      stepsLeft: 0,
      summary: {
        usersProcessed: 0,
        submissionsFetched: 0,
        submissionsInserted: 0,
        submissionsUpdated: 0,
        submissionsSkipped: 0,
        contestsSynced: 0,
        regularContestsImported: 0,
        regularProblemsImported: 0,
        regularPendingSubmissionsRetried: 0,
        errors: 0
      }
    };
    const judge: Judge = {
      sync: async function* () {
        runCount += 1;
        yield started;
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
        yield completed;
      },
      syncFriendSubmissions: () => Effect.succeed({
        friendsProcessed: 0
      }),
      syncContestFinderCatalog: () => Effect.succeed({
        contestsUpserted: 0,
        regularContestsImported: 0,
        regularProblemsImported: 0
      }),
      refetchContest: () => Effect.void
    };

    const service = createJudgeSyncService({ codeforces: judge });
    await service.start({ provider: "codeforces", appUserId: 1 });
    await service.start({ provider: "codeforces", appUserId: 1 });
    await nextTick();

    const observer = service.observe({ provider: "codeforces", appUserId: 1 })[Symbol.asyncIterator]();
    const snapshot = await observer.next();

    expect(runCount).toBe(1);
    expect(snapshot.value).toMatchObject({
      type: "state",
      provider: "codeforces",
      status: "running",
      latestEvent: started
    });

    finish?.();
    const finalEvent = await observer.next();
    expect(finalEvent.value).toMatchObject({
      type: "state",
      provider: "codeforces",
      status: "completed",
      latestEvent: completed,
      summary: completed.summary
    });
    await observer.return?.();
  });

  it("finishes a profile sync even if refreshing comparison counts fails", async () => {
    await withDatabase(async (database, appUserId) => {
      const input = { provider: "codeforces", appUserId } as const;
      const refresh = vi.fn().mockRejectedValue(new Error("Standings unavailable"));
      const judge = {
        ...makeCodeforcesJudge(database),
        async *sync() {
          yield finalEvent("codeforces", 1, { ...emptySummary(), usersProcessed: 1 });
        }
      };
      const analytics = vi.fn();
      const service = createJudgeSyncService({ codeforces: judge }, database, refresh, analytics);
      await service.start(input);
      for await (const state of service.observe(input)) {
        if (state.status === "running") continue;
        expect(state.status).toBe("completed");
        expect(refresh).toHaveBeenCalledWith(input);
        for await (const replay of service.observe(input)) {
          expect(replay.status).toBe("completed");
          break;
        }
        expect(analytics.mock.calls).toEqual([[appUserId, { event: "judge_sync_succeeded", provider: "codeforces" }]]);
        break;
      }
    }, { saveCredentials: false });
  });

  it("keeps active sync state isolated per app user and provider", async () => {
    const startedFor = (appUserId: number): JudgeSyncEvent => ({
      type: "started",
      provider: "codeforces",
      stepsTotal: appUserId,
      stepsLeft: appUserId
    });
    const completedFor = (appUserId: number): JudgeSyncEvent => ({
      type: "completed",
      provider: "codeforces",
      stepsTotal: appUserId,
      stepsLeft: 0,
      summary: {
        usersProcessed: appUserId,
        submissionsFetched: 0,
        submissionsInserted: 0,
        submissionsUpdated: 0,
        submissionsSkipped: 0,
        contestsSynced: 0,
        regularContestsImported: 0,
        regularProblemsImported: 0,
        regularPendingSubmissionsRetried: 0,
        errors: 0
      }
    });
    const finishes = new Map<number, () => void>();
    const judge: Judge = {
      sync: async function* (input) {
        yield startedFor(input.appUserId);
        await new Promise<void>((resolve) => finishes.set(input.appUserId, resolve));
        yield completedFor(input.appUserId);
      },
      syncFriendSubmissions: () => Effect.succeed({
        friendsProcessed: 0
      }),
      syncContestFinderCatalog: () => Effect.succeed({
        contestsUpserted: 0,
        regularContestsImported: 0,
        regularProblemsImported: 0
      }),
      refetchContest: () => Effect.void
    };

    const service = createJudgeSyncService({ codeforces: judge });
    await service.start({ provider: "codeforces", appUserId: 1 });
    await service.start({ provider: "codeforces", appUserId: 2 });
    await nextTick();

    const firstObserver = service.observe({ provider: "codeforces", appUserId: 1 })[Symbol.asyncIterator]();
    const secondObserver = service.observe({ provider: "codeforces", appUserId: 2 })[Symbol.asyncIterator]();

    expect((await firstObserver.next()).value).toMatchObject({
      status: "running",
      latestEvent: startedFor(1)
    });
    expect((await secondObserver.next()).value).toMatchObject({
      status: "running",
      latestEvent: startedFor(2)
    });

    finishes.get(1)?.();
    expect((await firstObserver.next()).value).toMatchObject({
      status: "completed",
      latestEvent: completedFor(1)
    });
    const lateSecondObserver = service.observe({ provider: "codeforces", appUserId: 2 })[Symbol.asyncIterator]();
    expect((await lateSecondObserver.next()).value).toMatchObject({
      status: "running",
      latestEvent: startedFor(2)
    });

    finishes.get(2)?.();
    expect((await secondObserver.next()).value).toMatchObject({
      status: "completed",
      latestEvent: completedFor(2)
    });
    await firstObserver.return?.();
    await secondObserver.return?.();
    await lateSecondObserver.return?.();
  });

  it("sends terminal completed state to reload observers", async () => {
    const started: JudgeSyncEvent = {
      type: "started",
      provider: "codeforces",
      stepsTotal: 1,
      stepsLeft: 1
    };
    const completed: JudgeSyncEvent = {
      type: "completed",
      provider: "codeforces",
      stepsTotal: 1,
      stepsLeft: 0,
      summary: {
        usersProcessed: 0,
        submissionsFetched: 0,
        submissionsInserted: 0,
        submissionsUpdated: 0,
        submissionsSkipped: 0,
        contestsSynced: 0,
        regularContestsImported: 0,
        regularProblemsImported: 0,
        regularPendingSubmissionsRetried: 0,
        errors: 0
      }
    };
    const judge: Judge = {
      sync: async function* () {
        yield started;
        yield completed;
      },
      syncFriendSubmissions: () => Effect.succeed({
        friendsProcessed: 0
      }),
      syncContestFinderCatalog: () => Effect.succeed({
        contestsUpserted: 0,
        regularContestsImported: 0,
        regularProblemsImported: 0
      }),
      refetchContest: () => Effect.void
    };

    const service = createJudgeSyncService({ codeforces: judge });
    await service.start({ provider: "codeforces", appUserId: 1 });
    await nextTick();

    const observer = service.observe({ provider: "codeforces", appUserId: 1 })[Symbol.asyncIterator]();
    const snapshot = await observer.next();

    expect(snapshot.value).toMatchObject({
      type: "state",
      provider: "codeforces",
      status: "completed",
      latestEvent: completed,
      summary: completed.summary
    });
    await observer.return?.();
  });

  it("imports matching submissions idempotently when the problem already exists", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      codeforcesResponse([
        {
          id: 49644212,
          contestId: 100566,
          creationTimeSeconds: 1450000000,
          problem: { contestId: 100566, index: "A", name: "Matching Names" },
          verdict: "OK"
        }
      ])
    );
    vi.stubGlobal("fetch", fetchMock);

    await withDatabase(async (database, appUserId) => {
      const timestamp = new Date("2025-01-01T00:00:00.000Z");
      const user = await database.db.select().from(users).where(eq(users.username, "tourist")).get();
      await database.db.insert(contests).values({
        judgeId: "100566",
        judge: JUDGES.Codeforces,
        name: "Testing Round #100566",
        link: "https://codeforces.com/gym/100566",
        participants: 1,
        stars: 0,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      const contest = await database.db
        .select()
        .from(contests)
        .where(and(eq(contests.judge, JUDGES.Codeforces), eq(contests.judgeId, "100566")))
        .get();
      if (user === undefined || contest === undefined) {
        throw new Error("Expected test user and contest to be inserted.");
      }
      await database.db.insert(problems).values({
        judgeId: "100566A",
        judge: JUDGES.Codeforces,
        name: "A. Matching Names",
        link: "https://codeforces.com/gym/100566/problem/A",
        contestId: contest.id,
        solves: 1,
        rating: 0,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();

      await collect(createSyncService(database).sync({ provider: "codeforces", appUserId }));
      const secondEvents = await collect(createSyncService(database).sync({ provider: "codeforces", appUserId }));

      const rows = await database.db.select().from(submissions).all();
      const contestStates = await database.db.select().from(userContestStates).all();
      expect(user.username).toBe("tourist");
      expect(rows).toHaveLength(1);
      expect(contestStates).toEqual([
        expect.objectContaining({
          userId: user.id,
          contestId: contest.id,
          submissionCount: 1,
          acceptedCount: 1,
          distinctProblemCount: 1,
          simulated: false
        })
      ]);
      expect(rows[0]).toMatchObject({
        judgeId: "49644212",
        judge: JUDGES.Codeforces,
        status: SUBMISSION_STATUSES.AC,
        submittedAt: new Date(1450000000 * 1000)
      });
      expect(secondEvents.at(-1)).toMatchObject({
        type: "completed",
        summary: {
          submissionsInserted: 0,
          submissionsUpdated: 0,
          submissionsSkipped: 1
        }
      });
    });
  });

  it("keeps the same external submission id for multiple simulated users", async () => {
    const timestamp = new Date("2025-01-01T00:00:00.000Z");
    const sharedSubmission = {
      judgeId: "49644212",
      judgeContestId: "100566",
      judgeProblemId: "100566A",
      problemName: "Matching Names",
      verdict: SUBMISSION_STATUSES.AC,
      submittedAt: new Date("2025-02-01T00:00:00.000Z")
    };
    const judge: TestJudge = {
      getContests: () => Effect.succeed([]),
      getContest: (contestId) => Effect.succeed({
        judgeId: contestId,
        name: `Contest ${contestId}`,
        participants: 1,
        problems: [],
        stars: 0
      }),
      getUser: (handle) => Effect.succeed({ handle }),
      getSubmissions: ({ userHandle }) =>
        Effect.succeed(userHandle === "tourist" || userHandle === "teammate" ? [sharedSubmission] : [])
    };

    await withDatabase(async (database, appUserId) => {
      await database.db.insert(users).values({
        username: "teammate",
        judge: JUDGES.Codeforces,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      await attachProfileUser(database, appUserId, "teammate", JUDGES.Codeforces);
      await database.db.insert(contests).values({
        judgeId: "100566",
        judge: JUDGES.Codeforces,
        name: "Testing Round #100566",
        link: "https://codeforces.com/gym/100566",
        participants: 1,
        stars: 0,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      const contest = await database.db
        .select()
        .from(contests)
        .where(and(eq(contests.judge, JUDGES.Codeforces), eq(contests.judgeId, "100566")))
        .get();
      if (contest === undefined) {
        throw new Error("Expected test contest to be inserted.");
      }
      await database.db.insert(problems).values({
        judgeId: "100566A",
        judge: JUDGES.Codeforces,
        name: "A. Matching Names",
        link: "https://codeforces.com/gym/100566/problem/A",
        contestId: contest.id,
        solves: 1,
        rating: 0,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();

      const events = await collect(createSyncService(database, { codeforces: judge }).sync({ provider: "codeforces", appUserId }));
      const rows = await database.db.select().from(submissions).all();

      expect(events.at(-1)).toMatchObject({
        type: "completed",
        summary: {
          usersProcessed: 2,
          submissionsInserted: 2,
          errors: 0
        }
      });
      expect(rows).toHaveLength(2);
      expect(rows.map((row) => row.judgeId)).toEqual(["49644212", "49644212"]);
      expect(new Set(rows.map((row) => row.userId)).size).toBe(2);
    });
  });

  it("keeps known submission import query count bounded by chunks instead of rows", async () => {
    let queryCount = 0;

    await withDatabase(async (database, appUserId) => {
      const timestamp = new Date("2025-01-01T00:00:00.000Z");
      const contestInputs = Array.from({ length: 20 }, (_, index) => ({
        judgeId: String(2000 + index),
        judge: JUDGES.Codeforces,
        name: `Known Contest ${index}`,
        link: `https://codeforces.com/gym/${2000 + index}`,
        participants: 10,
        stars: 2,
        createdAt: timestamp,
        updatedAt: timestamp
      }));
      await database.db.insert(contests).values(contestInputs).run();
      const contestRows = await database.db.select().from(contests).all();
      await database.db.insert(problems).values(contestRows.map((contest, index) => ({
        judgeId: `${contest.judgeId}A`,
        judge: JUDGES.Codeforces,
        name: `A. Known ${index}`,
        link: `${contest.link}/problem/A`,
        contestId: contest.id,
        solves: 1,
        rating: 800,
        createdAt: timestamp,
        updatedAt: timestamp
      }))).run();

      const judge: TestJudge = {
        getContest: (contestId) => Effect.fail(new Error(`Contest ${contestId} should not be fetched.`)),
        getSubmissions: () => Effect.succeed(contestRows.map((contest, index) => ({
          judgeId: `known-${index}`,
          judgeContestId: contest.judgeId,
          judgeProblemId: `${contest.judgeId}A`,
          problemName: `A. Known ${index}`,
          verdict: SUBMISSION_STATUSES.AC,
          submittedAt: new Date(timestamp.getTime() + index * 1000)
        })))
      };

      queryCount = 0;
      const events = await collect(createSyncService(database, { codeforces: judge }).sync({ provider: "codeforces", appUserId }));

      expect(events.at(-1)).toMatchObject({
        type: "completed",
        summary: {
          submissionsInserted: 20,
          errors: 0
        }
      });
      expect(queryCount).toBeLessThanOrEqual(12);
    }, {
      onQuery: () => {
        queryCount += 1;
      }
    });
  });

  it("emits a clear Codeforces unavailable error when the API is down", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      ({
        ok: false,
        status: 503,
        text: async () => JSON.stringify({
          status: "FAILED",
          comment: "Service unavailable."
        })
      }) as Response
    );
    vi.stubGlobal("fetch", fetchMock);

    await withDatabase(async (database, appUserId) => {
      const events = await collect(createSyncService(database).sync({ provider: "codeforces", appUserId }));
      const errorEvent = events.find((event) => event.type === "error");

      expect(errorEvent).toMatchObject({
        type: "error",
        provider: "codeforces",
        phase: "submissions",
        step: "submissions",
        message: {
          code: "sync_operation_failed",
          params: { judge: "codeforces" },
          technicalDetail: "Codeforces API is unavailable (HTTP 503): Service unavailable."
        }
      });
      expect(events.at(-1)).toMatchObject({
        type: "completed",
        summary: {
          errors: 1
        }
      });
    });
  });

  it("uses the supplied judge when syncing QOJ submissions", async () => {
    const timestamp = new Date("2025-01-01T00:00:00.000Z");
    const qojJudge: TestJudge = {
      getContests: () => Effect.succeed([]),
      getContest: (contestId) => Effect.succeed({
        judgeId: contestId,
        name: `QOJ Contest ${contestId}`,
        participants: 1,
        problems: [],
        stars: 0
      }),
      getUser: (handle) => Effect.succeed({ handle }),
      getSubmissions: () => Effect.succeed([
        {
          judgeId: "98765",
          judgeContestId: "1113",
          judgeProblemId: "11785",
          problemName: "Archery Tournament",
          verdict: SUBMISSION_STATUSES.AC,
          submittedAt: new Date("2025-02-01T00:00:00.000Z")
        }
      ])
    };

    await withDatabase(async (database, appUserId) => {
      await database.db.insert(users).values({
        username: "qoj-user",
        judge: JUDGES.Qoj,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      await attachProfileUser(database, appUserId, "qoj-user", JUDGES.Qoj);
      await database.db.insert(contests).values({
        judgeId: "1113",
        judge: JUDGES.Qoj,
        name: "QOJ Contest 1113",
        link: "https://qoj.ac/contest/1113",
        participants: 1,
        stars: 0,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      const contest = await database.db
        .select()
        .from(contests)
        .where(and(eq(contests.judge, JUDGES.Qoj), eq(contests.judgeId, "1113")))
        .get();
      if (contest === undefined) {
        throw new Error("Expected QOJ contest to be inserted.");
      }
      await database.db.insert(problems).values({
        judgeId: "11785",
        judge: JUDGES.Qoj,
        name: "Archery Tournament",
        link: "https://qoj.ac/contest/1113/problem/11785",
        contestId: contest.id,
        solves: 1,
        rating: 0,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();

      const events = await collect(createSyncService(database, { qoj: qojJudge }).sync({ provider: "qoj", appUserId }));

      expect(events.at(-1)).toMatchObject({
        type: "completed",
        provider: "qoj",
        summary: {
          usersProcessed: 1,
          submissionsInserted: 1,
          errors: 0
        }
      });
      await expect(database.db.select().from(submissions).all()).resolves.toEqual([
        expect.objectContaining({
          judgeId: "98765",
          judge: JUDGES.Qoj,
          status: SUBMISSION_STATUSES.AC
        })
      ]);
    }, { saveCredentials: false });
  });

  it("updates an existing QOJ submission when the accepted verdict arrives later", async () => {
    const timestamp = new Date("2025-01-01T00:00:00.000Z");
    const submittedAt = new Date("2025-02-01T00:00:00.000Z");
    const qojJudge: TestJudge = {
      getContests: () => Effect.succeed([]),
      getContest: (contestId) => Effect.succeed({
        judgeId: contestId,
        name: `QOJ Contest ${contestId}`,
        participants: 1,
        problems: [],
        stars: 0
      }),
      getUser: (handle) => Effect.succeed({ handle }),
      getSubmissions: () => Effect.succeed([
        {
          judgeId: "98765",
          judgeContestId: "1113",
          judgeProblemId: "11785",
          problemName: "Archery Tournament",
          verdict: SUBMISSION_STATUSES.AC,
          submittedAt
        }
      ])
    };

    await withDatabase(async (database, appUserId) => {
      await database.db.insert(users).values({
        username: "qoj-user",
        judge: JUDGES.Qoj,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      await attachProfileUser(database, appUserId, "qoj-user", JUDGES.Qoj);
      const user = await database.db
        .select()
        .from(users)
        .where(and(eq(users.judge, JUDGES.Qoj), eq(users.username, "qoj-user")))
        .get();
      await database.db.insert(contests).values({
        judgeId: "1113",
        judge: JUDGES.Qoj,
        name: "QOJ Contest 1113",
        link: "https://qoj.ac/contest/1113",
        participants: 1,
        stars: 0,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      const contest = await database.db
        .select()
        .from(contests)
        .where(and(eq(contests.judge, JUDGES.Qoj), eq(contests.judgeId, "1113")))
        .get();
      if (user === undefined || contest === undefined) {
        throw new Error("Expected QOJ user and contest to be inserted.");
      }
      await database.db.insert(problems).values({
        judgeId: "11785",
        judge: JUDGES.Qoj,
        name: "Archery Tournament",
        link: "https://qoj.ac/contest/1113/problem/11785",
        contestId: contest.id,
        solves: 1,
        rating: 0,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      const problem = await database.db
        .select()
        .from(problems)
        .where(and(eq(problems.judge, JUDGES.Qoj), eq(problems.judgeId, "11785")))
        .get();
      if (problem === undefined) {
        throw new Error("Expected QOJ problem to be inserted.");
      }
      await database.db.insert(submissions).values({
        judgeId: "98765",
        judge: JUDGES.Qoj,
        problemId: problem.id,
        userId: user.id,
        status: SUBMISSION_STATUSES.WA,
        submittedAt,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();

      const events = await collect(createSyncService(database, { qoj: qojJudge }).sync({ provider: "qoj", appUserId }));

      expect(events.at(-1)).toMatchObject({
        type: "completed",
        provider: "qoj",
        summary: {
          submissionsInserted: 0,
          submissionsUpdated: 1,
          submissionsSkipped: 0,
          errors: 0
        }
      });
      await expect(database.db.select().from(submissions).all()).resolves.toEqual([
        expect.objectContaining({
          judgeId: "98765",
          judge: JUDGES.Qoj,
          status: SUBMISSION_STATUSES.AC
        })
      ]);
    }, { saveCredentials: false });
  });

  it("emits a clear error when user submissions fail", async () => {
    const timestamp = new Date("2025-01-01T00:00:00.000Z");
    const qojJudge: TestJudge = {
      getContests: () => Effect.succeed([]),
      getContest: (contestId) => Effect.succeed({
        judgeId: contestId,
        name: `QOJ Contest ${contestId}`,
        participants: 1,
        problems: [],
        stars: 0
      }),
      getUser: (handle) => Effect.succeed({ handle }),
      getSubmissions: () => Effect.fail(new JudgeAPIError({ judgeId: "qoj", cause: "rate limited" }))
    };

    const events = await withDatabase(async (database, appUserId) => {
      await database.db.insert(users).values({
        username: "qoj-user",
        judge: JUDGES.Qoj,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      await attachProfileUser(database, appUserId, "qoj-user", JUDGES.Qoj);

      return await collect(createSyncService(database, { qoj: qojJudge }).sync({ provider: "qoj", appUserId }));
    }, { saveCredentials: false });

    expect(events).toContainEqual(expect.objectContaining({
      type: "error",
      phase: "submissions",
      step: "submissions",
      userHandle: "qoj-user",
      message: {
        code: "sync_operation_failed",
        params: { judge: "qoj" },
        technicalDetail: "Judge API rejected the request for qoj. rate limited"
      }
    }));
  });

  it("syncs a contest when two missing problems from that contest are seen", async () => {
    const fetchMock = vi.fn(async (value: unknown) => {
      const url = new URL(String(value));
      if (url.pathname === "/api/user.status") {
        return codeforcesResponse([
          {
            id: 1,
            contestId: 100566,
            creationTimeSeconds: 1450000000,
            problem: { contestId: 100566, index: "A", name: "Matching Names" },
            verdict: "OK"
          },
          {
            id: 2,
            contestId: 100566,
            creationTimeSeconds: 1450000300,
            problem: { contestId: 100566, index: "B", name: "Replicating Processes" },
            verdict: "TIME_LIMIT_EXCEEDED"
          }
        ]);
      }

      return codeforcesResponse({
        contest: {
          id: 100566,
          name: "Testing Round #100566",
          type: "ICPC",
          phase: "FINISHED",
          difficulty: 2
        },
        problems: [
          { contestId: 100566, index: "A", name: "Matching Names" },
          { contestId: 100566, index: "B", name: "Replicating Processes" }
        ],
        rows: [
          { party: {}, rank: 1, points: 2, penalty: 0, problemResults: [{ points: 1 }, { points: 1 }] }
        ]
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    await withDatabase(async (database, appUserId) => {
      const timestamp = new Date("2025-01-01T00:00:00.000Z");
      const events = await collect(createSyncService(database).sync({ provider: "codeforces", appUserId }));

      expect(events).toContainEqual(expect.objectContaining({
        type: JudgeSyncEventType.Step,
        step: JudgeSyncStep.Submissions,
        stepStatus: SyncStepStatus.Running,
        total: 1,
        processed: 0,
        stepsTotal: 1,
        stepsLeft: 1
      }));
      expect(events).toContainEqual(expect.objectContaining({
        type: JudgeSyncEventType.Step,
        step: JudgeSyncStep.Contests,
        stepStatus: SyncStepStatus.Running,
        total: 1,
        processed: 0,
        stepsTotal: 1,
        stepsLeft: 1
      }));
      expect(events).toContainEqual(expect.objectContaining({
        type: JudgeSyncEventType.Step,
        step: JudgeSyncStep.Contests,
        stepStatus: SyncStepStatus.Completed,
        current: "100566",
        total: 1,
        processed: 1
      }));
      const problemRows = await database.db.select().from(problems).all();
      expect(problemRows).toHaveLength(2);
      expect(problemRows).toEqual([
        expect.objectContaining({ judgeId: "100566A", name: "A. Matching Names", solvePercentage: 100, rating: 700 }),
        expect.objectContaining({ judgeId: "100566B", name: "B. Replicating Processes", solvePercentage: 100, rating: 700 })
      ]);
      await expect(database.db.select().from(submissions).all()).resolves.toHaveLength(2);
      await expect(database.db.select().from(contests).get()).resolves.toMatchObject({
        judgeId: "100566"
      });
      await expect(database.db.select().from(userContestStates).all()).resolves.toEqual([
        expect.objectContaining({
          distinctProblemCount: 2,
          simulated: true
        })
      ]);
    });
  });

  it("does not sync a contest when one missing problem from that contest is seen", async () => {
    const fetchMock = vi.fn(async (value: unknown) => {
      const url = new URL(String(value));
      if (url.pathname === "/api/user.status") {
        return codeforcesResponse([
          {
            id: 49644212,
            contestId: 100566,
            creationTimeSeconds: 1450000000,
            problem: { contestId: 100566, index: "A", name: "Matching Names" },
            verdict: "OK"
          }
        ]);
      }

      throw new Error("Contest details should not be requested for one missing problem.");
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await withDatabase(async (database, appUserId) => {
      const events = await collect(createSyncService(database).sync({ provider: "codeforces", appUserId }));
      return {
        events,
        contestRows: await database.db.select().from(contests).all(),
        contestStateRows: await database.db.select().from(userContestStates).all(),
        problemRows: await database.db.select().from(problems).all()
      };
    });

    expect(result.events).not.toContainEqual(expect.objectContaining({
      type: JudgeSyncEventType.Step,
      step: JudgeSyncStep.Contests,
      stepStatus: SyncStepStatus.Completed,
      current: "100566"
    }));
    expect(result.events.at(-1)).toMatchObject({
      type: "completed",
      summary: {
        submissionsInserted: 0,
        submissionsSkipped: 1,
        contestsSynced: 0,
        errors: 0
      }
    });
    expect(result.contestRows).toHaveLength(0);
    expect(result.contestStateRows).toHaveLength(0);
    expect(result.problemRows).toHaveLength(0);
  });

  it("does not record Codeforces participation from one accepted submission", async () => {
    const fetchMock = vi.fn(async (value: unknown) => {
      const url = new URL(String(value));
      if (url.pathname === "/api/user.status") {
        return codeforcesResponse([
          {
            id: 49644212,
            contestId: 100566,
            creationTimeSeconds: 1450000000,
            problem: { contestId: 100566, index: "A", name: "Matching Names" },
            verdict: "OK"
          },
          {
            id: 49644213,
            contestId: 566,
            creationTimeSeconds: 1450000300,
            problem: { contestId: 566, index: "A", name: "Regular Match" },
            verdict: "WRONG_ANSWER"
          },
          {
            id: 49644214,
            contestId: 568,
            creationTimeSeconds: 1450000600,
            problem: { contestId: 568, index: "A", name: "Skipped Challenge" },
            verdict: "OK"
          }
        ]);
      }

      throw new Error("Contest details should not be requested for one missing problem.");
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await withDatabase(async (database, appUserId) => {
      const timestamp = new Date("2025-01-01T00:00:00.000Z");
      await database.db.insert(contests).values({
        judgeId: "100566",
        judge: JUDGES.Codeforces,
        name: "Finder Candidate",
        link: "https://codeforces.com/gym/100566",
        participants: null,
        stars: null,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();

      const events = await collect(createSyncService(database).sync({ provider: "codeforces", appUserId }));
      return {
        events,
        contestRows: await database.db.select().from(contests).all(),
        contestStateRows: await database.db.select().from(userContestStates).all(),
        problemRows: await database.db.select().from(problems).all()
      };
    });

    expect(result.events).not.toContainEqual(expect.objectContaining({
      type: JudgeSyncEventType.Step,
      step: JudgeSyncStep.Contests,
      stepStatus: SyncStepStatus.Completed,
      current: "100566"
    }));
    expect(result.contestRows).toEqual([
      expect.objectContaining({
        judgeId: "100566"
      })
    ]);
    expect(result.contestStateRows).toHaveLength(0);
    expect(result.problemRows).toHaveLength(0);
  });

  it("stores Codeforces catalog rows and regular contest problems from Codeforces catalogs", async () => {
    const fetchMock = vi.fn(async (value: unknown) => {
      const url = new URL(String(value));
      if (url.pathname === "/api/contest.list") {
        return codeforcesResponse([
          {
            id: 100566,
            name: "ICPC Training Camp Invitational",
            phase: "FINISHED",
            type: "ICPC"
          },
          {
            id: 566,
            name: "Codeforces Round 566 (Div. 2)",
            phase: "FINISHED",
            type: "CF"
          },
          {
            id: 568,
            name: "Communication Challenge",
            phase: "FINISHED",
            type: "CF"
          }
        ]);
      }

      if (url.pathname === "/api/problemset.problems") {
        return codeforcesResponse({
          problems: [
            {
              contestId: 566,
              index: "A",
              name: "Regular First",
              rating: 1200,
              tags: ["dp", "math"]
            },
            {
              contestId: 566,
              index: "B",
              name: "Regular Second",
              tags: ["greedy"]
            },
            {
              contestId: 568,
              index: "A",
              name: "Skipped Challenge",
              rating: 800,
              tags: ["weird"]
            }
          ],
          problemStatistics: [
            { contestId: 566, index: "A", solvedCount: 100 },
            { contestId: 566, index: "B", solvedCount: 25 },
            { contestId: 568, index: "A", solvedCount: 40 }
          ]
        });
      }

      throw new Error(`Unexpected Codeforces API path: ${url.pathname}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await withDatabase(async (database) => {
      // A fresh regular round should be inserted once with its stars already known.
      await database.db.run(sql`create trigger reject_second_write before update on contests
        begin select raise(abort, 'contest written twice'); end`);
      const syncResult = await Effect.runPromise(
        makeCodeforcesJudge(database).syncContestFinderCatalog().pipe(
          Effect.provideService(DatabaseServiceTag, database)
        )
      );

      return {
        syncResult,
        contestRows: await database.db.select().from(contests).all(),
        problemRows: await database.db.select().from(problems).all(),
        tagRows: await database.db.select().from(problemTags).all()
      };
    });

    expect(result.syncResult).toEqual({
      contestsUpserted: 2,
      regularContestsImported: 1,
      regularProblemsImported: 2
    });
    expect(result.contestRows).toEqual(expect.arrayContaining([
      expect.objectContaining({
        judgeId: "566",
        name: "Codeforces Round 566 (Div. 2)",
        link: "https://codeforces.com/contest/566",
        stars: 4
      }),
      expect.objectContaining({
        judgeId: "100566",
        name: "ICPC Training Camp Invitational"
      })
    ]));
    expect(result.contestRows.map((contest) => contest.judgeId)).not.toContain("568");
    expect(result.problemRows).toEqual([
      expect.objectContaining({
        judgeId: "566A",
        name: "A. Regular First",
        link: "https://codeforces.com/contest/566/problem/A",
        solves: 100,
        rating: 1200
      }),
      expect.objectContaining({
        judgeId: "566B",
        name: "B. Regular Second",
        link: "https://codeforces.com/contest/566/problem/B",
        solves: 25
      })
    ]);
    const problemIdByJudgeId = new Map(result.problemRows.map((problem) => [problem.judgeId, problem.id]));
    expect(result.tagRows).toEqual(expect.arrayContaining([
      { problemId: problemIdByJudgeId.get("566A"), tag: "dp" },
      { problemId: problemIdByJudgeId.get("566A"), tag: "math" },
      { problemId: problemIdByJudgeId.get("566B"), tag: "greedy" }
    ]));
    expect(fetchMock.mock.calls
      .filter((call) => new URL(String(call[0])).pathname === "/api/contest.list")
      .map((call) => new URL(String(call[0])).searchParams.get("gym"))
    ).toEqual(["true", null]);
    expect(fetchMock.mock.calls.filter((call) => new URL(String(call[0])).pathname === "/api/problemset.problems"))
      .toHaveLength(1);
  });

  it.each([
    { status: "FAILED", comment: "Problem set unavailable" },
    { status: "OK", result: { problems: [] } } // Missing problemStatistics.
  ])("keeps contest previews when the problem set is unusable (status $status)", async response => {
    vi.stubGlobal("fetch", async (value: unknown) => {
      const url = new URL(String(value));
      if (url.pathname === "/api/problemset.problems") {
        return jsonResponse(response);
      }
      return codeforcesResponse(url.searchParams.has("gym") ? [] : [
        { id: 566, name: "Round 566 (Div. 2)", durationSeconds: 8100 }
      ]);
    });
    await withDatabase(async database => {
      const result = await Effect.runPromise(makeCodeforcesJudge(database).syncContestFinderCatalog().pipe(
        Effect.provideService(DatabaseServiceTag, database), Effect.either
      ));
      expect(result._tag).toBe("Left");
      expect(await database.db.select().from(contests)).toMatchObject([
        { judgeId: "566", durationSeconds: 8100, stars: null }
      ]);
      expect(await database.db.select().from(problems)).toEqual([]);
    });
  });

  it("writes only changed catalog data and preserves standings across Codeforces refreshes", async () => {
    const contest = { durationSeconds: undefined as number | undefined, id: 566, name: "Codeforces Round 566 (Div. 2)", phase: "FINISHED", type: "CF" };
    const problem = { contestId: 566, index: "A", name: "First", rating: 1200, tags: ["dp", "math"] };
    const stats = { contestId: 566, index: "A", solvedCount: 100 };
    vi.stubGlobal("fetch", async (value: unknown) => {
      const url = new URL(String(value));
      return url.pathname === "/api/contest.list"
        ? codeforcesResponse(url.searchParams.has("gym") ? [] : [contest])
        : codeforcesResponse({ problems: [problem], problemStatistics: [stats] });
    });

    await withDatabase(async (database) => {
      const sync = () => Effect.runPromise(makeCodeforcesJudge(database).syncContestFinderCatalog().pipe(
        Effect.provideService(DatabaseServiceTag, database)
      ));
      const first = await sync();
      // A later catalog can add a duration without changing the name or link.
      contest.durationSeconds = 8100;
      await sync();
      expect((await database.db.select().from(contests).get())?.durationSeconds).toBe(8100);
      contest.durationSeconds = undefined;
      await database.db.update(contests).set({ participants: 500, stars: 5 }).run();
      await database.db.update(problems).set({ solvePercentage: 20 }).run();
      const baseline = await totalChanges(database);

      problem.tags = ["math", "dp", "dp"];
      expect(await sync()).toEqual(first);
      expect(await totalChanges(database)).toBe(baseline);

      problem.tags = ["math", "greedy"];
      await sync();
      // Two tag changes and their atomic catalog revision updates.
      expect(await totalChanges(database)).toBe(baseline + 4);
      expect((await database.db.select().from(problemTags)).map((row) => row.tag).sort()).toEqual(["greedy", "math"]);

      contest.name = "Renamed Round (Div. 3)";
      problem.rating = 1350;
      stats.solvedCount = 150;
      await sync();
      expect(await totalChanges(database)).toBe(baseline + 8);
      expect(await database.db.select().from(contests).get()).toMatchObject({
        name: contest.name, durationSeconds: 8100, participants: 500, stars: 5
      });
      expect(await database.db.select().from(problems).get()).toMatchObject({
        solves: 150, rating: 1350, solvePercentage: 20
      });

      // Simulate a profile saving standings after the catalog read and just before each upsert.
      await database.db.update(contests).set({ participants: null, stars: null }).run();
      await database.db.run(sql`create trigger fresh_contest before insert on contests begin
        update contests set participants = 600, stars = 5 where judge_id = new.judge_id;
      end`);
      await database.db.run(sql`create trigger fresh_problem before insert on problems begin
        update problems set solve_percentage = 25 where judge_id = new.judge_id;
        delete from problem_tags where tag = 'math';
        insert into problem_tags select id, 'interleaved' from problems where judge_id = new.judge_id;
      end`);
      problem.tags = ["math", "trees"];
      stats.solvedCount = 180;
      await sync();
      expect(await database.db.select().from(contests).get()).toMatchObject({ participants: 600, stars: 5 });
      expect(await database.db.select().from(problems).get()).toMatchObject({ solves: 180, solvePercentage: 25 });
      expect((await database.db.select().from(problemTags)).map((row) => row.tag).sort()).toEqual(["math", "trees"]);
      problem.tags = [];
      await sync();
      expect(await database.db.select().from(problemTags)).toEqual([]);
    });
  });

  it("syncs Codeforces friend submissions from the cached Contest Finder catalog", async () => {
    const fetchMock = vi.fn(async (value: unknown) => {
      const url = new URL(String(value));
      if (url.pathname === "/api/user.status") {
        return codeforcesResponse([
          {
            id: 49644212,
            contestId: 100566,
            creationTimeSeconds: 1450000000,
            problem: { contestId: 100566, index: "A", name: "Matching Names" },
            verdict: "OK"
          },
          {
            id: 49644215,
            contestId: 100566,
            creationTimeSeconds: 1450000150,
            problem: { contestId: 100566, index: "B", name: "Replicating Processes" },
            verdict: "WRONG_ANSWER"
          },
          {
            id: 49644213,
            contestId: 566,
            creationTimeSeconds: 1450000300,
            problem: { contestId: 566, index: "A", name: "Regular Match" },
            verdict: "WRONG_ANSWER"
          },
          {
            id: 49644214,
            contestId: 568,
            creationTimeSeconds: 1450000600,
            problem: { contestId: 568, index: "A", name: "Skipped Challenge" },
            verdict: "OK"
          }
        ]);
      }

      throw new Error(`Unexpected Codeforces API path: ${url.pathname}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await withDatabase(async (database, appUserId) => {
      const timestamp = new Date("2025-01-01T00:00:00.000Z");
      await database.db.insert(contests).values([
        {
          judgeId: "100566",
          judge: JUDGES.Codeforces,
          name: "ICPC Training Camp Invitational",
          link: "https://codeforces.com/gym/100566",
          participants: null,
          stars: null,
          createdAt: timestamp,
          updatedAt: timestamp
        },
        {
          judgeId: "566",
          judge: JUDGES.Codeforces,
          name: "Codeforces Round 566 (Div. 2)",
          link: "https://codeforces.com/contest/566",
          participants: null,
          stars: null,
          createdAt: timestamp,
          updatedAt: timestamp
        }
      ]).run();
      const regularContest = await database.db
        .select({ id: contests.id })
        .from(contests)
        .where(and(eq(contests.judge, JUDGES.Codeforces), eq(contests.judgeId, "566")))
        .get();
      if (regularContest === undefined) {
        throw new Error("Expected seeded regular contest.");
      }
      await database.db.insert(problems).values({
        judgeId: "566A",
        judge: JUDGES.Codeforces,
        name: "Regular Match",
        link: "https://codeforces.com/contest/566/problem/A",
        contestId: regularContest.id,
        solves: 1200,
        solvePercentage: 50,
        rating: 800,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      const [friend] = await database.db.insert(users).values({
        username: "friend",
        judge: JUDGES.Codeforces,
        createdAt: timestamp,
        updatedAt: timestamp
      }).returning().all();

      if (friend === undefined) {
        throw new Error("Expected seeded friend.");
      }

      await Effect.runPromise(
        makeCodeforcesJudge(database).syncFriendSubmissions({ friends: [friend] }).pipe(
          Effect.provideService(DatabaseServiceTag, database),
          Effect.provideService(AppUserIdTag, appUserId)
        )
      );

      return {
        contestRows: await database.db.select().from(contests).all(),
        contestStateRows: await database.db.select().from(userContestStates).all(),
        submissionRows: await database.db.select().from(submissions).all()
      };
    });

    expect(result.contestRows).toEqual(expect.arrayContaining([
      expect.objectContaining({
        judgeId: "566",
        name: "Codeforces Round 566 (Div. 2)"
      }),
      expect.objectContaining({
        judgeId: "100566",
        name: "ICPC Training Camp Invitational"
      })
    ]));
    expect(result.contestRows.map((contest) => contest.judgeId)).not.toContain("568");
    const contestIdByJudgeId = new Map(result.contestRows.map((contest) => [contest.judgeId, contest.id]));
    expect(result.contestStateRows).toEqual(expect.arrayContaining([
      expect.objectContaining({
        contestId: contestIdByJudgeId.get("100566"),
        submissionCount: 2,
        acceptedCount: 1,
        distinctProblemCount: 2,
        simulated: true
      }),
      expect.objectContaining({
        contestId: contestIdByJudgeId.get("566"),
        submissionCount: 1,
        acceptedCount: 0,
        distinctProblemCount: 1,
        simulated: false
      })
    ]));
    expect(result.contestStateRows).toHaveLength(2);
    expect(result.submissionRows).toEqual([
      expect.objectContaining({
        judgeId: "49644213",
        status: SUBMISSION_STATUSES.WA
      })
    ]);
    expect(fetchMock.mock.calls
      .filter((call) => new URL(String(call[0])).pathname === "/api/contest.list")
      .map((call) => new URL(String(call[0])).searchParams.get("gym"))
    ).toEqual([]);
  });

  it("does not sync a contest when submissions only cover one unique missing problem", async () => {
    const fetchMock = vi.fn(async (value: unknown) => {
      const url = new URL(String(value));
      if (url.pathname === "/api/user.status") {
        return codeforcesResponse([
          {
            id: 49644212,
            contestId: 100566,
            creationTimeSeconds: 1450000000,
            problem: { contestId: 100566, index: "A", name: "Matching Names" },
            verdict: "OK"
          },
          {
            id: 49644213,
            contestId: 100566,
            creationTimeSeconds: 1450000300,
            problem: { contestId: 100566, index: "A", name: "Matching Names" },
            verdict: "WRONG_ANSWER"
          }
        ]);
      }

      throw new Error("Contest details should not be requested for duplicate missing problems.");
    });
    vi.stubGlobal("fetch", fetchMock);

    const events = await withDatabase(async (database, appUserId) => {
      return await collect(createSyncService(database).sync({ provider: "codeforces", appUserId }));
    });

    expect(events).not.toContainEqual(expect.objectContaining({
      type: JudgeSyncEventType.Step,
      step: JudgeSyncStep.Contests,
      stepStatus: SyncStepStatus.Completed,
      current: "100566"
    }));
    expect(events.at(-1)).toMatchObject({
      type: "completed",
      summary: {
        submissionsInserted: 0,
        submissionsSkipped: 2,
        contestsSynced: 0,
        errors: 0
      }
    });
  });

  it("syncs a contest when two unique missing problems from that contest are seen", async () => {
    const fetchMock = vi.fn(async (value: unknown) => {
      const url = new URL(String(value));
      if (url.pathname === "/api/user.status") {
        return codeforcesResponse([
          {
            id: 49644212,
            contestId: 100566,
            creationTimeSeconds: 1450000000,
            problem: { contestId: 100566, index: "A", name: "Matching Names" },
            verdict: "OK"
          },
          {
            id: 49644213,
            contestId: 100566,
            creationTimeSeconds: 1450000300,
            problem: { contestId: 100566, index: "B", name: "Replicating Processes" },
            verdict: "WRONG_ANSWER"
          }
        ]);
      }

      return codeforcesResponse({
        contest: {
          id: 100566,
          name: "Testing Round #100566",
          type: "ICPC",
          phase: "FINISHED",
          difficulty: 2
        },
        problems: [
          { contestId: 100566, index: "A", name: "Matching Names" },
          { contestId: 100566, index: "B", name: "Replicating Processes" }
        ],
        rows: [
          { party: {}, rank: 1, points: 2, penalty: 0, problemResults: [{ points: 1 }, { points: 1 }] }
        ]
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await withDatabase(async (database, appUserId) => {
      const events = await collect(createSyncService(database).sync({ provider: "codeforces", appUserId }));
      return {
        events,
        contestRows: await database.db.select().from(contests).all(),
        contestStateRows: await database.db.select().from(userContestStates).all()
      };
    });

    expect(result.events).toContainEqual(expect.objectContaining({
      type: JudgeSyncEventType.Step,
      step: JudgeSyncStep.Contests,
      stepStatus: SyncStepStatus.Completed,
      current: "100566",
      total: 1,
      processed: 1
    }));
    expect(result.events.at(-1)).toMatchObject({
      type: "completed",
      summary: {
        submissionsInserted: 2,
        submissionsSkipped: 0,
        contestsSynced: 1,
        errors: 0
      }
    });
    expect(result.contestStateRows).toEqual([
      expect.objectContaining({
        contestId: result.contestRows[0]?.id,
        submissionCount: 2,
        acceptedCount: 1
      })
    ]);
  });

  it("uses the Codeforces three-star fallback when contest stars are unknown", async () => {
    const fetchMock = vi.fn(async (value: unknown) => {
      const url = new URL(String(value));
      if (url.pathname === "/api/user.status") {
        return codeforcesResponse([
          {
            id: 49644212,
            contestId: 100566,
            creationTimeSeconds: 1450000000,
            problem: { contestId: 100566, index: "A", name: "Matching Names" },
            verdict: "OK"
          },
          {
            id: 49644213,
            contestId: 100566,
            creationTimeSeconds: 1450000300,
            problem: { contestId: 100566, index: "B", name: "Replicating Processes" },
            verdict: "WRONG_ANSWER"
          }
        ]);
      }

      return codeforcesResponse({
        contest: {
          id: 100566,
          name: "Testing Round #100566",
          type: "ICPC",
          phase: "FINISHED"
        },
        problems: [
          { contestId: 100566, index: "A", name: "Matching Names" },
          { contestId: 100566, index: "B", name: "Replicating Processes" }
        ],
        rows: [
          { party: {}, rank: 1, points: 2, penalty: 0, problemResults: [{ points: 1 }, { points: 1 }] }
        ]
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    await withDatabase(async (database, appUserId) => {
      await collect(createSyncService(database).sync({ provider: "codeforces", appUserId }));

      await expect(database.db
        .select({ solvePercentage: problems.solvePercentage, rating: problems.rating })
        .from(problems)
        .all()).resolves.toEqual([
        { solvePercentage: 100, rating: 1100 },
        { solvePercentage: 100, rating: 1100 }
      ]);
    });
  });

  it("syncs regular Codeforces submissions from the daily catalog without catalog requests", async () => {
    const fetchMock = vi.fn(async (value: unknown) => {
      const url = new URL(String(value));
      if (url.pathname === "/api/user.status") {
        return codeforcesResponse([
          {
            id: 49644212,
            contestId: 566,
            creationTimeSeconds: 1450000000,
            problem: { contestId: 566, index: "A", name: "Regular First" },
            verdict: "OK"
          },
          {
            id: 49644213,
            contestId: 566,
            creationTimeSeconds: 1450000300,
            problem: { contestId: 566, index: "B", name: "Regular Second" },
            verdict: "WRONG_ANSWER"
          }
        ]);
      }

      throw new Error(`Unexpected Codeforces API path: ${url.pathname}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    await withDatabase(async (database, appUserId) => {
      const timestamp = new Date("2025-01-01T00:00:00.000Z");
      await database.db.insert(contests).values({
        judgeId: "566",
        judge: JUDGES.Codeforces,
        name: "Codeforces Round 566 (Div. 2)",
        link: "https://codeforces.com/contest/566",
        participants: null,
        stars: 4,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      const contest = await database.db.select().from(contests).get();
      if (contest === undefined) {
        throw new Error("Expected seeded contest.");
      }
      await database.db.insert(problems).values([
        {
          judgeId: "566A",
          judge: JUDGES.Codeforces,
          name: "A. Regular First",
          link: "https://codeforces.com/contest/566/problem/A",
          contestId: contest.id,
          solves: 100,
          solvePercentage: 100,
          rating: 1200,
          createdAt: timestamp,
          updatedAt: timestamp
        },
        {
          judgeId: "566B",
          judge: JUDGES.Codeforces,
          name: "B. Regular Second",
          link: "https://codeforces.com/contest/566/problem/B",
          contestId: contest.id,
          solves: 25,
          solvePercentage: 25,
          rating: 1100,
          createdAt: timestamp,
          updatedAt: timestamp
        }
      ]).run();

      const events = await collect(createSyncService(database).sync({ provider: "codeforces", appUserId }));

      const contestRows = await database.db.select().from(contests).all();
      const problemRows = await database.db.select().from(problems).all();
      const submissionRows = await database.db.select().from(submissions).all();

      expect(events).not.toContainEqual(expect.objectContaining({
        type: JudgeSyncEventType.Step,
        step: JudgeSyncStep.RegularCatalog
      }));
      expect(events.at(-1)).toMatchObject({
        type: "completed",
        summary: {
          submissionsInserted: 2,
          submissionsSkipped: 0,
          contestsSynced: 0,
          regularContestsImported: 0,
          regularProblemsImported: 0,
          regularPendingSubmissionsRetried: 0,
          errors: 0
        }
      });
      expect(contestRows).toEqual([
        expect.objectContaining({
          judgeId: "566",
          name: "Codeforces Round 566 (Div. 2)",
          link: "https://codeforces.com/contest/566",
          stars: 4,
          participants: null
        })
      ]);
      await expect(database.db.select().from(userContestStates).all()).resolves.toEqual([
        expect.objectContaining({
          distinctProblemCount: 2,
          simulated: true
        })
      ]);
      expect(problemRows).toEqual([
        expect.objectContaining({
          judgeId: "566A",
          name: "A. Regular First",
          solves: 100,
          solvePercentage: 100,
          rating: 1200
        }),
        expect.objectContaining({
          judgeId: "566B",
          name: "B. Regular Second",
          solves: 25,
          solvePercentage: 25,
          rating: 1100
        })
      ]);
      expect(submissionRows).toHaveLength(2);
      expect(fetchMock.mock.calls.map((call) => new URL(String(call[0])).pathname)).toEqual([
        "/api/user.status"
      ]);
    });
  });

  it("does not request regular Codeforces catalogs for missing regular submissions", async () => {
    const fetchMock = vi.fn(async (value: unknown) => {
      const url = new URL(String(value));
      if (url.pathname === "/api/user.status") {
        return codeforcesResponse([
          {
            id: 49644212,
            contestId: 999,
            creationTimeSeconds: 1450000000,
            problem: { contestId: 999, index: "A", name: "Missing Regular" },
            verdict: "OK"
          },
          {
            id: 49644213,
            contestId: 999,
            creationTimeSeconds: 1450000300,
            problem: { contestId: 999, index: "B", name: "Missing Regular Second" },
            verdict: "WRONG_ANSWER"
          }
        ]);
      }

      throw new Error(`Unexpected Codeforces API path: ${url.pathname}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await withDatabase(async (database, appUserId) => {
      const events = await collect(createSyncService(database).sync({ provider: "codeforces", appUserId }));
      return {
        events,
        submissions: await database.db.select().from(submissions).all(),
        contests: await database.db.select().from(contests).all(),
        problems: await database.db.select().from(problems).all()
      };
    });

    expect(result.events).not.toContainEqual(expect.objectContaining({
      type: JudgeSyncEventType.Step,
      step: JudgeSyncStep.RegularCatalog
    }));
    expect(result.events.at(-1)).toMatchObject({
      type: "completed",
      summary: {
        submissionsInserted: 0,
        submissionsSkipped: 2,
        regularPendingSubmissionsRetried: 0,
        errors: 0
      }
    });
    expect(result.submissions).toHaveLength(0);
    expect(result.contests).toHaveLength(0);
    expect(result.problems).toHaveLength(0);
    expect(fetchMock.mock.calls.map((call) => new URL(String(call[0])).pathname)).toEqual([
      "/api/user.status"
    ]);
  });

  it("does not retry unsimulated contests unless current user submissions need them", async () => {
    const timestamp = new Date("2025-01-01T00:00:00.000Z");
    const getContest = vi.fn((contestId: string) => Effect.succeed({
      judgeId: contestId,
      name: `QOJ Contest ${contestId}`,
      participants: 1,
      problems: [],
      stars: 0
    }));
    const qojJudge: TestJudge = {
      getContests: () => Effect.succeed([]),
      getContest,
      getUser: (handle) => Effect.succeed({ handle }),
      getSubmissions: () => Effect.succeed([])
    };

    await withDatabase(async (database, appUserId) => {
      await database.db.insert(users).values({
        username: "qoj-user",
        judge: JUDGES.Qoj,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      await attachProfileUser(database, appUserId, "qoj-user", JUDGES.Qoj);
      await database.db.insert(contests).values({
        judgeId: "stale",
        judge: JUDGES.Qoj,
        name: "Stale contest",
        link: "https://qoj.ac/contest/stale",
        participants: 0,
        stars: 0,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();

      const events = await collect(createSyncService(database, { qoj: qojJudge }).sync({ provider: "qoj", appUserId }));

      expect(getContest).not.toHaveBeenCalled();
      expect(events).toContainEqual(expectStepEvent(JudgeSyncStep.Contests, {
        stepStatus: SyncStepStatus.Completed,
        total: 0,
        processed: 0
      }));
    }, { saveCredentials: false });
  });

  it("syncs eligible QOJ profile contests before importing profile submissions", async () => {
    await withDatabase(async (database, appUserId) => {
      const timestamp = new Date("2025-01-01T00:00:00.000Z");
      await database.db.insert(users).values({
        username: "qoj-user",
        judge: JUDGES.Qoj,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      await attachProfileUser(database, appUserId, "qoj-user", JUDGES.Qoj);

      const qojJudge: TestJudge = {
        getContests: () => Effect.succeed([
          { judgeId: "111", name: "QOJ Contest 111" },
          { judgeId: "222", name: "QOJ Contest 222" }
        ]),
        getContest: (contestId) => {
          return Effect.succeed({
            judgeId: contestId,
            name: `QOJ Contest ${contestId}`,
            participants: 1,
            problems: contestId === "111"
              ? [
                  {
                    judgeId: "111-A",
                    name: "A. First",
                    link: "https://qoj.ac/contest/111/problem/A",
                    solves: 1
                  },
                  {
                    judgeId: "111-B",
                    name: "B. Second",
                    link: "https://qoj.ac/contest/111/problem/B",
                    solves: 1
                  }
                ]
              : [
                  {
                    judgeId: `${contestId}-A`,
                    name: "A. Test",
                    link: `https://qoj.ac/contest/${contestId}/problem/A`,
                    solves: 1
                  }
                ],
            stars: 0
          });
        },
        getUser: (handle) => Effect.succeed({ handle }),
        history: () => Effect.succeed([
          { judgeId: "990", judgeProblemId: "111-A", judgeContestId: "111", problemName: "A. First",
            verdict: SUBMISSION_STATUSES.TLE, submittedAt: new Date("2025-01-31T23:59:00Z") },
          { judgeId: "991", judgeProblemId: "111-A", judgeContestId: "111", problemName: "A. First",
            verdict: SUBMISSION_STATUSES.AC, submittedAt: new Date("2025-02-01T00:00:00Z") }
        ]),
        getSubmissions: () => Effect.succeed([
          {
            judgeId: "first",
            judgeProblemId: "111-A",
            problemName: "A. First",
            verdict: SUBMISSION_STATUSES.AC,
            submittedAt: new Date(0)
          },
          {
            judgeId: "second",
            judgeProblemId: "111-B",
            problemName: "B. Second",
            verdict: SUBMISSION_STATUSES.AC,
            submittedAt: new Date("2025-02-01T00:10:00.000Z")
          },
          {
            judgeId: "third",
            judgeProblemId: "222-A",
            problemName: "A. Third",
            verdict: SUBMISSION_STATUSES.AC,
            submittedAt: new Date("2025-02-01T00:20:00.000Z")
          }
        ])
      };

      const events = await collect(createSyncService(database, { qoj: qojJudge }).sync({ provider: "qoj", appUserId }));

      expect(events).not.toContainEqual(expect.objectContaining({
        type: JudgeSyncEventType.Error,
        contestJudgeId: "222"
      }));
      expect(events).toContainEqual(expectStepEvent(JudgeSyncStep.Contests, {
        current: "222",
        stepStatus: SyncStepStatus.Completed
      }));
      expect(events.slice(0, 3)).toEqual([
        expect.objectContaining({ type: JudgeSyncEventType.Started, provider: "qoj" }),
        expect.objectContaining({
          type: JudgeSyncEventType.Step,
          provider: "qoj",
          step: JudgeSyncStep.Submissions,
          total: 1,
          processed: 0
        }),
        expect.objectContaining({
          type: JudgeSyncEventType.Step,
          provider: "qoj",
          step: JudgeSyncStep.Submissions,
          current: "qoj-user"
        })
      ]);
      const importSubmissionsIndex = events.findLastIndex(
        (event) => isStepEvent(event, JudgeSyncStep.Submissions, { processed: 0 })
      );
      expect(events.findIndex((event) => isStepEvent(event, JudgeSyncStep.Contests, {
        current: "111",
        stepStatus: SyncStepStatus.Completed
      })))
        .toBeLessThan(importSubmissionsIndex);
      expect(await database.db.select().from(schema.judgeSubmissionHistory)).toHaveLength(2);
      const mapped = await database.db.select().from(submissions);
      expect(mapped).toHaveLength(3);
      expect(mapped.find(s => s.judgeId === "first")?.submittedAt).toEqual(new Date("2025-02-01T00:00:00Z"));
      await expect(database.db.select().from(userContestStates).all()).resolves.toEqual([
        expect.objectContaining({
          submissionCount: 2,
          acceptedCount: 2,
          distinctProblemCount: 2,
          simulated: true
        }),
        expect.objectContaining({
          submissionCount: 1,
          acceptedCount: 1,
          distinctProblemCount: 1,
          simulated: false
        })
      ]);
    }, { saveCredentials: false });
  });

  it("syncs a QOJ profile contest with only one unique submitted problem", async () => {
    await withDatabase(async (database, appUserId) => {
      const timestamp = new Date("2025-01-01T00:00:00.000Z");
      await database.db.insert(users).values({
        username: "qoj-user",
        judge: JUDGES.Qoj,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      await attachProfileUser(database, appUserId, "qoj-user", JUDGES.Qoj);

      const qojJudge: TestJudge = {
        getContests: () => Effect.succeed([
          { judgeId: "111", name: "QOJ Contest 111" }
        ]),
        getContest: (contestId) => Effect.succeed({
          judgeId: contestId,
          name: `QOJ Contest ${contestId}`,
          participants: 1,
          problems: [
            {
              judgeId: "111-A",
              name: "A. First",
              link: "https://qoj.ac/contest/111/problem/A",
              solves: 1
            },
            {
              judgeId: "111-B",
              name: "B. Second",
              link: "https://qoj.ac/contest/111/problem/B",
              solves: 1
            }
          ],
          stars: 0
        }),
        getUser: (handle) => Effect.succeed({ handle }),
        getSubmissions: () => Effect.succeed([
          {
            judgeId: "first",
            judgeProblemId: "111-A",
            problemName: "A. First",
            verdict: SUBMISSION_STATUSES.AC,
            submittedAt: new Date("2025-02-01T00:00:00.000Z")
          },
          {
            judgeId: "second",
            judgeProblemId: "111-A",
            problemName: "A. First",
            verdict: SUBMISSION_STATUSES.WA,
            submittedAt: new Date("2025-02-01T00:10:00.000Z")
          }
        ])
      };

      const events = await collect(createSyncService(database, { qoj: qojJudge }).sync({ provider: "qoj", appUserId }));

      expect(events).toContainEqual(expectStepEvent(JudgeSyncStep.Contests, {
        current: "111",
        stepStatus: SyncStepStatus.Completed
      }));
      await expect(database.db.select().from(contests).all()).resolves.toEqual([
        expect.objectContaining({
          judgeId: "111",
          judge: JUDGES.Qoj
        })
      ]);
      await expect(database.db.select().from(userContestStates).all()).resolves.toEqual([
        expect.objectContaining({
          distinctProblemCount: 1,
          simulated: false
        })
      ]);
      await expect(database.db.select().from(submissions).all()).resolves.toHaveLength(2);
      expect(events.at(-1)).toMatchObject({
        type: "completed",
        summary: {
          contestsSynced: 1,
          submissionsInserted: 2,
          errors: 0
        }
      });
    }, { saveCredentials: false });
  });

  it("skips already simulated QOJ profile contests on later syncs", async () => {
    await withDatabase(async (database, appUserId) => {
      const timestamp = new Date("2025-01-01T00:00:00.000Z");
      await database.db.insert(users).values({
        username: "qoj-user",
        judge: JUDGES.Qoj,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      await attachProfileUser(database, appUserId, "qoj-user", JUDGES.Qoj);

      const getContest = vi.fn((contestId: string) => Effect.succeed({
        judgeId: contestId,
        name: `QOJ Contest ${contestId}`,
        participants: 1,
        problems: [
          {
            judgeId: "111-A",
            name: "A. First",
            link: "https://qoj.ac/contest/111/problem/A",
            solves: 1
          },
          {
            judgeId: "111-B",
            name: "B. Second",
            link: "https://qoj.ac/contest/111/problem/B",
            solves: 1
          }
        ],
        stars: 0
      }));
      const qojJudge: TestJudge = {
        getContests: () => Effect.succeed([
          { judgeId: "111", name: "QOJ Contest 111" }
        ]),
        getContest,
        getUser: (handle) => Effect.succeed({ handle }),
        getSubmissions: () => Effect.succeed([
          {
            judgeId: "first",
            judgeProblemId: "111-A",
            problemName: "A. First",
            verdict: SUBMISSION_STATUSES.AC,
            submittedAt: new Date("2025-02-01T00:00:00.000Z")
          },
          {
            judgeId: "second",
            judgeProblemId: "111-B",
            problemName: "B. Second",
            verdict: SUBMISSION_STATUSES.WA,
            submittedAt: new Date("2025-02-01T00:10:00.000Z")
          }
        ])
      };

      await collect(createSyncService(database, { qoj: qojJudge }).sync({ provider: "qoj", appUserId }));
      const secondEvents = await collect(createSyncService(database, { qoj: qojJudge }).sync({ provider: "qoj", appUserId }));

      expect(getContest).toHaveBeenCalledTimes(1);
      expect(secondEvents).toContainEqual(expectStepEvent(JudgeSyncStep.Contests, {
        stepStatus: SyncStepStatus.Completed,
        total: 0,
        processed: 0
      }));
      expect(secondEvents).not.toContainEqual(expect.objectContaining({
        type: JudgeSyncEventType.Step,
        step: JudgeSyncStep.Contests,
        current: "111"
      }));
      await expect(database.db.select().from(contests).all()).resolves.toEqual([
        expect.objectContaining({
          judgeId: "111",
          judge: JUDGES.Qoj
        })
      ]);
      await expect(database.db.select().from(userContestStates).all()).resolves.toEqual([
        expect.objectContaining({
          distinctProblemCount: 2,
          simulated: true
        })
      ]);
    }, { saveCredentials: false });
  });

  it("does not sync QOJ profile contests that are already simulated", async () => {
    await withDatabase(async (database, appUserId) => {
      const timestamp = new Date("2025-01-01T00:00:00.000Z");
      await database.db.insert(users).values({
        username: "qoj-user",
        judge: JUDGES.Qoj,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      await attachProfileUser(database, appUserId, "qoj-user", JUDGES.Qoj);
      await database.db.insert(contests).values({
        judgeId: "111",
        judge: JUDGES.Qoj,
        name: "QOJ Contest 111",
        link: "https://qoj.ac/contest/111",
        participants: 1,
        stars: 0,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      const seededUser = await database.db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.username, "qoj-user"), eq(users.judge, JUDGES.Qoj)))
        .get();
      const seededContest = await database.db
        .select({ id: contests.id })
        .from(contests)
        .where(and(eq(contests.judgeId, "111"), eq(contests.judge, JUDGES.Qoj)))
        .get();
      if (seededUser === undefined || seededContest === undefined) {
        throw new Error("Expected seeded QOJ user and contest.");
      }
      await database.db.insert(userContestStates).values({
        userId: seededUser.id,
        contestId: seededContest.id,
        submissionCount: 2,
        acceptedCount: 1,
        distinctProblemCount: 2,
        simulated: true,
        lastSubmissionAt: timestamp,
        updatedAt: timestamp
      }).run();

      const getContest = vi.fn((contestId: string) => Effect.succeed({
        judgeId: contestId,
        name: `QOJ Contest ${contestId}`,
        participants: 1,
        problems: [],
        stars: 0
      }));
      const qojJudge: TestJudge = {
        getContests: () => Effect.succeed([
          { judgeId: "111", name: "QOJ Contest 111" },
          { judgeId: "222", name: "QOJ Contest 222" }
        ]),
        getContest,
        getUser: (handle) => Effect.succeed({ handle }),
        getSubmissions: () => Effect.succeed([])
      };

      const events = await collect(createSyncService(database, { qoj: qojJudge }).sync({ provider: "qoj", appUserId }));

      expect(getContest).toHaveBeenCalledTimes(1);
      expect(getContest).toHaveBeenCalledWith("222");
      expect(events).not.toContainEqual(expect.objectContaining({
        type: JudgeSyncEventType.Step,
        step: JudgeSyncStep.Contests,
        current: "111"
      }));
      expect(events).toContainEqual(expectStepEvent(JudgeSyncStep.Contests, {
        stepStatus: SyncStepStatus.Running,
        total: 1,
        processed: 0
      }));
    }, { saveCredentials: false });
  });

  it("emits an error when a simulated contest does not include the pending problem", async () => {
    const fetchMock = vi.fn(async (value: unknown) => {
      const url = new URL(String(value));
      if (url.pathname === "/api/user.status") {
        return codeforcesResponse([
          {
            id: 49644212,
            contestId: 100566,
            creationTimeSeconds: 1450000000,
            problem: { contestId: 100566, index: "A", name: "Matching Names" },
            verdict: "OK"
          },
          {
            id: 49644213,
            contestId: 100566,
            creationTimeSeconds: 1450000300,
            problem: { contestId: 100566, index: "C", name: "Third Problem" },
            verdict: "WRONG_ANSWER"
          }
        ]);
      }

      return codeforcesResponse({
        contest: {
          id: 100566,
          name: "Testing Round #100566",
          type: "ICPC",
          phase: "FINISHED",
          difficulty: 2
        },
        problems: [
          { contestId: 100566, index: "B", name: "Replicating Processes" }
        ],
        rows: [
          { party: {}, rank: 1, points: 1, penalty: 0, problemResults: [{ points: 1 }] }
        ]
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const events = await withDatabase(async (database, appUserId) =>
      await collect(createSyncService(database).sync({ provider: "codeforces", appUserId }))
    );

    expect(events).toContainEqual(expect.objectContaining({
      type: "error",
      phase: "database",
      message: {
        code: "sync_operation_failed",
        params: { judge: "codeforces" },
        technicalDetail: "Problem 100566A from contest 100566 was not found after contest sync."
      }
    }));
    expect(events.at(-1)).toMatchObject({
      type: "completed",
      summary: {
        errors: 2
      }
    });
  });

  it("does not retry pending submissions for contests that failed to sync", async () => {
    const timestamp = new Date("2025-01-01T00:00:00.000Z");
    const qojJudge: TestJudge = {
      getContests: () => Effect.succeed([{ judgeId: "333", name: "QOJ Contest 333" }]),
      getContest: (contestId) => Effect.fail(new JudgeAPIError({
        judgeId: contestId,
        cause: "contest request failed"
      })),
      getUser: (handle) => Effect.succeed({ handle }),
      getSubmissions: () => Effect.succeed([
        {
          judgeId: "failed-contest-submission",
          judgeProblemId: "333-A",
          problemName: "A. Missing",
          verdict: SUBMISSION_STATUSES.AC,
          submittedAt: new Date("2025-02-01T00:00:00.000Z")
        }
      ])
    };

    const events = await withDatabase(async (database, appUserId) => {
      await database.db.insert(users).values({
        username: "qoj-user",
        judge: JUDGES.Qoj,
        createdAt: timestamp,
        updatedAt: timestamp
      }).run();
      await attachProfileUser(database, appUserId, "qoj-user", JUDGES.Qoj);

      return await collect(createSyncService(database, { qoj: qojJudge }).sync({ provider: "qoj", appUserId }));
    }, { saveCredentials: false });

    expect(events.filter((event) => event.type === "error")).toHaveLength(1);
    expect(events).toContainEqual(expect.objectContaining({
      type: "error",
      phase: "contests",
      contestJudgeId: "333"
    }));
    expect(events).not.toContainEqual(expect.objectContaining({
      type: "error",
      phase: "database",
      judgeId: "failed-contest-submission"
    }));
    expect(events.at(-1)).toMatchObject({
      type: "completed",
      summary: {
        submissionsSkipped: 1,
        submissionsInserted: 0,
        errors: 1
      }
    });
  });

  it("keeps missed problems from timed runs and filters only untouched practice problems", async () => {
    await withDatabase(async (database, appUserId) => {
      const { db } = database;
      const date = new Date("2025-01-01");
      const base = { judge: JUDGES.Codeforces, createdAt: date, updatedAt: date };
      const [profile] = await db.insert(users).values({ ...base, username: "trainee" }).returning();
      await attachProfileUser(database, appUserId, profile!.username, base.judge);
      const [past, current] = await db.insert(contests).values([
        { ...base, judgeId: "91", name: "Timed", link: "/91" },
        { ...base, judgeId: "92", name: "Practice", link: "/92", updatedAt: new Date() }
      ]).returning();
      const tasks = (contest: typeof contests.$inferSelect, ratings: number[]) => ratings.map((rating, i) => {
        const judgeId = contest.judgeId + "ABCDEF"[i];
        return { ...base, contestId: contest.id, judgeId, name: judgeId, link: "/" + judgeId, solves: 1, rating };
      });
      await db.insert(problems).values([...tasks(past!, [1600, 1600]), ...tasks(current!, [900, 1200, 1500, 1100, 1201, 0])]);
      const submission = (id: string, task: string, isPractice: boolean, ac = false) => ({
        judgeId: id, judgeContestId: task.slice(0, 2), judgeProblemId: task, problemName: task,
        isPractice, verdict: ac ? SUBMISSION_STATUSES.AC : SUBMISSION_STATUSES.WA,
        submittedAt: task.startsWith("91") ? date : new Date()
      });
      const sync = async (...items: ReturnType<typeof submission>[]) => {
        const events = await collect(createCodeforcesJudgeSync(database, { provider: "codeforces", appUserId }, {
          getSubmissions: () => Effect.succeed(items), getContest: () => Effect.die("Already imported")
        }));
        expect(events.at(-1)).toMatchObject({ type: "completed", summary: { errors: 0 } });
      };
      // The early import has only a provisional level. More history later must
      // not retroactively remove its easy problems.
      const [early] = await db.insert(contests).values({ ...base, judgeId: "93", name: "Early", link: "/93" }).returning();
      await db.insert(problems).values(tasks(early!, [800, 1300, 1500]));
      await sync(submission("8", "93B", true), submission("9", "93C", true, true));
      expect(await db.select().from(schema.practiceImports)).toEqual([{ appUserId, contestId: early!.id, cutoff: 0 }]);

      // One past win in two equally rated tasks puts this profile at 1600.
      await sync(submission("1", "91A", false, true), submission("2", "91B", false),
        submission("3", "92C", true, true), submission("4", "92D", true));
      const appUser = await db.select().from(schema.appUsers).where(eq(schema.appUsers.id, appUserId)).get();
      const caller = appRouter.createCaller({ database, appUser: appUser!, judges: { validateCredentials: vi.fn() } });
      const snapshot = await caller.findProblems.snapshot();
      expect(snapshot.personal?.practiceCutoffs).toEqual({ [current!.id]: 1200 });
      expect(snapshot.catalog?.problems).toHaveLength(11);
      const visible = async () => {
        const overview = await caller.upsolving.overview();
        const preview = await caller.upsolving.problemPreview();
        expect(preview.rows).toEqual(overview.rows);
        expect(overview.rows.some(r => r.problemJudgeId === "93A")).toBe(true);
        return overview.rows.filter(row => row.contestName === "Practice").map(row => row.problemJudgeId);
      };
      expect(await visible()).toEqual(["92F", "92D", "92E", "92C"]);
      expect((await caller.upsolving.problemPreview({ limit: 2 })).rows.map(r => r.problemJudgeId)).toEqual(["92F", "92D"]);
      const review = { judge: JUDGES.Codeforces, problemJudgeId: "92A" };
      await caller.upsolving.setProblemStatus({ ...review, status: "review_later" });
      expect(await visible()).toContain("92A");
      await caller.upsolving.setProblemStatus({ ...review, status: null });
      expect(await visible()).not.toContain("92A");
      await sync(submission("5", "92B", true, true), submission("6", "91B", false, true));
      expect(await visible()).toEqual(["92F", "92D", "92B", "92E", "92C"]);
      expect((await caller.findProblems.snapshot()).personal?.practiceCutoffs).toEqual({ [current!.id]: 1200 });
      const before = await caller.findProblems.snapshot();
      await sync(submission("7", "92D", false));
      const updated = await caller.findProblems.snapshot(before.versions);
      expect(updated.personal?.simulated).toContain(current!.id);
      expect(updated.personal?.practiceCutoffs).toBeUndefined();
      expect(await visible()).toContain("92A");
      expect(await db.select().from(submissions)).toHaveLength(9);
    }, { saveCredentials: false });
  });
});
