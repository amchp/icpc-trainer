import { record } from "./analytics.js";
import { schema } from "@icpc-trainer/db";
import { judgeFromProvider, parseContestLink, parseProblemLink, USER_TYPES } from "@icpc-trainer/shared";
import { TRPCError, type initTRPC } from "@trpc/server";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";

import { requireAppUser } from "./appUsers.js";
import { selectedTags, validateCatalogTags } from "./catalogTags.js";
import type { ApiContext } from "./index.js";
import { rosterIds } from "./problemMetadata.js";

type TrpcInstance = ReturnType<typeof initTRPC.context<ApiContext>>["create"] extends () => infer T ? T : never;
const { problems, userContestStates } = schema;
const id = z.number().int().positive();
const details = z.object({
  title: z.string().trim().min(1).max(200),
  rating: z.number().int().positive(),
  contestName: z.string().trim().max(200).optional(),
  contest: z.string().trim().max(2048).refine(value => !value || !!parseContestLink(value)).optional(),
  tags: selectedTags.default([])
});
const fields = {
  id: problems.id, title: problems.name, link: problems.link,
  rating: problems.rating, contest: problems.privateContest, contestName: problems.privateContestName,
  tags: problems.privateTags,
  completed: problems.completed, difficulty: problems.difficulty
};
const metadata = (input: z.output<typeof details>) => ({
  name: input.title, rating: input.rating,
  privateContest: input.contest === undefined ? undefined : input.contest || null,
  privateContestName: input.contestName === undefined ? undefined : input.contestName || null,
  privateTags: input.tags, updatedAt: new Date()
});
const owned = (userId: number, problemId: number) => and(eq(problems.appUserId, userId), eq(problems.id, problemId));
const changed = <T>(row: T | undefined): T => {
  if (!row) throw new TRPCError({ code: "NOT_FOUND" });
  return row;
};

export const createPrivateProblemsRouter = (t: TrpcInstance) => t.router({
  list: t.procedure.query(({ ctx }) => ctx.database.db.select(fields).from(problems)
    .where(eq(problems.appUserId, requireAppUser(ctx.appUser).id)).orderBy(desc(problems.id)).all()),

  add: t.procedure.input(details.extend({ link: z.string().trim().max(2048) }).strict()).mutation(async ({ ctx, input }) => {
    const owner = requireAppUser(ctx.appUser).id;
    const { db } = ctx.database;
    const parsed = parseProblemLink(input.link);
    if (!parsed) throw new TRPCError({ code: "BAD_REQUEST" });
    if (parsed.key.startsWith("leetcode/")) {
      const slug = parsed.key.slice("leetcode/".length);
      const catalog = schema.leetcodeCatalog;
      const snapshot = await db.select({ entries: catalog.entries }).from(catalog).where(eq(catalog.id, 1)).get();
      if (snapshot?.entries.some(entry => entry.slug === slug)) throw new TRPCError({ code: "CONFLICT" });
    }
    if (parsed.catalog) {
      const { judge, id } = parsed.catalog;
      // Only check QOJ rows this viewer is already entitled to see.
      const publicRow = await db.select({ id: problems.id }).from(problems).where(and(
        isNull(problems.appUserId), eq(problems.judge, judgeFromProvider(judge)), eq(problems.judgeId, id),
        judge === "qoj" ? inArray(problems.contestId, db.select({ id: userContestStates.contestId })
          .from(userContestStates).where(and(eq(userContestStates.simulated, true),
            inArray(userContestStates.userId, rosterIds(ctx.database, owner, USER_TYPES.Profile))))) : undefined
      )).get();
      if (publicRow) throw new TRPCError({ code: "CONFLICT" });
    }
    await validateCatalogTags(ctx.database, input.tags);
    // The existing unique (judge_id, judge) index serializes simultaneous adds.
    // This namespace cannot be matched by a judge sync or submission.
    const row = await db.insert(problems).values({
      ...metadata(input), appUserId: owner, judge: "private", judgeId: owner + ":" + parsed.key,
      link: input.link, solves: 0, createdAt: new Date()
    }).onConflictDoNothing().returning(fields).get();
    if (!row) throw new TRPCError({ code: "CONFLICT" });
    return row;
  }),

  edit: t.procedure.input(details.extend({ id }).strict()).mutation(async ({ ctx, input }) => {
    const target = owned(requireAppUser(ctx.appUser).id, input.id);
    if (input.tags.length) {
      const existing = await ctx.database.db.select({ tags: problems.privateTags }).from(problems).where(target).get();
      await validateCatalogTags(ctx.database, input.tags, changed(existing).tags);
    }
    return changed(await ctx.database.db.update(problems).set(metadata(input)).where(target).returning(fields).get());
  }),

  complete: t.procedure.input(z.strictObject({ id, completed: z.boolean() })).mutation(async ({ ctx, input }) => {
    const target = owned(requireAppUser(ctx.appUser).id, input.id);
    const row = await ctx.database.db.update(problems).set({
      completed: input.completed, difficulty: input.completed ? undefined : null, updatedAt: new Date()
    }).where(and(target, eq(problems.completed, !input.completed))).returning(fields).get();
    if (row && input.completed) record(ctx, { event: "private_problem_completed" });
    return changed(row ?? await ctx.database.db.select(fields).from(problems).where(target).get());
  }),

  rate: t.procedure.input(z.strictObject({ id, difficulty: z.enum(["easy", "medium", "hard"]).nullable() }))
    .mutation(async ({ ctx, input }) => changed(await ctx.database.db.update(problems)
      .set({ difficulty: input.difficulty, updatedAt: new Date() })
      .where(and(owned(requireAppUser(ctx.appUser).id, input.id), eq(problems.completed, true)))
      .returning(fields).get())),

  remove: t.procedure.input(z.strictObject({ id })).mutation(async ({ ctx, input }) =>
    changed(await ctx.database.db.delete(problems).where(owned(requireAppUser(ctx.appUser).id, input.id))
      .returning({ id: problems.id }).get()))
});
