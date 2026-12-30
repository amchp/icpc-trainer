import { JUDGE_SOURCE_FILTERS } from "@icpc-trainer/shared";
import type { CombinedProblemRow } from "./combinedTrainingModel.js";
import { median } from "./practiceScore.js";

const practiceMargin = 200;

type Problem = Pick<CombinedProblemRow, "id" | "judge" | "tags" | "rating" | "status" | "displayProblemName" | "problemLink">;
type Attempt = { problem: Problem; time: number };
type Topic = { tag: string; attempts: Attempt[]; solves: number[]; available: Set<number> };

export function compareTopics(rows: readonly Problem[], activity: Record<number, number>) {
  const topics = new Map<string, Topic>();
  const ratings = new Map<number, { solved: number; count: number }>();
  let total = 0, solved = 0, untagged = 0, unrated = 0;

  // The snapshot has one row per problem across Profiles. Manual review states can
  // mask "attempted", so use actual submission dates to decide what counts.
  for (const problem of rows) {
    if (problem.judge !== "codeforces" || problem.id === undefined) continue;
    const time = activity[problem.id];
    if (problem.rating <= 0) {
      if (time !== undefined) unrated++;
      continue;
    }
    if (!problem.tags.length) {
      if (time !== undefined) untagged++;
      continue;
    }
    const accepted = problem.status === "solved";
    if (time !== undefined) {
      total++;
      solved += Number(accepted);
      const bucket = ratings.get(problem.rating) ?? { solved: 0, count: 0 };
      bucket.count++;
      bucket.solved += Number(accepted);
      ratings.set(problem.rating, bucket);
    }
    for (const tag of problem.tags) {
      let topic = topics.get(tag);
      if (!topic) {
        topic = { tag, attempts: [], solves: [], available: new Set() };
        topics.set(tag, topic);
      }
      if (time !== undefined) {
        topic.attempts.push({ problem, time });
        if (accepted) topic.solves.push(problem.rating);
      } else if (problem.status === "new" || problem.status === "upsolved") {
        topic.available.add(problem.rating);
      }
    }
  }

  const active = [...topics.values()].filter(topic => topic.attempts.length);
  const sparse = active.filter(topic => topic.attempts.length >= 4).length < 2;
  const results = active.map(({ tag, attempts, solves, available }) => {
    const wins = solves.length;
    const rate = Math.round(100 * wins / attempts.length);
    // Match the topic's rating mix. A harder set of tasks alone shouldn't create a gap.
    const expected = attempts.reduce((sum, { problem }) => {
      const bucket = ratings.get(problem.rating)!;
      return sum + bucket.solved / bucket.count;
    }, 0);
    const baseline = Math.round(100 * expected / attempts.length);
    const gap = sparse || attempts.length < 4 ? null : rate - baseline;
    const level = solves.length >= 3 ? Math.round(median(solves) / 100) * 100 : undefined;
    const nearest = level === undefined ? undefined : [...available].sort((a, b) =>
      Math.abs(a - level) - Math.abs(b - level) || a - b)[0];
    // Keep the range centered on the estimate unless it would return no new problems.
    const target = level !== undefined && nearest !== undefined && Math.abs(nearest - level) <= practiceMargin
      ? level : nearest;
    const search = {
      tags: tag,
      judges: [JUDGE_SOURCE_FILTERS.CodeforcesContest, JUDGE_SOURCE_FILTERS.CodeforcesGym].join(","),
      status: available.size ? "upsolved" : undefined,
      minRating: target === undefined ? undefined : Math.max(1, target - practiceMargin),
      maxRating: target === undefined ? undefined : target + practiceMargin
    };
    return { tag, attempts, wins, rate, baseline, gap, level, search };
  });
  results.sort((a, b) => (a.gap ?? Infinity) - (b.gap ?? Infinity) ||
    b.attempts.length - a.attempts.length || a.tag.localeCompare(b.tag));
  return { total, solved, untagged, unrated, sparse, results };
}

export type TopicResult = ReturnType<typeof compareTopics>["results"][number];
