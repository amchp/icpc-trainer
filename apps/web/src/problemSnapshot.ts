import type { ProblemCatalog, ProblemSnapshot, ProblemVersions } from "@icpc-trainer/api";
import type { UpsolvingManualProblemStatus } from "@icpc-trainer/shared";
import { practiceLevel, practiceScore } from "./practiceScore.js";
import type { CombinedProblemRow } from "./combinedTrainingModel.js";
import { problemKey, toSearchableUpsolvingProblemRow } from "./upsolvingProblemTableModel.js";

export type CompleteSnapshot = Required<ProblemSnapshot>;
export type StoredCatalog = Pick<CompleteSnapshot, "catalog" | "statistics"> & {
  versions: Pick<ProblemVersions, "catalog" | "statistics">;
};

export function mergeSnapshot(update: ProblemSnapshot, previous?: StoredCatalog | CompleteSnapshot): CompleteSnapshot {
  const { versions } = update;
  const sameCatalog = versions.catalog === previous?.versions.catalog;
  const catalog = update.catalog ?? (sameCatalog ? previous?.catalog : undefined);
  const statistics = update.statistics ?? (sameCatalog && versions.statistics === previous?.versions.statistics
    ? previous.statistics : undefined);
  const personal = update.personal ?? (sameCatalog && previous && "personal" in previous &&
    versions.personal === previous.versions.personal ? previous.personal : undefined);
  if (!catalog || !statistics || !personal || catalog.problems.length !== statistics.length ||
      personal.extra.problems.length !== personal.extraStatistics.length ||
      personal.friendCounts.length !== catalog.problems.length + personal.extra.problems.length) {
    throw new Error("Mismatched problem snapshot.");
  }
  return { catalog, statistics, personal, versions };
}

export type IndexedProblem = CombinedProblemRow & {
  id: number;
  contestId: number;
  simulated: boolean;
  hasSubmission: boolean;
};
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

// Build search strings once per snapshot. Manual edits only replace the affected row.
export function indexProblems({ catalog, statistics, personal }: CompleteSnapshot) {
  const attempted = atob(personal.attempted);
  const solved = atob(personal.solved);
  const has = (plane: string, index: number) => Boolean(plane.charCodeAt(index >> 3) & (1 << (index & 7)));
  const size = Math.ceil(personal.friendCounts.length / 8);
  if (attempted.length !== size || solved.length !== size) throw new Error("Invalid problem bitset.");
  const simulated = new Map(personal.simulated.map((id, index) => [id, index]));
  const submitted = new Set<number>();
  const entries = [...catalog.problems, ...personal.extra.problems];
  const signals = personal.practice;
  const ratings = new Map<number, Map<number, number>>();
  const solvedRatings: number[] = [];
  entries.forEach(([id, contest], i) => {
    if (has(attempted, i)) submitted.add(contest);
    if (!signals) return;
    const [rating] = (i < statistics.length ? statistics[i] : personal.extraStatistics[i - statistics.length])!;
    if (rating <= 0) return;
    if (has(solved, i)) solvedRatings.push(rating);
    if (!simulated.has(contest)) return;
    const tasks = ratings.get(contest) ?? new Map<number, number>();
    tasks.set(id, rating);
    ratings.set(contest, tasks);
  });
  const level = signals && practiceLevel(signals, ratings, solvedRatings, Date.now());
  const rows: IndexedProblem[] = [];
  const contestOrder = new Map<number, number>();
  function append(source: ProblemCatalog, metrics: CompleteSnapshot["statistics"], offset: number, judge: "codeforces" | "qoj") {
    source.problems.forEach(([id, contest, problemJudgeId, problemName, problemLink, tags], index) => {
      const i = index + offset;
      const accepted = has(solved, i);
      const inCatalog = judge === "codeforces" && (!accepted || !simulated.has(contest));
      if (!inCatalog && !simulated.has(contest)) return;
      const [rating, solvePercentage] = metrics[index]!;
      const tried = has(attempted, i);
      const cutoff = personal.practiceCutoffs?.[contest] ?? 0;
      const inUpsolving = simulated.has(contest) && submitted.has(contest) &&
        (accepted || tried || rating <= 0 || rating > cutoff);
      const status = accepted ? "solved" : tried ? "attempted" : inUpsolving ? "upsolved" : "new";
      const row = toSearchableUpsolvingProblemRow({
        judge, problemJudgeId, problemName, problemLink, rating, solvePercentage, status,
        contestName: source.contests[contest]!, friendSolvedCount: personal.friendCounts[i]!
      });
      const practice = level && signals && rating > 0
        ? practiceScore(rating, level, signals.participants[contest], signals.solves[id],
          inUpsolving && status === "attempted" ? signals.upsolving?.[id] : undefined)
        : undefined;
      rows.push({ ...row, id, contestId: contest, hasSubmission: tried, inCatalog, inUpsolving, simulated: simulated.has(contest),
        ...(practice && { practice }),
        tags: tags.map(tag => source.tags[tag]!) });
      if (!inCatalog) contestOrder.set(id, simulated.get(contest)!);
    });
  }
  append(catalog, statistics, 0, "codeforces");
  append(personal.extra, personal.extraStatistics, catalog.problems.length, "qoj");
  // Mirror the old catalog-first merge for equal sort keys.
  rows.sort((a, b) => Number(b.inCatalog) - Number(a.inCatalog) ||
    (a.inCatalog ? a.rating - b.rating || compare(a.contestName, b.contestName)
      : contestOrder.get(a.id)! - contestOrder.get(b.id)! || a.rating - b.rating) ||
    compare(a.problemJudgeId, b.problemJudgeId) || a.id - b.id);
  const byKey = new Map(rows.map(row => [problemKey(row), row]));
  return { rows, byKey, level };
}

export function applyReviews(index: ReturnType<typeof indexProblems>, manual: Record<number, UpsolvingManualProblemStatus>) {
  const result: IndexedProblem[] = [];
  for (const row of index.rows) {
    const status = manual[row.id];
    if (status && row.status !== "solved") {
      result.push({ ...row, status, inUpsolving: row.simulated });
    } else if (row.inCatalog || row.inUpsolving) result.push(row);
  }
  return result;
}
