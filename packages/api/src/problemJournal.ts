import { record } from "./analytics.js";
import { type DatabaseService, schema } from "@icpc-trainer/db";
import {
  JOURNAL_MISTAKES, JOURNAL_REASONS, REVISIT_OUTCOMES, SUBMISSION_STATUSES, USER_TYPES, revisitDue
} from "@icpc-trainer/shared";
import { TRPCError, type initTRPC } from "@trpc/server";
import { and, desc, eq, ne, exists, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";

import { requireAppUser } from "./appUsers.js";
import { catalogTags, selectedTags, validateCatalogTags } from "./catalogTags.js";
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

const ownerKey = (owner: number, id: number | typeof problems.id) =>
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

// Count each mistake at most once per dated solve, regardless of the number of acceptances.
async function revisitCandidates(database: DatabaseService, owner: number) {
  const rows = await database.db.select({
    id: journal.problemId, reasons: journal.reasons, state: journal.revisit,
    solvedAt: sql<number>`min(${submissions.submittedAt})`
  }).from(journal)
    .innerJoin(problems, eq(problems.id, journal.problemId))
    .innerJoin(submissions, eq(submissions.problemId, journal.problemId))
    .where(and(eq(journal.appUserId, owner), isNull(problems.appUserId),
      accessibleProblem(database, owner), profileAcceptances(database, owner)))
    .groupBy(journal.problemId);
  const repeated = JOURNAL_MISTAKES.filter(reason => rows.filter(row => row.reasons.includes(reason)).length > 1);
  return rows.flatMap(({ reasons, ...row }) => {
    const editorial = reasons.includes("editorial");
    const recurring = repeated.some(reason => reasons.includes(reason));
    return editorial || recurring ? [{ ...row, editorial, recurring }] : [];
  });
}

export const createProblemJournalRouter = (t: TrpcInstance) => t.router({
  tags: t.procedure.query(async ({ ctx }) => {
    requireAppUser(ctx.appUser);
    return (await catalogTags(ctx.database)).map(row => row.tag);
  }),
  // Load one ready-to-edit problem with the count, then seek past the last
  // prefetched solve. Skips and saves cannot shift that cursor like an offset.
  pending: t.procedure.input(z.object({
    after: z.object({ solvedAt: z.number().int(), id: problemId }),
    limit: z.number().int().min(1).max(3)
  }).optional()).query(async ({ ctx, input }) => {
    const owner = requireAppUser(ctx.appUser).id;
    const { db } = ctx.database;
    const dated = db.select({
      id: problems.id, solvedAt: sql<number>`min(${submissions.submittedAt})`.as("solved_at")
    }).from(submissions)
      .innerJoin(problems, eq(problems.id, submissions.problemId))
      .leftJoin(journal, ownerKey(owner, problems.id))
      .where(and(profileAcceptances(ctx.database, owner), isNull(problems.appUserId),
        accessibleProblem(ctx.database, owner), isNull(journal.problemId)))
      .groupBy(problems.id);
    const personal = db.select({
      id: problems.id, solvedAt: sql<number>`-1`.as("solved_at")
    }).from(problems)
      .leftJoin(journal, ownerKey(owner, problems.id))
      .where(and(eq(problems.appUserId, owner), eq(problems.completed, true), isNull(journal.problemId)));
    const missing = dated.unionAll(personal).as("missing");
    const page = db.select({
      id: missing.id, solvedAt: missing.solvedAt,
      total: sql<number>`count(*) over ()`.as("remaining")
    }).from(missing)
      .where(input ? sql`(${missing.solvedAt}, ${missing.id}) < (${input.after.solvedAt}, ${input.after.id})` : undefined)
      .orderBy(desc(missing.solvedAt), desc(missing.id)).limit(input?.limit ?? 1).as("page");
    const rows = await db.select({
      id: page.id, solvedAt: page.solvedAt, total: page.total,
      displayProblemName: problems.name, problemLink: problems.link,
      contestName: sql<string | null>`coalesce(${problems.privateContestName}, ${schema.contests.name})`
    }).from(page).innerJoin(problems, eq(problems.id, page.id))
      .leftJoin(schema.contests, eq(problems.contestId, schema.contests.id))
      .orderBy(desc(page.solvedAt), desc(page.id));
    return { total: rows[0]?.total ?? 0, problems: rows.map(({ total, ...problem }) => problem) };
  }),
  // The timeline has no event for undated personal completions. Keep them
  // accessible without fetching the entire problem snapshot or any notes.
  completed: t.procedure.input(z.object({
    search: z.string().trim().max(200), offset: z.number().int().nonnegative(), missing: z.boolean()
  })).query(async ({ ctx, input }) => {
    const owner = requireAppUser(ctx.appUser).id;
    const rows = await ctx.database.db.select({
      id: problems.id, displayProblemName: problems.name, problemLink: problems.link,
      contestName: sql<string | null>`coalesce(${problems.privateContestName}, ${schema.contests.name})`
    }).from(problems).leftJoin(schema.contests, eq(problems.contestId, schema.contests.id))
      .leftJoin(journal, ownerKey(owner, problems.id))
      .where(and(completedProblem(ctx.database, owner),
        input.missing ? isNull(journal.problemId) : undefined,
        input.search ? sql`instr(lower(${problems.name}), lower(${input.search})) > 0` : undefined))
      .orderBy(desc(problems.id)).limit(41).offset(input.offset);
    return { problems: rows.slice(0, 40), more: rows.length > 40 };
  }),
  // Leave note content out of the index and the shared problem catalog.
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
  save: t.procedure.input(z.object({ problemId, entry: entry.nullable(), createOnly: z.literal(true).optional() })).mutation(async ({ ctx, input }) => {
    const appUserId = requireAppUser(ctx.appUser).id;
    const { db } = ctx.database;
    const problem = await db.select({ id: problems.id, tags: journal.tags }).from(problems)
      .leftJoin(journal, ownerKey(appUserId, input.problemId))
      .where(and(eq(problems.id, input.problemId), completedProblem(ctx.database, appUserId))).get();
    if (!problem) throw new TRPCError({ code: "NOT_FOUND", message: "Completed problem was not found." });
    if (!input.entry) {
      if (input.createOnly) throw new TRPCError({ code: "BAD_REQUEST" });
      await db.delete(journal).where(ownerKey(appUserId, input.problemId)).run();
      return;
    }
    await validateCatalogTags(ctx.database, input.entry.tags, problem.tags);
    const values = { ...input.entry, updatedAt: new Date() };
    const insert = db.insert(journal).values({ appUserId, problemId: problem.id, createdAt: values.updatedAt, ...values });
    // Auto mode preloads missing entries. Never overwrite a note written in another tab.
    if (input.createOnly) {
      const added = await insert.onConflictDoNothing().returning({ id: journal.problemId }).get();
      if (!added) throw new TRPCError({ code: "CONFLICT", message: "Journal entry already exists." });
    } else {
      const write = await insert.onConflictDoUpdate({
        target: [journal.appUserId, journal.problemId], set: values,
        setWhere: or(ne(journal.reasons, values.reasons), ne(journal.context, values.context),
          ne(journal.tags, values.tags), ne(journal.note, values.note))
      }).run();
      if (!write.rowsAffected) return;
    }
    record(ctx, { event: "journal_saved" });
  }),
  revisits: t.procedure.query(({ ctx }) => revisitCandidates(ctx.database, requireAppUser(ctx.appUser).id)),
  recordRevisit: t.procedure.input(z.object({
    problemId, expectedAt: z.number().int().nullable(), action: z.enum([...REVISIT_OUTCOMES, "defer", "undo"])
  })).mutation(async ({ ctx, input }) => {
    const owner = requireAppUser(ctx.appUser).id;
    const row = (await revisitCandidates(ctx.database, owner)).find(item => item.id === input.problemId);
    if (!row) throw new TRPCError({ code: "NOT_FOUND" });
    const { state } = row;
    const conflict = new TRPCError({ code: "CONFLICT", message: "Review is no longer available." });
    if ((state?.at ?? null) !== input.expectedAt) throw conflict;

    let next: typeof state;
    if (input.action === "undo") {
      if (state?.previous === undefined) throw conflict;
      next = state.previous;
    } else {
      const at = Date.now();
      const due = revisitDue(row.solvedAt, state);
      if (due === null || at < due) throw conflict;
      const reviews = state?.reviews ?? [];
      next = {
        at, reviews: input.action === "defer" ? reviews : [...reviews, input.action],
        previous: state ? { at: state.at, reviews } : null
      };
    }
    // Compare and set so two open tabs cannot both count the same discussion.
    const changed = await ctx.database.db.update(journal).set({ revisit: next })
      .where(and(ownerKey(owner, input.problemId), state ? eq(journal.revisit, state) : isNull(journal.revisit)))
      .returning({ id: journal.problemId }).get();
    if (!changed) throw conflict;
    if (input.action !== "undo" && input.action !== "defer") record(ctx, { event: "revisit_recorded" });
    return next;
  }),
  firstSolves: t.procedure.query(async ({ ctx }) => {
    const owner = requireAppUser(ctx.appUser).id;
    const rows = await ctx.database.db.select({
      id: submissions.problemId, time: sql<number>`min(${submissions.submittedAt})`
    }).from(submissions).where(profileAcceptances(ctx.database, owner)).groupBy(submissions.problemId);
    return Object.fromEntries(rows.map(row => [row.id, row.time]));
  })
});
