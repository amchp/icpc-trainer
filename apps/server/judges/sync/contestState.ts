import { chunks, excludedColumn, schema, SQLITE_BINDING_CHUNK_SIZE, type DatabaseService } from "@icpc-trainer/db";
import { sql } from "drizzle-orm";

const { userContestStates: states } = schema;

export const writeContestStates = async (
  database: DatabaseService,
  rows: readonly (typeof states.$inferInsert)[],
  source: "participation" | "mapped" = "participation"
): Promise<void> => {
  // Mapped aggregates carry the latest submission write time. Advance it even
  // if a late mapping reproduces the same totals as an earlier participation.
  const newerMapping = source === "mapped" ? sql`or ${states.updatedAt} < excluded.updated_at` : sql.empty();
  for (const batch of chunks(rows, SQLITE_BINDING_CHUNK_SIZE)) {
    await database.db.insert(states).values(batch).onConflictDoUpdate({
      target: [states.userId, states.contestId],
      set: {
        submissionCount: excludedColumn("submission_count"),
        acceptedCount: excludedColumn("accepted_count"),
        distinctProblemCount: excludedColumn("distinct_problem_count"),
        practiceOnly: excludedColumn("practice_only"),
        simulated: excludedColumn("simulated"),
        lastSubmissionAt: excludedColumn("last_submission_at"),
        updatedAt: excludedColumn("updated_at")
      },
      // Compare atomically, including transitions to or from a null submission time.
      setWhere: sql`${states.submissionCount} is not excluded.submission_count
        or ${states.acceptedCount} is not excluded.accepted_count
        or ${states.distinctProblemCount} is not excluded.distinct_problem_count
        or ${states.practiceOnly} is not excluded.practice_only
        or ${states.simulated} is not excluded.simulated
        or ${states.lastSubmissionAt} is not excluded.last_submission_at ${newerMapping}`
    }).run();
  }
};
