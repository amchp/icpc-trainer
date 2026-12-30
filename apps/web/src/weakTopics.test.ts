import { expect, it } from "vitest";

import { compareTopics } from "./weakTopics.js";
import { applyReviews, indexProblems, type CompleteSnapshot } from "./problemSnapshot.js";

function problem(id: number, contestId: number, rating: number, tags = ["dp"]) {
  return {
    id, contestId, rating, tags, contestName: "Round", judge: "codeforces" as const,
    inUpsolving: true, hasSubmission: false, status: "upsolved" as const,
    displayProblemName: String(id), problemLink: "#"
  };
}

it("uses Participated contests and distinguishes skipped problems from attempts through review edits", () => {
  const snapshot: CompleteSnapshot = {
    versions: { catalog: "1", statistics: "1", personal: "1" },
    catalog: {
      contests: { 1: "Participated", 2: "Solo" }, tags: ["dp", "math"],
      problems: [
        [1, 1, "1A", "Solved", "/a", [0]], [2, 1, "1B", "Attempted", "/b", [0]],
        [3, 1, "1C", "Skipped", "/c", [0, 1]], [4, 2, "2A", "Solo attempt", "/d", [1]],
        [5, 2, "2B", "Unseen", "/e", [1]]
      ]
    },
    statistics: [[900, 60], [1400, 60], [2000, 60], [1200, 60], [800, 60]],
    personal: {
      attempted: btoa(String.fromCharCode(0b01011)), solved: btoa(String.fromCharCode(1)),
      friendCounts: [0, 0, 0, 0, 0], simulated: [1], manual: {}, extraStatistics: [],
      extra: { contests: {}, tags: [], problems: [] }
    }
  };
  const rows = applyReviews(indexProblems(snapshot), { 2: "in_progress", 3: "review_later" });
  const report = compareTopics(rows);
  expect(report).toMatchObject({ total: 3, missed: 2, contests: 1 });
  expect(report.results).toMatchObject([
    { tag: "dp", total: 3, frequency: 1, misses: [{ id: 2, hasSubmission: true }, { id: 3, hasSubmission: false }] },
    { tag: "math", total: 1, frequency: 1, misses: [{ id: 3 }] }
  ]);
});

it("keeps the practice rating based on one minimum per contest independently of the lowest miss", () => {
  const report = compareTopics([
    problem(1, 1, 1600), problem(2, 1, 3300), problem(3, 2, 1800),
    ...[4, 5, 6, 7].map(id => problem(id, 1, 2500, ["fft"])),
    { ...problem(8, 3, 1300), status: "solved", hasSubmission: true },
    problem(9, 2, 1700, []), problem(10, 2, 0), { ...problem(11, 4, 1000), judge: "qoj" }
  ]);
  expect(report).toMatchObject({ total: 8, missed: 7, untagged: 1, unrated: 1, contests: 3 });
  expect(report.results).toMatchObject([
    { tag: "dp", contests: 3, frequency: 2, lowestRating: 1600, level: 1700,
      search: { tags: "dp", minRating: 1700, maxRating: 1900, status: "upsolved" } },
    { tag: "fft", contests: 1, frequency: 1, level: 2500 }
  ]);
});

it("sorts by lowest unsolved rating, then by misses at that rating, independently of contest counts", () => {
  const { results } = compareTopics([
    problem(1, 1, 1800, ["math"]), problem(2, 2, 1300, ["math"]), problem(3, 3, 1600, ["math"]),
    problem(4, 4, 1200, ["graphs", "trees"]), problem(5, 4, 1200, ["trees"]),
    problem(6, 5, 1200, ["dp"]), problem(7, 6, 2000, ["dp"]),
    { ...problem(8, 5, 800, ["math"]), status: "solved", hasSubmission: true }
  ]);
  expect(results.map(t => [t.tag, t.lowestRating, t.atLowest])).toEqual([
    ["trees", 1200, 2], ["dp", 1200, 1], ["graphs", 1200, 1], ["math", 1300, 1]
  ]);
  expect(results[3]!.misses.map(p => p.rating)).toEqual([1300, 1600, 1800]);
});

it("searches from the topic rating through 200 points higher even when new problems fall outside the range", () => {
  const search = (rating: number) => compareTopics([
    { ...problem(1, 1, 1400), status: "attempted", hasSubmission: true },
    { ...problem(2, 2, rating), inUpsolving: false, status: "new" }
  ]).results[0]!.search;
  const range = { minRating: 1400, maxRating: 1600 };
  expect(search(1300)).toMatchObject({ ...range, status: undefined });
  expect(search(1400)).toMatchObject({ ...range, status: "upsolved" });
  expect(search(1600)).toMatchObject({ ...range, status: "upsolved" });
  expect(search(1700)).toMatchObject({ ...range, status: undefined });
  expect(search(0)).toMatchObject({ ...range, status: undefined });
});

it("clears solved problems and gives no recommendations without eligible contests", () => {
  expect(compareTopics([]).results).toEqual([]);
  expect(compareTopics([{ ...problem(1, 1, 1200), status: "solved", hasSubmission: true }]))
    .toMatchObject({ total: 1, missed: 0, results: [] });
});
