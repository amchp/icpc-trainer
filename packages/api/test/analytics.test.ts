import { DatabaseLive, DatabaseServiceTag, type DatabaseService } from "@icpc-trainer/db";
import { LEARNING_GUIDE_IDS, LEARNING_PROGRESS_STATUSES as Status } from "@icpc-trainer/shared";
import { Effect } from "effect";
import { expect, it, vi } from "vitest";

import { type Analytics, appRouter, createAnalytics, upsertAppUser } from "../src/index.js";

const judges = { validateCredentials: async () => undefined };
const withDatabase = (test: (db: DatabaseService) => Promise<void>) =>
  Effect.runPromise(Effect.gen(function* () {
    const database = yield* DatabaseServiceTag;
    yield* database.migrate;
    yield* Effect.promise(() => test(database));
  }).pipe(Effect.provide(DatabaseLive({ url: ":memory:" }))));

it("checks current consent per account, rotates identities and rejects open-ended UI properties", () =>
  withDatabase(async database => {
    const send = vi.fn<Parameters<typeof createAnalytics>[1]>().mockResolvedValue(undefined);
    const tracker = createAnalytics(database, send);
    const ctx = { database, judges, analytics: tracker.capture };
    const appUser = await upsertAppUser(ctx, { clerkUserId: "sensitive", primaryEmail: "private@example.com" });
    const other = await upsertAppUser(ctx, { clerkUserId: "other" });
    const api = appRouter.createCaller({ ...ctx, appUser }).analytics;
    const input = { operation: crypto.randomUUID(), action: { event: "week_changed" as const } };
    await expect(appRouter.createCaller(ctx).analytics.observe(input)).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    expect(await api.preference()).toBe(false);
    await api.observe({ ...input, operation: crypto.randomUUID() });
    await api.setPreference(true);
    await appRouter.createCaller({ ...ctx, appUser: other }).analytics.observe(input);
    for (const action of [
      { ...input.action, query: "secret" }, { event: "guide_completed" }, { event: "mcp_tool_used" },
      { event: "feature_viewed", feature: "/private" }, { ...input.action, properties: { code: "secret" } }
    ]) {
      await expect(api.observe({ ...input, action } as typeof input)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    await api.observe(input);
    await api.observe(input);
    await api.setPreference(true);
    tracker.capture(appUser.id, { event: "mcp_tool_used" });
    await api.setPreference(false);
    tracker.capture(appUser.id, { event: "judge_sync_failed", provider: "qoj" });
    await api.setPreference(true);
    await api.observe({ operation: crypto.randomUUID(), action: { event: "trainer_opened" } });
    await tracker.close();
    const events = send.mock.calls.map(([payload]) => payload);
    expect(events).toHaveLength(3);
    const id = events.find(e => e.event === "week_changed")!.distinctId;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(events).toContainEqual({ timestamp: expect.any(Date), event: "week_changed", distinctId: id, properties: {
      class: "core", feature: "recap", environment: "production", schema_version: 2
    } });
    expect(events.find(e => e.event === "mcp_tool_used")?.distinctId).toBe(id);
    expect(events.find(e => e.event === "trainer_opened")).toMatchObject({
      distinctId: expect.not.stringMatching(id), properties: { account_stage: "new" }
    });
    expect(JSON.stringify(events)).not.toMatch(/sensitive|private|secret|@example/);
  }));

it("observes guide transitions once despite concurrent starts, reads, retries and sink errors", () =>
  withDatabase(async database => {
    const appUser = await upsertAppUser({ database }, { clerkUserId: "learner" });
    const analytics = vi.fn<Analytics>(() => { throw new Error("offline"); });
    const api = appRouter.createCaller({ database, judges, appUser, analytics }).learningProgress;
    const guideId = LEARNING_GUIDE_IDS.Introduction;
    await Promise.all([api.start({ guideId }), api.start({ guideId })]);
    await api.list();
    const completed = { guideId, status: Status.Completed };
    await api.setStatus(completed);
    await api.setStatus(completed);
    await api.setStatus({ guideId, status: Status.InProgress });
    await api.setStatus(completed);
    expect((await api.list())[0]?.status).toBe(Status.Completed);
    expect(analytics.mock.calls.map(([, action]) => action.event))
      .toEqual(["guide_started", "guide_completed", "guide_completed"]);
  }));
