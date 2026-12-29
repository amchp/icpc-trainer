import { chunks, excludedColumn, schema, SQLITE_BINDING_CHUNK_SIZE, type DatabaseService } from "@icpc-trainer/db";
import { SUBMISSION_STATUSES } from "@icpc-trainer/shared";
import { eq, inArray, sql } from "drizzle-orm";
import { Buffer } from "node:buffer";
import { deflateSync, inflateSync } from "node:zlib";

const { problemProgress, submissions } = schema;
// One record per mapped problem, independent of the largest problem ID. Keeping
// both minima lets us apply the current contest mapping without a history scan.
export type Attempt = [id: number, first: number, accepted: number | null];

export function forEachProblem(attempts: Attempt[], solved: boolean, visit: (id: number) => void) {
  for (const [id, , accepted] of attempts) if (!solved || accepted !== null) visit(id);
}

// This cache crosses the database connection on a fresh personal read. Compress
// long histories, where the same timestamp often appears for both minima.
function encode(attempts: Attempt[]) {
  const data = JSON.stringify([2, attempts]);
  return data.length < 2048 ? data : "z:" + deflateSync(data, { level: 1 }).toString("base64");
}

export function decodeProgress(row: typeof problemProgress.$inferSelect): Attempt[] | undefined {
  if (row.revision !== row.builtRevision || !row.bits) return undefined;
  try {
    const data = row.bits.startsWith("z:")
      ? inflateSync(Buffer.from(row.bits.slice(2), "base64"), { maxOutputLength: 16 * 1024 * 1024 }).toString()
      : row.bits;
    const parsed: unknown = JSON.parse(data);
    // Older bitsets lack timing. As with stale revisions, repair them once on demand.
    if (!Array.isArray(parsed) || parsed[0] !== 2 || !Array.isArray(parsed[1])) return undefined;
    let previous = -1;
    for (const entry of parsed[1]) {
      if (!Array.isArray(entry) || entry.length !== 3) return undefined;
      const [id, first, accepted] = entry;
      if (!Number.isSafeInteger(id) || id <= previous || !Number.isSafeInteger(first) ||
          (accepted !== null && (!Number.isSafeInteger(accepted) || accepted < first))) return undefined;
      previous = id;
    }
    return parsed[1];
  } catch {
    return undefined;
  }
}

// A withdrawal or remapping can remove a solve. Rebuild from all *mapped* verdicts
// for changed handles only, including other accepted submissions for the same problem.
export async function rebuildProblemProgress({ db }: DatabaseService, userIds: readonly number[]) {
  const result = new Map<number, Attempt[]>();
  for (const ids of chunks([...new Set(userIds)], SQLITE_BINDING_CHUNK_SIZE)) {
    const [sources, facts] = await db.batch([
      db.select({ userId: problemProgress.userId, revision: problemProgress.revision })
        .from(problemProgress).where(inArray(problemProgress.userId, ids)),
      db.select({
        userId: submissions.userId, problemId: submissions.problemId,
        first: sql<number>`min(${submissions.submittedAt})`.mapWith(Number),
        accepted: sql<number | null>`min(case when ${submissions.status} = ${SUBMISSION_STATUSES.AC}
          then ${submissions.submittedAt} end)`
      }).from(submissions).where(inArray(submissions.userId, ids))
        .groupBy(submissions.userId, submissions.problemId).orderBy(submissions.userId, submissions.problemId)
    ]);
    for (const id of ids) result.set(id, []);
    for (const fact of facts) result.get(fact.userId)!.push([fact.problemId, fact.first, fact.accepted]);
    // Revision changes are atomic with the source write. A slower rebuild can
    // never publish over a newer sync, even across API processes.
    const revisions = new Map(sources.map(source => [source.userId, source.revision]));
    for (const batch of chunks(ids, 100)) {
      const values = batch.map(userId => {
        const revision = revisions.get(userId) ?? 0;
        return { userId, revision, builtRevision: revision, bits: encode(result.get(userId)!) };
      });
      await db.insert(problemProgress).values(values).onConflictDoUpdate({
        target: problemProgress.userId,
        set: { bits: excludedColumn("bits"), builtRevision: excludedColumn("built_revision") },
        setWhere: eq(problemProgress.revision, excludedColumn("revision"))
      });
    }
  }
  return result;
}
