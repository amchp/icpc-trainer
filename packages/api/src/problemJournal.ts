import { type DatabaseService, schema } from "@icpc-trainer/db";
import { JOURNAL_REASONS, SUBMISSION_STATUSES, USER_TYPES } from "@icpc-trainer/shared";
import { TRPCError, type initTRPC } from "@trpc/server";
import { and, eq, exists, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";

import { requireAppUser } from "./appUsers.js";
import { selectedTags, validateCatalogTags } from "./catalogTags.js";
import type { ApiContext } from "./index.js";
import { accessibleProblem, rosterIds } from "./problemMetadata.js";

type TrpcInstance = ReturnType<typeof initTRPC.context<ApiContext>>["create"] extends () => infer T ? T : never;
const { problemJournal: journal, problems, submissions } = schema;

const problemId = z.number().int().positive();
const entry = z.object({
  reasons: z.array(z.enum(JOURNAL_REASONS)).min(1).max(JOURNAL_REASONS.length)
    .refine(reasons => new Set(reasons).size === reasons.length)
    .refine(reasons => reasons.length === 1 || !reasons.includes("smooth")),
  context: z.enum(["solo", "team"]),
  tags: selectedTags,
  note: z.string().trim().max(280)
});

export type JournalEntry = z.output<typeof entry>;

const ownerKey = (owner: number, id: number) =>
  and(eq(journal.appUserId, owner), eq(journal.problemId, id));

const profileAcceptances = (database: DatabaseService, owner: number) => and(
  eq(submissions.status, SUBMISSION_STATUSES.AC),
  inArray(submissions.userId, rosterIds(database, owner, USER_TYPES.Profile))
);

// A personal completion is owner-only and never creates a judge submission.
const completedProblem = (database: DatabaseService, owner: number) => or(
  and(eq(problems.appUserId, owner), eq(problems.completed, true)),
  and(
    isNull(problems.appUserId),
    accessibleProblem(database, owner),
    exists(database.db.select({ id: submissions.id }).from(submissions)
      .where(and(eq(submissions.problemId, problems.id), profileAcceptances(database, owner))))
  )
);

export const createProblemJournalRouter = (t: TrpcInstance) => t.router({
  // Leave note content out of the table query and the shared problem catalog.
  index: t.procedure.query(async ({ ctx }) => {
    const owner = requireAppUser(ctx.appUser).id;
    const rows = await ctx.database.db.select({ id: journal.problemId })
      .from(journal).innerJoin(problems, eq(problems.id, journal.problemId))
      .where(and(eq(journal.appUserId, owner), completedProblem(ctx.database, owner)));
    return rows.map(row => row.id);
  }),
  read: t.procedure.input(problemId).query(async ({ ctx, input }): Promise<JournalEntry | null> => {
    const owner = requireAppUser(ctx.appUser).id;
    const row = await ctx.database.db.select({
      context: journal.context, reasons: journal.reasons, tags: journal.tags,
      note: journal.note
    }).from(journal).innerJoin(problems, eq(problems.id, journal.problemId))
      .where(and(ownerKey(owner, input), completedProblem(ctx.database, owner))).get();
    // Keep notes and tags editable when an older entry only had a retired choice.
    return row ? { ...row, reasons: row.reasons.filter(reason => JOURNAL_REASONS.includes(reason)) } : null;
  }),
  save: t.procedure.input(z.object({ problemId, entry: entry.nullable() })).mutation(async ({ ctx, input }) => {
    const appUserId = requireAppUser(ctx.appUser).id;
    const { db } = ctx.database;
    const problem = await db.select({ id: problems.id, tags: journal.tags }).from(problems)
      .leftJoin(journal, ownerKey(appUserId, input.problemId))
      .where(and(eq(problems.id, input.problemId), completedProblem(ctx.database, appUserId))).get();
    if (!problem) throw new TRPCError({ code: "NOT_FOUND", message: "Completed problem was not found." });
    if (!input.entry) {
      await db.delete(journal).where(ownerKey(appUserId, input.problemId)).run();
      return;
    }
    await validateCatalogTags(ctx.database, input.entry.tags, problem.tags);
    const values = { ...input.entry, updatedAt: new Date() };
    await db.insert(journal).values({ appUserId, problemId: problem.id, createdAt: values.updatedAt, ...values })
      .onConflictDoUpdate({ target: [journal.appUserId, journal.problemId], set: values }).run();
  }),
  firstSolves: t.procedure.query(async ({ ctx }) => {
    const owner = requireAppUser(ctx.appUser).id;
    const rows = await ctx.database.db.select({
      id: submissions.problemId, time: sql<number>`min(${submissions.submittedAt})`
    }).from(submissions).where(profileAcceptances(ctx.database, owner)).groupBy(submissions.problemId);
    return Object.fromEntries(rows.map(row => [row.id, row.time]));
  })
});
