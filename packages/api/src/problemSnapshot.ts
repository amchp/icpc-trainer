import { schema, type DatabaseService } from "@icpc-trainer/db";
import { JUDGES, USER_TYPES, type UpsolvingManualProblemStatus } from "@icpc-trainer/shared";
import { and, isNull, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { z } from "zod";

import { practiceCutoffs } from "./practiceImports.js";
import { practiceSignals, type PracticeSignals } from "./practiceSignals.js";
import { profileKey } from "./upsolvingComparisons.js";
import { rosterIds } from "./problemMetadata.js";
import { decodeProgress, forEachProblem, rebuildProblemProgress } from "./problemProgress.js";

const { appUserJudgeUsers: membership, appUserProblemReviews: reviews, problemProgress,
  trainingVersions: versions, upsolvingComparisons: comparisons, problems, problemTags, contests, userContestStates: states } = schema;

const token = z.string().max(128).optional();
export const snapshotInput = z.object({ catalog: token, statistics: token, personal: token }).optional();
export interface ProblemVersions { catalog: string; statistics: string; personal: string }

type Problem = [id: number, contest: number, judgeId: string, name: string, link: string, tags: number[]];
type Metrics = [rating: number, solvePercentage: number];
export interface ProblemCatalog {
  contests: Record<number, string>;
  tags: string[];
  problems: Problem[];
}
export interface PersonalProblems {
  // Both bit planes and counts follow catalog order, then authorized QOJ rows.
  attempted: string;
  solved: string;
  friendCounts: number[];
  simulated: number[];
  practice?: PracticeSignals;
  practiceCutoffs?: Record<number, number>;
  manual: Record<number, UpsolvingManualProblemStatus>;
  extra: ProblemCatalog;
  extraStatistics: Metrics[];
}
export interface ProblemSnapshot {
  versions: ProblemVersions;
  catalog?: ProblemCatalog;
  statistics?: Metrics[];
  personal?: PersonalProblems;
}

function versionQueries({ db }: DatabaseService, appUserId: number) {
  return [
    db.select().from(versions).where(or(and(inArray(versions.scope, ["catalog", "statistics", "extras"]), eq(versions.owner, 0)),
      and(inArray(versions.scope, ["review", "upsolving"]), eq(versions.owner, appUserId)))),
    db.select({ id: membership.userId, role: membership.role, revision: sql<number>`coalesce(${problemProgress.revision}, 0)`,
      simulation: versions.token })
      .from(membership)
      .leftJoin(problemProgress, eq(problemProgress.userId, membership.userId))
      .leftJoin(versions, and(eq(versions.scope, "simulation"), eq(versions.owner, membership.userId),
        eq(membership.role, USER_TYPES.Profile)))
      .where(eq(membership.appUserId, appUserId)).orderBy(asc(membership.userId))
  ] as const;
}

function fingerprint(appUserId: number,
  tokens: Awaited<ReturnType<typeof versionQueries>[0]>,
  handles: Awaited<ReturnType<typeof versionQueries>[1]>): ProblemVersions {
  const t = Object.fromEntries(tokens.map(row => [row.scope, row.token]));
  const catalog = "1-" + t.catalog;
  return {
    catalog,
    statistics: catalog + "-" + t.statistics,
    personal: createHash("sha256").update(JSON.stringify([3, catalog, appUserId, t.review, t.upsolving, t.extras, handles])).digest("hex")
  };
}

async function revisions(database: DatabaseService, appUserId: number) {
  const [tokens, handles] = await database.db.batch([...versionQueries(database, appUserId)]);
  return fingerprint(appUserId, tokens, handles);
}

function metadata(database: DatabaseService) {
  const tags = database.db.select({ tags: sql`json_group_array(${problemTags.tag})` })
    .from(problemTags).where(eq(problemTags.problemId, problems.id));
  return database.db.select({
    id: problems.id, contest: contests.id, contestName: contests.name,
    judgeId: problems.judgeId, name: problems.name, link: problems.link,
    rating: problems.rating, solvePercentage: problems.solvePercentage,
    tags: sql`${tags}`.mapWith((value): string[] => JSON.parse(value))
  }).from(problems).innerJoin(contests, eq(contests.id, problems.contestId));
}

function normalize(rows: Awaited<ReturnType<typeof metadata>>) {
  const catalog: ProblemCatalog = { contests: {}, problems: [], tags: [] };
  const tags = new Map<string, number>();
  const statistics: Metrics[] = [];
  for (const row of rows) {
    catalog.contests[row.contest] = row.contestName;
    const indices = row.tags.sort().map(tag => {
      if (!tags.has(tag)) tags.set(tag, tags.size);
      return tags.get(tag)!;
    });
    catalog.problems.push([row.id, row.contest, row.judgeId, row.name.trim() || row.judgeId, row.link, indices]);
    statistics.push([row.rating, row.solvePercentage]);
  }
  catalog.tags = [...tags.keys()];
  return { catalog, statistics };
}

type Shared = ReturnType<typeof normalize> & { catalogVersion: string; statisticsVersion: string };
// One shared catalog per database. Never retain roster or private data here.
const cache = new WeakMap<DatabaseService, Shared>();

async function sharedData(database: DatabaseService, version: ProblemVersions): Promise<Shared> {
  const previous = cache.get(database);
  const keys = { catalogVersion: version.catalog, statisticsVersion: version.statistics };
  const filter = and(isNull(problems.appUserId), eq(problems.judge, JUDGES.Codeforces));
  if (previous?.catalogVersion === version.catalog) {
    if (previous.statisticsVersion === version.statistics) return previous;
    const rows = await database.db.select({ rating: problems.rating, percent: problems.solvePercentage })
      .from(problems).where(filter).orderBy(asc(problems.id));
    return { ...keys, catalog: previous.catalog, statistics: rows.map(r => [r.rating, r.percent]) };
  }
  const rows = await metadata(database).where(filter).orderBy(asc(problems.id));
  return { ...keys, ...normalize(rows) };
}

async function personalData(database: DatabaseService, appUserId: number, catalog: ProblemCatalog) {
  const profiles = rosterIds(database, appUserId, USER_TYPES.Profile);
  const simulated = database.db.select({ id: states.contestId }).from(states)
    .where(and(eq(states.simulated, true), inArray(states.userId, profiles)));
  const cutoffs = practiceCutoffs(database, appUserId);
  const [handles, overrides, simulations, extraRows, tokens, members] = await database.db.batch([
    database.db.select({ id: membership.userId, role: membership.role, progress: problemProgress }).from(membership)
      .leftJoin(problemProgress, eq(problemProgress.userId, membership.userId))
      .where(eq(membership.appUserId, appUserId)).orderBy(asc(membership.userId)),
    database.db.select({ id: reviews.problemId, status: reviews.status })
      .from(reviews).where(eq(reviews.appUserId, appUserId)),
    database.db.select({
      id: contests.id, cutoff: cutoffs.cutoff, profiles: comparisons.profiles, counts: comparisons.counts,
      current: sql`json_group_array(${states.userId})`.mapWith((ids): number[] => JSON.parse(ids))
    }).from(states).innerJoin(contests, eq(contests.id, states.contestId))
      .leftJoin(cutoffs, eq(cutoffs.contestId, contests.id))
      .leftJoin(comparisons, and(eq(comparisons.appUserId, appUserId), eq(comparisons.contestId, contests.id)))
      .where(and(eq(states.simulated, true), inArray(states.userId, profiles))).groupBy(contests.id)
      .orderBy(desc(contests.updatedAt), asc(contests.name), asc(contests.id)),
    metadata(database).where(and(isNull(problems.appUserId), eq(problems.judge, JUDGES.Qoj), inArray(problems.contestId, simulated)))
      .orderBy(asc(problems.id)),
    ...versionQueries(database, appUserId)
  ]);
  const extra = normalize(extraRows);
  const fields = new Map(simulations.filter(r => r.counts?.length && r.profiles === profileKey(r.current))
    .map(r => [r.id, new Map(r.counts!.map(c => [c.judgeId, c]))]));
  const upsolving: NonNullable<PracticeSignals["upsolving"]> = {};
  const position = new Map<number, number>();
  const contestByProblem = new Map<number, number>();
  for (const source of [catalog, extra.catalog]) {
    for (const [id, contest, judgeId] of source.problems) {
      const counts = fields.get(contest)?.get(judgeId);
      if (counts) upsolving[id] = { total: counts.total, teams: counts.teams, timed: counts.timed };
      position.set(id, position.size);
      contestByProblem.set(id, contest);
    }
  }
  const simulatedIds = simulations.map(r => r.id);
  const practice = practiceSignals(contestByProblem, new Set(simulatedIds));
  const attempted = Buffer.alloc(Math.ceil(position.size / 8));
  const solved = Buffer.alloc(attempted.length);
  const friendCounts = Array<number>(position.size).fill(0);
  const mark = (bits: Buffer) => (id: number) => {
    const i = position.get(id);
    if (i !== undefined) bits[i >> 3] = bits[i >> 3]! | (1 << (i & 7));
  };
  const decoded = handles.map(({ id, role, progress }) => ({
    role, id, attempts: progress && decodeProgress(progress)
  }));
  const repaired = await rebuildProblemProgress(database, decoded.filter(r => !r.attempts).map(r => r.id));
  for (const handle of decoded) {
    const attempts = handle.attempts ?? repaired.get(handle.id)!;
    if (handle.role === USER_TYPES.Profile) {
      practice.include(attempts, true);
      forEachProblem(attempts, false, mark(attempted));
      forEachProblem(attempts, true, mark(solved));
    } else if (handle.role === USER_TYPES.Friend) {
      practice.include(attempts, false);
      forEachProblem(attempts, true, id => {
        const i = position.get(id);
        if (i !== undefined) friendCounts[i] = friendCounts[i]! + 1;
      });
    }
  }
  const signals = practice.result();
  if (Object.keys(upsolving).length) signals.upsolving = upsolving;
  const personal: PersonalProblems = {
    attempted: attempted.toString("base64"), solved: solved.toString("base64"), friendCounts,
    manual: Object.fromEntries(overrides.filter(r => position.has(r.id)).map(r => [r.id, r.status])),
    simulated: simulatedIds, practice: signals, extra: extra.catalog, extraStatistics: extra.statistics
  };
  const active = simulations.flatMap(r => r.cutoff ? [[r.id, r.cutoff]] : []);
  if (active.length) personal.practiceCutoffs = Object.fromEntries(active);
  // Repairs read after the batch, so only those need another version check.
  const after = repaired.size ? await revisions(database, appUserId) : fingerprint(appUserId, tokens, members);
  return { personal, after };
}

export async function getProblemSnapshot(database: DatabaseService, appUserId: number,
  known: z.infer<typeof snapshotInput>): Promise<ProblemSnapshot> {
  let version = await revisions(database, appUserId);
  for (let attempt = 0; attempt < 3; attempt++) {
    const catalogChanged = known?.catalog !== version.catalog;
    const statisticsChanged = catalogChanged || known?.statistics !== version.statistics;
    const personalChanged = catalogChanged || known?.personal !== version.personal;
    if (!statisticsChanged && !personalChanged) return { versions: version };
    const shared = await sharedData(database, version);
    const result = personalChanged ? await personalData(database, appUserId, shared.catalog) : undefined;
    // A sync or roster edit may have committed between the reads. Only publish
    // an internally consistent set of catalog positions and matching bit planes.
    const after = result?.after ?? await revisions(database, appUserId);
    if (after.statistics === version.statistics && after.personal === version.personal) {
      cache.set(database, shared);
      return {
        versions: version,
        ...(catalogChanged && { catalog: shared.catalog }),
        ...(statisticsChanged && { statistics: shared.statistics }),
        ...(result && { personal: result.personal })
      };
    }
    version = after;
  }
  throw new Error("Training data changed during loading. Retry the request.");
}
