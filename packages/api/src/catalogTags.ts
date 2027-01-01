import { type DatabaseService, schema } from "@icpc-trainer/db";
import { JUDGES } from "@icpc-trainer/shared";
import { TRPCError } from "@trpc/server";
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";

const { problems, problemTags } = schema;

export const selectedTags = z.array(z.string().trim().min(1).max(50)).max(20)
  .transform(tags => [...new Set(tags)]);

export const catalogTags = (database: DatabaseService, tags?: string[]) =>
  database.db.selectDistinct({ tag: problemTags.tag })
    .from(problemTags).innerJoin(problems, eq(problemTags.problemId, problems.id))
    .where(and(tags ? inArray(problemTags.tag, tags) : undefined, eq(problems.judge, JUDGES.Codeforces),
      isNull(problems.appUserId), isNotNull(problems.contestId)));

// Allow an edit to retain old tags only on the record that already has them.
export async function validateCatalogTags(database: DatabaseService, tags: string[], previous?: string[] | null) {
  const added = tags.filter(tag => !previous?.includes(tag));
  if (!added.length) return;
  const matches = await catalogTags(database, added);
  if (matches.length !== added.length) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Select tags from the problem catalog." });
  }
}
