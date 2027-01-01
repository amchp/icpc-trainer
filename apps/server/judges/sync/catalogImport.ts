import { JudgeSyncStep, type AppUserIdTag } from "@icpc-trainer/api";
import type { DatabaseService, DatabaseServiceTag } from "@icpc-trainer/db";
import { JUDGES, SYNC_OPERATION_PHASES, type JudgeProvider } from "@icpc-trainer/shared";
import { Effect } from "effect";

import { contestLink } from "../contestLinks.js";
import type { JudgeContest, JudgePreviewContest, JudgeProblem } from "../judges.js";
import {
  loadCatalogProblems, publishedCupRatings, saveContests, saveProblems,
  type ProblemRow, type StoredContest, type StoredProblem
} from "./catalogStore.js";
import { runJudgeOperation, syncEffect } from "./events.js";
import { estimateSolvePercentage, estimateTrainingRating, trainingRatingSource } from "./problemRating.js";

export interface CatalogEntry extends JudgePreviewContest {
  readonly stars?: number;
  readonly problems?: readonly JudgeProblem[];
}

type ImportBatch =
  | { kind: "catalog"; entries: readonly CatalogEntry[] }
  | { kind: "standings"; contest: JudgeContest };

type ProblemInput =
  | { kind: "catalog"; stored: ReadonlyMap<string, StoredProblem> }
  | { kind: "standings"; source: ReturnType<typeof trainingRatingSource>; published?: ReadonlyMap<string, number | undefined> };

async function problemInput(
  database: DatabaseService, judge: JUDGES, batch: ImportBatch, contests: ReadonlyMap<string, StoredContest>
): Promise<ProblemInput> {
  if (batch.kind === "catalog") {
    const ids = batch.entries.flatMap(entry => entry.problems?.map(problem => problem.judgeId) ?? []);
    return { kind: "catalog", stored: await loadCatalogProblems(database, judge, ids) };
  }
  const { judgeId } = batch.contest;
  const source = trainingRatingSource(judge, contests.get(judgeId)?.link);
  const published = source === "qoj" ? await publishedCupRatings(database, judgeId) : undefined;
  return { kind: "standings", source, published };
}

function problemRows(contest: StoredContest, tasks: readonly JudgeProblem[], input: ProblemInput): ProblemRow[] {
  const maxSolvesInContest = Math.max(0, ...tasks.map(problem => problem.solves));
  const participants = input.kind === "catalog" ? maxSolvesInContest : contest.participants ?? 0;
  const source = input.kind === "standings" ? input.source : undefined;
  return tasks.map(problem => {
    const existing = input.kind === "catalog" ? input.stored.get(problem.judgeId) : undefined;
    const published = input.kind === "standings" ? input.published?.get(problem.judgeId) : undefined;
    const counts = { participants, solves: problem.solves, maxSolvesInContest };
    return {
      judgeId: problem.judgeId,
      name: problem.name,
      link: problem.link,
      contestId: contest.id,
      solves: problem.solves,
      solvePercentage: existing && contest.participants !== null
        ? existing.solvePercentage : estimateSolvePercentage(counts),
      rating: problem.rating ?? published ?? existing?.rating ??
        estimateTrainingRating({ ...counts, stars: contest.stars ?? 0 }, source),
      tags: input.kind === "catalog" && problem.tags
        ? [...new Set(problem.tags.map(tag => tag.trim()).filter(Boolean))] : undefined
    };
  });
}

// Both full catalogs and individual refetches resolve contest IDs before writing
// problems. Only a catalog owns tags, and only standings know the field size.
async function importContests(database: DatabaseService, judge: JUDGES, batch: ImportBatch) {
  const entries = batch.kind === "catalog" ? batch.entries : [batch.contest];
  const contests = await saveContests(database, judge, entries.map(entry => ({
    judgeId: entry.judgeId,
    name: entry.name.trim(),
    link: entry.link?.trim() || contestLink(judge, entry.judgeId),
    durationSeconds: entry.durationSeconds,
    participants: batch.kind === "standings" ? batch.contest.participants : undefined,
    stars: entry.stars
  })));

  const input = await problemInput(database, judge, batch, contests);
  const rows = entries.flatMap(entry => {
    const contest = contests.get(entry.judgeId);
    if (!contest) throw new Error(`Missing imported contest ${entry.judgeId}.`);
    return entry.problems?.length ? problemRows(contest, entry.problems, input) : [];
  });
  await saveProblems(database, judge, rows, input.kind === "catalog"
    ? input : { kind: "standings", replaceRating: input.source !== undefined });
  return rows.length;
}

export function importContestCatalog(database: DatabaseService, judge: JUDGES, entries: readonly CatalogEntry[]) {
  const regular = entries.filter(entry => entry.problems?.length);
  return syncEffect({
    provider: judge,
    phase: regular.length ? SYNC_OPERATION_PHASES.RegularCatalog : SYNC_OPERATION_PHASES.Database,
    step: regular.length ? JudgeSyncStep.RegularCatalog : undefined,
    action: regular.length ? "regular catalog import" : "contest finder catalog"
  }, async () => ({
    contestsUpserted: entries.length,
    regularContestsImported: regular.length,
    regularProblemsImported: await importContests(database, judge, { kind: "catalog", entries })
  }));
}

function contestContext(provider: JudgeProvider, contestJudgeId: string) {
  return {
    provider, phase: SYNC_OPERATION_PHASES.Contests, step: JudgeSyncStep.Contests,
    action: `contest ${contestJudgeId}`, contestJudgeId
  } as const;
}

export function upsertFetchedContest(
  database: DatabaseService, judge: JUDGES, contest: JudgeContest
) {
  return syncEffect(contestContext(judge, contest.judgeId),
    () => importContests(database, judge, { kind: "standings", contest }));
}

export function syncContest(
  database: DatabaseService, judge: JUDGES, contestId: string,
  getContest: (id: string) => Effect.Effect<JudgeContest, unknown, DatabaseServiceTag | AppUserIdTag>
) {
  return Effect.gen(function* () {
    const contest = yield* runJudgeOperation(database, contestContext(judge, contestId), getContest(contestId));
    return yield* upsertFetchedContest(database, judge, contest);
  });
}
