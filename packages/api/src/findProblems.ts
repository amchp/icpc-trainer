import { schema } from "@icpc-trainer/db";
import { JUDGES, SUBMISSION_STATUSES, USER_TYPES } from "@icpc-trainer/shared";
import { and, eq, inArray, sql } from "drizzle-orm";
import { rosterIds } from "./problemMetadata.js";
import { getProblemSnapshot, snapshotInput } from "./problemSnapshot.js";
import type { initTRPC } from "@trpc/server";
import { listInputSchema } from "./listInput.js";

import { getFindProblemsOverview } from "./findProblemsReadModel.js";
import type { ApiContext } from "./index.js";
import { requireAppUser } from "./appUsers.js";

type TrpcInstance = ReturnType<typeof initTRPC.context<ApiContext>>["create"] extends () => infer T
  ? T
  : never;

export const createFindProblemsRouter = (t: TrpcInstance) =>
  t.router({
    // Keep dates out of the shared catalog and off the Problems startup path.
    topicActivity: t.procedure.query(async ({ ctx }) => {
      const profiles = rosterIds(ctx.database, requireAppUser(ctx.appUser).id, USER_TYPES.Profile);
      const { submissions } = schema;
      // A retry after a solve must not turn an old solve into a new one.
      const rows = await ctx.database.db.select({
        id: submissions.problemId,
        time: sql<number>`coalesce(min(case when ${submissions.status} = ${SUBMISSION_STATUSES.AC}
          then ${submissions.submittedAt} end), max(${submissions.submittedAt}))`
      }).from(submissions).where(and(
        eq(submissions.judge, JUDGES.Codeforces), inArray(submissions.userId, profiles)
      )).groupBy(submissions.problemId);
      return Object.fromEntries(rows.map(row => [row.id, row.time]));
    }),
    snapshot: t.procedure.input(snapshotInput).query(({ ctx, input }) =>
      getProblemSnapshot(ctx.database, requireAppUser(ctx.appUser).id, input)),
    overview: t.procedure.input(listInputSchema).query(({ ctx, input }) =>
      getFindProblemsOverview(ctx.database, requireAppUser(ctx.appUser).id, input?.limit))
  });

export type { FindProblemRow, FindProblemsOverview } from "./findProblemsReadModel.js";
