import { USER_TYPES, isAppLocale, type AppLocale } from "@icpc-trainer/shared";
import { appUsers, schema } from "@icpc-trainer/db";
import type { initTRPC } from "@trpc/server";
import { and, desc, eq, gt, inArray } from "drizzle-orm";
import { z } from "zod";

import { rosterIds } from "./problemMetadata.js";
import { getAccountDataStatus } from "./accountReadModel.js";
import type { ApiContext } from "./index.js";
import { requireAppUser } from "./appUsers.js";

type TrpcInstance = ReturnType<typeof initTRPC.context<ApiContext>>["create"] extends () => infer T
  ? T
  : never;

export const createAccountRouter = (t: TrpcInstance) =>
  t.router({
    reviewSnapshot: t.procedure.query(async ({ ctx }) => {
      const owner = requireAppUser(ctx.appUser);
      const { judgeSubmissionHistory: history, users } = schema;
      const limit = 1000;
      const attempts = await ctx.database.db.select({
        judge: users.judge, problem: history.judgeProblemId, name: history.problemName,
        profile: users.username, status: history.status, submittedAt: history.submittedAt
      }).from(history)
        .innerJoin(users, eq(users.id, history.userId))
        .where(and(
          inArray(history.userId, rosterIds(ctx.database, owner.id, USER_TYPES.Profile)),
          eq(history.isPending, false),
          gt(history.submittedAt, new Date(0))
        ))
        .orderBy(desc(history.submittedAt), desc(history.userId), desc(history.judgeId))
        .limit(limit + 1);
      return {
        version: 1 as const, exportedAt: new Date().toISOString(), truncated: attempts.length > limit,
        attempts: attempts.slice(0, limit).map(row => ({ ...row, submittedAt: row.submittedAt.toISOString() }))
      };
    }),
    dataStatus: t.procedure.query(({ ctx }) => getAccountDataStatus(ctx.database, requireAppUser(ctx.appUser).id)),
    locale: t.procedure.query(async ({ ctx }): Promise<{ locale: AppLocale | null }> => {
      const appUser = requireAppUser(ctx.appUser);
      const row = await ctx.database.db
        .select({ locale: appUsers.preferredLocale })
        .from(appUsers)
        .where(eq(appUsers.id, appUser.id))
        .get();
      return { locale: row?.locale ?? null };
    }),
    setLocale: t.procedure
      .input(z.object({ locale: z.custom<AppLocale>((value) => typeof value === "string" && isAppLocale(value)) }))
      .mutation(async ({ ctx, input }): Promise<{ locale: AppLocale }> => {
        const appUser = requireAppUser(ctx.appUser);
        const now = new Date();
        await ctx.database.db
          .update(appUsers)
          .set({ preferredLocale: input.locale, updatedAt: now })
          .where(eq(appUsers.id, appUser.id))
          .run();
        ctx.analytics?.identify({
          distinctId: appUser.clerkUserId,
          properties: { locale: input.locale }
        });
        return { locale: input.locale };
      })
  });

export type { AppDataStatus } from "./accountReadModel.js";
