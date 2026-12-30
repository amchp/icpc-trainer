import { JUDGE_SOURCE_FILTERS } from "@icpc-trainer/shared";
import type { IndexedProblem } from "./problemSnapshot.js";
import { median } from "./practiceScore.js";

const practiceMargin = 200;
type Problem = Pick<IndexedProblem, "id" | "judge" | "contestId" | "contestName" | "inUpsolving" |
  "hasSubmission" | "tags" | "rating" | "status" | "displayProblemName" | "problemLink">;
type Topic = {
  tag: string;
  total: number;
  misses: Problem[];
  contests: Set<number>;
  lowestMiss: Map<number, number>;
  available: Set<number>;
};

export function compareTopics(rows: readonly Problem[]) {
  const topics = new Map<string, Topic>();
  const contests = new Set<number>();
  let total = 0, missed = 0, untagged = 0, unrated = 0;

  // Use the same Participated flag as Problems. Only those contests contribute
  // evidence, but the full Codeforces catalog still supplies practice.
  for (const problem of rows) {
    if (problem.judge !== "codeforces") continue;
    const { contestId, rating, status, inUpsolving } = problem;
    if (!problem.tags.length) {
      if (inUpsolving) untagged++;
      continue;
    }
    if (rating <= 0) {
      if (inUpsolving) unrated++;
      continue;
    }
    if (inUpsolving) {
      contests.add(contestId);
      total++;
      if (status !== "solved") missed++;
    }
    for (const tag of problem.tags) {
      let topic = topics.get(tag);
      if (!topic) {
        topic = { tag, total: 0, misses: [], contests: new Set(), lowestMiss: new Map(), available: new Set() };
        topics.set(tag, topic);
      }
      if (status === "new" || status === "upsolved") topic.available.add(rating);
      if (!inUpsolving) continue;
      topic.total++;
      topic.contests.add(contestId);
      if (status === "solved") continue;
      topic.misses.push(problem);
      // Give each contest one vote, even when several hard tasks share a tag.
      topic.lowestMiss.set(contestId, Math.min(rating, topic.lowestMiss.get(contestId) ?? Infinity));
    }
  }

  const results = [...topics.values()].filter(topic => topic.misses.length).map(topic => {
    const { tag, misses, lowestMiss, available } = topic;
    misses.sort((a, b) => a.rating - b.rating || a.id - b.id);
    const lowestRating = misses[0]!.rating;
    const atLowest = misses.filter(problem => problem.rating === lowestRating).length;
    const frequency = lowestMiss.size;
    const level = Math.round(median([...lowestMiss.values()]) / 100) * 100;
    const maxRating = level + practiceMargin;
    const hasNew = [...available].some(rating => rating >= level && rating <= maxRating);
    const search = {
      tags: tag,
      judges: [JUDGE_SOURCE_FILTERS.CodeforcesContest, JUDGE_SOURCE_FILTERS.CodeforcesGym].join(","),
      status: hasNew ? "upsolved" : undefined,
      minRating: level,
      maxRating
    };
    return { tag, total: topic.total, contests: topic.contests.size, frequency, misses, lowestRating, atLowest, level, search };
  });
  results.sort((a, b) => a.lowestRating - b.lowestRating || b.atLowest - a.atLowest || a.tag.localeCompare(b.tag));
  return { total, missed, contests: contests.size, untagged, unrated, results };
}

export type TopicResult = ReturnType<typeof compareTopics>["results"][number];
