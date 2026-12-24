import { chunks, excludedColumn, schema, SQLITE_BINDING_CHUNK_SIZE, type DatabaseService } from "@icpc-trainer/db";
import { SUBMISSION_STATUSES } from "@icpc-trainer/shared";
import { eq, inArray, sql } from "drizzle-orm";
import { Buffer } from "node:buffer";

const { problemProgress, submissions } = schema;
// Never allocate through max(problem_id). Imports and deleted rows can leave large gaps.
const pageSize = 2048;
const planeBytes = pageSize / 8;
type Pages = Map<number, Buffer>;

function mark(pages: Pages, id: number, solved: boolean) {
  const page = Math.floor(id / pageSize);
  let bytes = pages.get(page);
  if (!bytes) {
    bytes = Buffer.alloc(2 * planeBytes);
    pages.set(page, bytes);
  }
  const byte = (id % pageSize) >> 3;
  const bit = 1 << (id & 7);
  bytes[byte] = bytes[byte]! | bit;
  if (solved) bytes[byte + planeBytes] = bytes[byte + planeBytes]! | bit;
}

export function forEachProblem(pages: Pages, solved: boolean, visit: (id: number) => void) {
  for (const [page, bytes] of pages) {
    for (let i = 0; i < planeBytes; i++) {
      let bits = bytes[i + (solved ? planeBytes : 0)]!;
      while (bits) {
        visit(page * pageSize + i * 8 + 31 - Math.clz32(bits & -bits));
        bits &= bits - 1;
      }
    }
  }
}

function encode(pages: Pages) {
  return JSON.stringify([1, ...Array.from(pages, ([index, bytes]) => [index, bytes.toString("base64")])]);
}

export function decodeProgress(row: typeof problemProgress.$inferSelect): Pages | undefined {
  if (row.revision !== row.builtRevision || !row.bits) return undefined;
  try {
    const parsed: unknown = JSON.parse(row.bits);
    if (!Array.isArray(parsed) || parsed[0] !== 1) return undefined;
    const pages: Pages = new Map();
    for (const pair of parsed.slice(1)) {
      if (!Array.isArray(pair)) return undefined;
      const [index, data] = pair;
      if (!Number.isSafeInteger(index) || index < 0 || pages.has(index) || typeof data !== "string") return undefined;
      const bytes = Buffer.from(data, "base64");
      if (bytes.length !== planeBytes * 2 || bytes.toString("base64") !== data) return undefined;
      pages.set(index, bytes);
    }
    return pages;
  } catch {
    return undefined;
  }
}

// A withdrawal or remapping can remove a solve. Rebuild from all *mapped* verdicts
// for changed handles only, including other accepted submissions for the same problem.
export async function rebuildProblemProgress({ db }: DatabaseService, userIds: readonly number[]) {
  const result = new Map<number, Pages>();
  for (const ids of chunks([...new Set(userIds)], SQLITE_BINDING_CHUNK_SIZE)) {
    const [sources, facts] = await db.batch([
      db.select({ userId: problemProgress.userId, revision: problemProgress.revision })
        .from(problemProgress).where(inArray(problemProgress.userId, ids)),
      db.select({
        userId: submissions.userId, problemId: submissions.problemId,
        solved: sql`max(${submissions.status} = ${SUBMISSION_STATUSES.AC})`.mapWith(Boolean)
      }).from(submissions).where(inArray(submissions.userId, ids))
        .groupBy(submissions.userId, submissions.problemId)
    ]);
    for (const id of ids) result.set(id, new Map());
    for (const fact of facts) mark(result.get(fact.userId)!, fact.problemId, fact.solved);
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
