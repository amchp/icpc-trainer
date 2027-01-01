import { chunks, excludedColumn, schema, SQLITE_BINDING_CHUNK_SIZE, type DatabaseService } from "@icpc-trainer/db";
import { JUDGES } from "@icpc-trainer/shared";
import { and, eq, inArray, isNull, lt, notInArray, or, sql } from "drizzle-orm";

const { contests, leetcodeCatalog, problems, problemTags } = schema;

interface ContestRow {
  readonly judgeId: string;
  readonly name: string;
  readonly link: string;
  readonly durationSeconds?: number;
  readonly participants?: number;
  readonly stars?: number;
}

const contestColumns = {
  id: contests.id, judgeId: contests.judgeId, name: contests.name, link: contests.link,
  durationSeconds: contests.durationSeconds, participants: contests.participants, stars: contests.stars
};
export type StoredContest = Pick<typeof contests.$inferSelect, keyof typeof contestColumns>;

// Previews can fill gaps, but only standings supply participants and definitive stars.
function contestChanged(row: ContestRow, stored: StoredContest | undefined) {
  return !stored || stored.name !== row.name || stored.link !== row.link ||
    (row.durationSeconds !== undefined && row.durationSeconds !== stored.durationSeconds) ||
    (row.participants !== undefined && row.participants !== stored.participants) ||
    (row.stars !== undefined && row.stars !== stored.stars &&
      (row.participants !== undefined || stored.participants === null || stored.stars === null));
}

export async function saveContests({ db }: DatabaseService, judge: JUDGES, entries: readonly ContestRow[]) {
  const stored = new Map<string, StoredContest>();
  const timestamp = new Date();
  for (const batch of chunks(entries, SQLITE_BINDING_CHUNK_SIZE)) {
    const rows = await db.select(contestColumns).from(contests)
      .where(and(eq(contests.judge, judge), inArray(contests.judgeId, batch.map(row => row.judgeId))));
    for (const row of rows) stored.set(row.judgeId, row);

    const changed = batch.map(row => {
      if (row.name) return row;
      const fallback = `${judge === JUDGES.Codeforces ? "Codeforces" : "QOJ"} Contest ${row.judgeId}`;
      return { ...row, name: stored.get(row.judgeId)?.name || fallback };
    }).filter(row => contestChanged(row, stored.get(row.judgeId)));
    if (!changed.length) continue;

    const saved = await db.insert(contests).values(changed.map(row => ({
      ...row, judge, createdAt: timestamp, updatedAt: timestamp
    }))).onConflictDoUpdate({
      target: [contests.judgeId, contests.judge],
      set: {
        name: excludedColumn("name"),
        link: excludedColumn("link"),
        durationSeconds: sql`coalesce(excluded.duration_seconds, ${contests.durationSeconds})`,
        participants: sql`coalesce(excluded.participants, ${contests.participants})`,
        // Standings may have arrived since the comparison above.
        stars: sql`case when excluded.participants is null and ${contests.participants} is not null
          then coalesce(${contests.stars}, excluded.stars)
          else coalesce(excluded.stars, ${contests.stars}) end`,
        updatedAt: excludedColumn("updated_at")
      }
    }).returning(contestColumns);
    for (const row of saved) stored.set(row.judgeId, row);
  }
  return stored;
}

export interface ProblemRow {
  readonly judgeId: string;
  readonly name: string;
  readonly link: string;
  readonly contestId: number;
  readonly solves: number;
  readonly solvePercentage: number;
  readonly rating: number;
  readonly tags?: readonly string[];
}

type TagChange = { problemId: number; tags: readonly string[] };

async function reconcileTags({ db }: DatabaseService, changes: readonly TagChange[]) {
  // Reconcile the entire set atomically even if another refresh changed it after our read.
  for (const batch of chunks(changes, SQLITE_BINDING_CHUNK_SIZE / 2)) {
    const removeStale = db.delete(problemTags).where(or(...batch.map(({ problemId, tags }) =>
      and(eq(problemTags.problemId, problemId), notInArray(problemTags.tag, [...tags]))
    )));
    const desired = batch.flatMap(({ problemId, tags }) => tags.map(tag => ({ problemId, tag })));
    const inserts = chunks(desired, SQLITE_BINDING_CHUNK_SIZE).map(rows =>
      db.insert(problemTags).values(rows).onConflictDoNothing()
    );
    await db.batch([removeStale, ...inserts]);
  }
}

const problemFields = {
  id: problems.id, judgeId: problems.judgeId, name: problems.name, link: problems.link,
  contestId: problems.contestId, solves: problems.solves, solvePercentage: problems.solvePercentage,
  rating: problems.rating
};

export type StoredProblem = Pick<typeof problems.$inferSelect, keyof typeof problemFields> & { tags: string };

// Daily catalogs are large and mostly unchanged. Read metadata and tags together
// so an unchanged batch needs no write request, even for tag-only comparisons.
export async function loadCatalogProblems({ db }: DatabaseService, judge: JUDGES, ids: readonly string[]) {
  const stored = new Map<string, StoredProblem>();
  for (const batch of chunks(ids, SQLITE_BINDING_CHUNK_SIZE)) {
    const rows = await db.select({
      ...problemFields,
      tags: sql<string>`(select json_group_array(${problemTags.tag}) from ${problemTags}
        where ${problemTags.problemId} = ${problems.id})`
    }).from(problems).where(and(isNull(problems.appUserId), eq(problems.judge, judge), inArray(problems.judgeId, batch)));
    for (const row of rows) stored.set(row.judgeId, row);
  }
  return stored;
}

function problemChanged(row: ProblemRow, stored: StoredProblem | undefined) {
  return !stored || stored.name !== row.name || stored.link !== row.link || stored.contestId !== row.contestId ||
    stored.solves !== row.solves || stored.solvePercentage !== row.solvePercentage || stored.rating !== row.rating;
}

type ProblemSource =
  | { kind: "catalog"; stored: ReadonlyMap<string, StoredProblem> }
  | { kind: "standings"; replaceRating: boolean };

export async function saveProblems(
  database: DatabaseService, judge: JUDGES, rows: readonly ProblemRow[], source: ProblemSource
) {
  const timestamp = new Date();
  const ids = new Map<string, number>();
  const changed = source.kind === "catalog" ? rows.filter(row => problemChanged(row, source.stored.get(row.judgeId))) : rows;
  const rating = source.kind === "standings" && !source.replaceRating ? problems.rating : excludedColumn("rating");
  const percentage = source.kind === "catalog" ? sql`case when exists (
    select 1 from ${contests} where ${contests.id} = excluded.contest_id and ${contests.participants} is not null
  ) then ${problems.solvePercentage} else excluded.solve_percentage end` : excludedColumn("solve_percentage");

  for (const batch of chunks(changed, SQLITE_BINDING_CHUNK_SIZE)) {
    const upsert = database.db.insert(problems).values(batch.map(({ tags, ...row }) => ({
      ...row, judge, createdAt: timestamp, updatedAt: timestamp
    }))).onConflictDoUpdate({
      target: [problems.judgeId, problems.judge],
      set: {
        name: excludedColumn("name"),
        link: excludedColumn("link"),
        contestId: excludedColumn("contest_id"),
        solves: excludedColumn("solves"),
        solvePercentage: percentage,
        rating,
        updatedAt: excludedColumn("updated_at")
      },
      // A single contest refetch needs no preliminary problem or tag reads.
      setWhere: source.kind === "standings" ? sql`${problems.name} is not excluded.name
        or ${problems.link} is not excluded.link or ${problems.contestId} is not excluded.contest_id
        or ${problems.solves} is not excluded.solves or ${problems.solvePercentage} is not excluded.solve_percentage
        or ${problems.rating} is not ${rating}` : undefined
    });
    if (source.kind === "standings") {
      await upsert.run();
    } else {
      const saved = await upsert.returning({ id: problems.id, judgeId: problems.judgeId });
      for (const row of saved) ids.set(row.judgeId, row.id);
    }
  }

  if (source.kind === "catalog") {
    await reconcileTags(database, changedTags(rows, source.stored, ids));
  }
}

function changedTags(
  rows: readonly ProblemRow[], stored: ReadonlyMap<string, StoredProblem>, ids: ReadonlyMap<string, number>
) {
  const changes: TagChange[] = [];
  for (const row of rows) {
    if (row.tags === undefined) continue;
    const existing = stored.get(row.judgeId);
    const problemId = ids.get(row.judgeId) ?? existing?.id;
    if (problemId === undefined) throw new Error(`Missing imported problem ${row.judgeId}.`);
    const previous = new Set<string>(existing ? JSON.parse(existing.tags) : []);
    if (previous.size !== row.tags.length || row.tags.some(tag => !previous.has(tag))) {
      changes.push({ problemId, tags: row.tags });
    }
  }
  return changes;
}

export async function publishedCupRatings({ db }: DatabaseService, contestId: string) {
  const { contestFields } = schema;
  const field = await db.select({ tasks: contestFields.tasks }).from(contestFields)
    .where(and(eq(contestFields.key, `qoj:${contestId}`), eq(contestFields.source, "cup"))).get();
  return new Map(field?.tasks.map(task => [task.id, task.publishedRating]));
}

// LeetCode is a verified whole-catalog snapshot without contest foreign keys.
type LeetcodeSnapshot = Omit<typeof leetcodeCatalog.$inferSelect, "id">;
export type LeetcodeEntry = LeetcodeSnapshot["entries"][number];

export function loadLeetcodeSnapshot({ db }: DatabaseService) {
  return db.select().from(leetcodeCatalog).where(eq(leetcodeCatalog.id, 1)).get();
}

export function publishLeetcodeSnapshot({ db }: DatabaseService, snapshot: LeetcodeSnapshot) {
  return db.insert(leetcodeCatalog).values({ id: 1, ...snapshot }).onConflictDoUpdate({
    target: leetcodeCatalog.id, set: snapshot, setWhere: lt(leetcodeCatalog.checkedAt, snapshot.checkedAt)
  }).run();
}
