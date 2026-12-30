import { problemTeam } from "./problemTeam.js";
import { getProblemSnapshot, snapshotInput } from "./problemSnapshot.js";
import { schema } from "@icpc-trainer/db";
import { eq } from "drizzle-orm";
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
    leetcode: t.procedure.query(async ({ ctx }) => {
      requireAppUser(ctx.appUser);
      const catalog = schema.leetcodeCatalog;
      return await ctx.database.db.select({ entries: catalog.entries, checkedAt: catalog.checkedAt })
        .from(catalog).where(eq(catalog.id, 1)).get() ?? null;
    }),
    team: t.procedure.query(({ ctx }) => problemTeam(ctx.database, requireAppUser(ctx.appUser).id)),
    snapshot: t.procedure.input(snapshotInput).query(({ ctx, input }) =>
      getProblemSnapshot(ctx.database, requireAppUser(ctx.appUser).id, input)),
    overview: t.procedure.input(listInputSchema).query(({ ctx, input }) =>
      getFindProblemsOverview(ctx.database, requireAppUser(ctx.appUser).id, input?.limit))
  });

export type { FindProblemRow, FindProblemsOverview } from "./findProblemsReadModel.js";
