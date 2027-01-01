import { record } from "./analytics.js";
import { defaultLeetcodeRating, leetcodeDifficulties, UPSOLVING_MANUAL_PROBLEM_STATUSES } from "@icpc-trainer/shared";
import { schema } from "@icpc-trainer/db";
import { TRPCError, type initTRPC } from "@trpc/server";
import { and, eq, ne, isNull, isNotNull } from "drizzle-orm";
import { z } from "zod";

import { requireAppUser } from "./appUsers.js";
import { decryptCredential, encryptCredential } from "./credentialCrypto.js";
import type { ApiContext } from "./index.js";

type Trpc = ReturnType<typeof initTRPC.context<ApiContext>>["create"] extends () => infer T ? T : never;
const progress = schema.leetcodeProgress;
const reviews = schema.leetcodeProblemReviews;
type Progress = typeof progress.$inferSelect;
type SolvePage = NonNullable<Progress["pending"]>;
const slugSchema = z.string().max(250).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const importInput = z.strictObject({
  slugs: z.array(slugSchema).min(1).max(100),
  difficulties: z.record(slugSchema, z.enum(leetcodeDifficulties)).optional()
}).refine(input => Object.keys(input.difficulties ?? {}).every(slug => input.slugs.includes(slug)));
const credentials = z.object({
  username: z.string().trim().min(1).max(150).regex(/^[^\s:]+$/),
  apiKey: z.string().trim().min(1).max(256).regex(/^[!-~]+$/)
}).strict();

export type FetchClistSolves = (input: z.infer<typeof credentials>, offset?: number) => Promise<SolvePage | null>;

// CLIST sorts by problem ID, not acceptance time. A known row alone cannot
// rule out a new solve farther down the list. Reuse the older suffix only if
// its length accounts for all remaining solves in CLIST's reported total.
function mergePage(current: Progress, page: SolvePage): Partial<Progress> {
  const { pending, solves } = current;
  const restart = { failed: true, pending: null };
  if (pending && pending.total !== page.total) return restart;
  const prefix = [...(pending?.solves ?? []), ...page.solves];
  if (prefix.length > page.total || prefix.some((row, i) => i > 0 && row.id >= prefix[i - 1]!.id)) return restart;
  if (new Set(prefix.map(p => p.slug)).size !== prefix.length) return restart;
  const boundary = prefix.at(-1);
  if (prefix.length < page.total) {
    if (!boundary || !page.solves.length) return restart;
    const tail = solves.filter(row => row.id < boundary.id);
    if (prefix.length + tail.length !== page.total) {
      return { pending: { solves: prefix, total: page.total }, failed: false };
    }
    prefix.push(...tail);
    if (new Set(prefix.map(p => p.slug)).size !== prefix.length) return restart;
  }
  return { solves: prefix, checkedAt: Date.now(), pending: null, failed: false };
}

function scope(ctx: ApiContext) {
  const appUserId = requireAppUser(ctx.appUser).id;
  const db = ctx.database.db;
  const owner = eq(progress.appUserId, appUserId);
  const read = () => db.select().from(progress).where(owner).get();
  return { appUserId, db, owner, read };
}

function status(row?: Progress) {
  if (!row) return null;
  const { username, solves, checkedAt, failed, attemptedAt } = row;
  const remaining = row.pending ? row.pending.total - row.pending.solves.length : 0;
  return { username, solves, reviewed: row.reviewed, checkedAt, failed, attemptedAt, expired: row.encryptedKey === null, remaining };
}

export const createLeetcodeRouter = (t: Trpc) => t.router({
  status: t.procedure.query(async ({ ctx }) => status(await scope(ctx).read())),
  reviews: t.procedure.query(({ ctx }) => {
    const { db, appUserId } = scope(ctx);
    return db.select({ clistId: reviews.clistId, status: reviews.status }).from(reviews)
      .where(eq(reviews.appUserId, appUserId)).all();
  }),
  setProblemStatus: t.procedure.input(z.strictObject({
    clistId: z.number().int().positive(),
    status: z.enum(UPSOLVING_MANUAL_PROBLEM_STATUSES).nullable()
  })).mutation(async ({ ctx, input }) => {
    const { db, appUserId } = scope(ctx);
    const { clistId, status } = input;
    if (status === null) {
      await db.delete(reviews).where(and(eq(reviews.appUserId, appUserId), eq(reviews.clistId, clistId)));
      return { ok: true };
    }
    const { leetcodeCatalog: catalog, leetcodeImports: imports } = schema;
    const snapshot = await db.select({ entries: catalog.entries }).from(catalog).where(eq(catalog.id, 1)).get();
    const problem = snapshot?.entries.find(entry => entry.id === clistId);
    if (!problem) throw new TRPCError({ code: "NOT_FOUND" });
    const [imported, detected] = await Promise.all([
      db.select({ slug: imports.slug }).from(imports)
        .where(and(eq(imports.appUserId, appUserId), eq(imports.slug, problem.slug))).get(),
      db.select({ solves: progress.solves }).from(progress).where(eq(progress.appUserId, appUserId)).get()
    ]);
    if (imported || detected?.solves.some(p => p.id === clistId || p.slug === problem.slug)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Solved problems cannot have a manual status." });
    }
    const write = await db.insert(reviews).values({ appUserId, clistId, status }).onConflictDoUpdate({
      target: [reviews.appUserId, reviews.clistId], set: { status }, setWhere: ne(reviews.status, status)
    }).run();
    if (write.rowsAffected) record(ctx, { event: "problem_status_changed", feature: "practice", status });
    return { ok: true };
  }),
  imports: t.procedure.query(({ ctx }) => {
    const { db, appUserId } = scope(ctx);
    const table = schema.leetcodeImports;
    return db.select({ slug: table.slug, fallbackRating: table.fallbackRating })
      .from(table).where(eq(table.appUserId, appUserId)).all();
  }),
  // Resolve titles and current ratings against the catalog at read time.
  importSolved: t.procedure.input(importInput).mutation(async ({ ctx, input }) => {
    const { db, appUserId } = scope(ctx);
    const rows = [...new Set(input.slugs)].map(slug => ({
      appUserId, slug, fallbackRating: defaultLeetcodeRating(input.difficulties?.[slug])
    }));
    const table = schema.leetcodeImports;
    const changed = await db.insert(table).values(rows).onConflictDoNothing().returning({ slug: table.slug });
    if (changed.length) record(ctx, { event: "leetcode_imported" });
    return { imported: changed.length };
  }),
  connect: t.procedure.input(credentials).mutation(async ({ ctx, input }) => {
    const { appUserId, db } = scope(ctx);
    const encryptedKey = encryptCredential(input.apiKey);
    if (!ctx.fetchClistSolves) throw new TRPCError({ code: "PRECONDITION_FAILED" });
    // Validate before replacing a working connection. Never include upstream details in errors.
    const initial = await ctx.fetchClistSolves(input).catch(() => {
      throw new TRPCError({ code: "BAD_GATEWAY", message: "Unable to check CLIST." });
    });
    if (!initial) throw new TRPCError({ code: "BAD_REQUEST", message: "CLIST rejected this key." });
    const now = Date.now();
    const record = { appUserId, username: input.username, encryptedKey, solves: initial.solves, reviewed: false, pending: null, checkedAt: now, attemptedAt: now, failed: false };
    await db.insert(progress).values(record).onConflictDoUpdate({ target: progress.appUserId, set: record });
    return status(record);
  }),
  // Acknowledge this connection once. Normal syncs continue to update its solves.
  confirmSolves: t.procedure.input(z.object({ checkedAt: z.number().int() }).strict()).mutation(async ({ ctx, input }) => {
    const { db, owner } = scope(ctx);
    const valid = and(
      owner, eq(progress.checkedAt, input.checkedAt), isNull(progress.pending),
      eq(progress.failed, false), isNotNull(progress.encryptedKey)
    );
    const saved = await db.update(progress).set({ reviewed: true }).where(and(valid, eq(progress.reviewed, false))).run();
    if (saved.rowsAffected) record(ctx, { event: "leetcode_confirmed" });
    else if (!await db.select({ id: progress.appUserId }).from(progress).where(valid).get()) {
      throw new TRPCError({ code: "CONFLICT" });
    }
  }),
  disconnect: t.procedure.mutation(async ({ ctx }) => {
    const { db, owner } = scope(ctx);
    await db.delete(progress).where(owner);
  }),
  sync: t.procedure.input(z.object({ manual: z.boolean() }).strict()).mutation(async ({ ctx, input }) => {
    const { db, owner, read } = scope(ctx);
    const current = await read();
    const now = Date.now();
    if (!current?.encryptedKey || now - current.attemptedAt < (input.manual ? 60_000 : 600_000)) return status(current);
    if (!ctx.fetchClistSolves) throw new TRPCError({ code: "PRECONDITION_FAILED" });
    // Only one tab or worker claims this refresh. A reconnect rotates the encrypted value.
    const sameKey = eq(progress.encryptedKey, current.encryptedKey);
    const claimed = await db.update(progress).set({ attemptedAt: now })
      .where(and(owner, sameKey, eq(progress.attemptedAt, current.attemptedAt)))
      .returning({ id: progress.appUserId });
    if (!claimed.length) return status(await read());
    let changes: Partial<Progress>;
    try {
      const page = await ctx.fetchClistSolves({
        username: current.username, apiKey: decryptCredential(current.encryptedKey)
      }, current.pending?.solves.length ?? 0);
      changes = page === null ? { encryptedKey: null, pending: null, failed: true } : mergePage(current, page);
    } catch {
      changes = { failed: true };
    }
    await db.update(progress).set(changes).where(and(owner, sameKey, eq(progress.attemptedAt, now)));
    return status(await read());
  })
});
