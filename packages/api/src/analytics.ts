import { schema, type DatabaseService } from "@icpc-trainer/db";
import { LEARNING_GUIDE_ID_VALUES, UPSOLVING_MANUAL_PROBLEM_STATUSES } from "@icpc-trainer/shared";
import type { initTRPC } from "@trpc/server";
import { and, eq, isNull, ne, or } from "drizzle-orm";
import { z } from "zod";

import { requireAppUser } from "./appUsers.js";
import type { ApiContext } from "./index.js";

const { analyticsPreferences: preferences, appUsers } = schema;
const consentVersion = 1;
const provider = z.enum(["codeforces", "qoj", "leetcode"]);
const practice = z.enum(["practice", "upsolving", "recap", "contest_review"]);
const feature = z.enum([...practice.options, "contests", "guides", "roadmap", "animations",
  "revisit", "weak_topics", "leaderboard", "friends", "profiles", "judges", "account"]);

// Only browser-owned observations are accepted over the wire.
const ui = z.union([
  z.strictObject({ event: z.enum(["trainer_opened", "contest_selected", "comparison_changed",
    "week_changed", "team_changed", "mcp_url_copied", "weak_topic_practice_opened",
    "leaderboard_scope_changed", "animation_started"]) }),
  z.strictObject({ event: z.literal("feature_viewed"), feature }),
  z.strictObject({ event: z.literal("problem_launched"), feature: practice }),
  z.strictObject({ event: z.literal("judge_setup_opened"), provider })
]);

const observation = z.union([
  ui,
  z.strictObject({ event: z.enum(["guide_started", "guide_completed"]), guide: z.enum(LEARNING_GUIDE_ID_VALUES) }),
  z.strictObject({ event: z.enum(["judge_connected", "judge_disconnected", "judge_sync_succeeded",
    "judge_sync_empty", "judge_sync_failed"]), provider }),
  z.strictObject({ event: z.literal("problem_status_changed"), feature: practice,
    status: z.enum(UPSOLVING_MANUAL_PROBLEM_STATUSES) }),
  z.strictObject({ event: z.enum(["friends_changed", "profiles_changed", "journal_saved", "revisit_recorded",
    "private_problem_completed", "mcp_tool_used", "leetcode_confirmed", "leetcode_imported",
    "friend_sync_requested", "contest_refetched"]) })
]);
type Observation = z.infer<typeof observation>;
type Feature = z.infer<typeof feature> | "trainer" | "mcp" | "journal";
type Category = "core" | "setup" | "reach" | "maintenance";
const definitions: Record<Observation["event"], [Feature | null, Category]> = {
  trainer_opened: ["trainer", "reach"],
  feature_viewed: [null, "reach"],
  guide_started: ["guides", "reach"],
  guide_completed: ["guides", "core"],
  animation_started: ["animations", "core"],
  problem_launched: [null, "core"],
  problem_status_changed: [null, "core"],
  private_problem_completed: ["practice", "core"],
  journal_saved: ["journal", "core"],
  revisit_recorded: ["revisit", "core"],
  weak_topic_practice_opened: ["weak_topics", "core"],
  contest_selected: ["contests", "core"],
  comparison_changed: ["contest_review", "core"],
  contest_refetched: ["contest_review", "maintenance"],
  week_changed: ["recap", "core"],
  team_changed: ["recap", "core"],
  friends_changed: ["friends", "core"],
  friend_sync_requested: ["friends", "maintenance"],
  leaderboard_scope_changed: ["leaderboard", "core"],
  profiles_changed: ["profiles", "setup"],
  judge_setup_opened: ["judges", "setup"],
  judge_connected: ["judges", "setup"],
  judge_disconnected: ["judges", "maintenance"],
  judge_sync_succeeded: ["judges", "setup"],
  judge_sync_empty: ["judges", "setup"],
  judge_sync_failed: ["judges", "setup"],
  leetcode_confirmed: ["judges", "setup"],
  leetcode_imported: ["judges", "setup"],
  mcp_url_copied: ["mcp", "setup"],
  mcp_tool_used: ["mcp", "core"]
};

export type Analytics = (owner: number, action: Observation, operation?: string) => void;
type Payload = { timestamp: Date; distinctId: string; event: Observation["event"]; properties: Record<string, string | number> };

export function record(ctx: ApiContext, action: Observation, operation?: string) {
  if (!ctx.appUser) return;
  try {
    ctx.analytics?.(ctx.appUser.id, action, operation);
  } catch {
    // A broken observer must never turn a committed mutation into a failure.
  }
}

export function createAnalytics(database: DatabaseService, send: (payload: Payload) => Promise<void>) {
  const { db } = database;
  const pending = new Set<Promise<void>>();
  const windows = new Map<number, { start: number; operations: Set<string> }>();
  let closed = false;

  async function deliver(owner: number, action: Observation) {
    const timestamp = new Date();
    const condition = and(eq(preferences.appUserId, owner), eq(preferences.version, consentVersion));
    const row = await db.select({ id: preferences.distinctId, entered: preferences.entered, created: appUsers.createdAt })
      .from(preferences).innerJoin(appUsers, eq(appUsers.id, preferences.appUserId)).where(condition).get();
    if (!row?.id) return;
    const { event, ...fields } = action;
    const [fixed, category] = definitions[event];
    const properties: Payload["properties"] = {
      ...fields, feature: fixed ?? ("feature" in action ? action.feature : "trainer"),
      class: category, schema_version: 2, environment: "production"
    };
    if (event === "trainer_opened") {
      let first = false;
      if (!row.entered) {
        const result = await db.update(preferences).set({ entered: true })
          .where(and(condition, eq(preferences.distinctId, row.id), eq(preferences.entered, false))).run();
        if (!result.rowsAffected) return;
        first = true;
      }
      properties.account_stage = first && Date.now() - row.created.getTime() < 86_400_000 ? "new" : "returning";
    }
    await send({ timestamp, distinctId: row.id, event, properties });
  }

  const capture: Analytics = (owner, input, operation) => {
    if (closed || pending.size >= 64) return;
    const parsed = observation.safeParse(input);
    if (!parsed.success) return;
    // Bound both retries and the number of browser observations admitted per account.
    if (operation !== undefined) {
      const now = Date.now();
      let window = windows.get(owner);
      if (!window || now - window.start >= 60_000) {
        windows.delete(owner);
        if (windows.size >= 4096) windows.delete(windows.keys().next().value!);
        window = { start: now, operations: new Set() };
        windows.set(owner, window);
      }
      if (window.operations.size >= 120 || window.operations.has(operation)) return;
      window.operations.add(operation);
    }
    const task = deliver(owner, parsed.data).catch(() => undefined).finally(() => pending.delete(task));
    pending.add(task);
  };
  return {
    capture,
    async close() {
      closed = true;
      await Promise.all(pending);
    }
  };
}

type Trpc = ReturnType<typeof initTRPC.context<ApiContext>>["create"] extends () => infer T ? T : never;
export const createAnalyticsRouter = (t: Trpc) => t.router({
  preference: t.procedure.query(async ({ ctx }) => {
    const owner = requireAppUser(ctx.appUser).id;
    const row = await ctx.database.db.select().from(preferences).where(eq(preferences.appUserId, owner)).get();
    return Boolean(row?.distinctId && row.version === consentVersion);
  }),
  setPreference: t.procedure.input(z.boolean()).mutation(async ({ ctx, input }) => {
    const appUserId = requireAppUser(ctx.appUser).id;
    const values = { distinctId: input ? crypto.randomUUID() : null, changedAt: new Date(), version: consentVersion };
    await ctx.database.db.insert(preferences).values({ appUserId, ...values }).onConflictDoUpdate({
      target: preferences.appUserId,
      set: values,
      setWhere: input ? or(isNull(preferences.distinctId), ne(preferences.version, consentVersion)) : undefined
    }).run();
    return input;
  }),
  observe: t.procedure.input(z.strictObject({ operation: z.uuid(), action: ui })).mutation(({ ctx, input }) => {
    requireAppUser(ctx.appUser);
    record(ctx, input.action, input.operation);
  })
});
