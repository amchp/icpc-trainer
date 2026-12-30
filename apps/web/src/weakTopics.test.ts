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

it("excludes untouched easy practice problems but retains attempts and timed contest misses", () => {
  const snapshot: CompleteSnapshot = {
    versions: { catalog: "1", statistics: "1", personal: "1" },
    catalog: {
      contests: { 1: "Practice", 2: "Virtual" }, tags: ["dp"],
      problems: [
        [1, 1, "1A", "Easy", "/a", [0]], [2, 1, "1B", "Attempt", "/b", [0]],
        [3, 1, "1C", "Above cutoff", "/c", [0]], [4, 1, "1D", "Solved", "/d", [0]],
        [5, 2, "2A", "Timed miss", "/e", [0]], [6, 2, "2B", "Solved", "/f", [0]],
        [7, 2, "2C", "Solved", "/g", [0]]
      ]
    },
    statistics: [[800, 0], [1200, 0], [1900, 0], [1600, 0], [800, 0], [1200, 0], [1300, 0]],
    personal: {
      attempted: btoa(String.fromCharCode(0b1101010)), solved: btoa(String.fromCharCode(0b1101000)),
      friendCounts: [0, 0, 0, 0, 0, 0, 0], simulated: [1, 2], practiceCutoffs: { 1: 1800 },
      manual: {}, extraStatistics: [], extra: { contests: {}, tags: [], problems: [] }
    }
  };
  const rows = applyReviews(indexProblems(snapshot), {});
  const report = compareTopics(rows);
  expect(report).toMatchObject({ total: 6, missed: 3, contests: 2 });
  expect(report.results[0]).toMatchObject({
    misses: [{ id: 5, hasSubmission: false }, { id: 2, hasSubmission: true }, { id: 3, hasSubmission: false }],
    search: { maxRating: 1200, participation: "participated", defaultSort: "rating-asc" }
  });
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
    { tag: "dp", contests: 3, frequency: 2, level: 1700,
      search: { tags: "dp", participation: "participated", maxRating: 1900 } },
    { tag: "fft", contests: 1, frequency: 1, level: 2500 }
  ]);
});

it("orders topics by the maximum rating sent to Practice, even when the easiest miss is an outlier", () => {
  const { results } = compareTopics([
    problem(1, 1, 2400, ["math"]), problem(2, 2, 800, ["math"]), problem(3, 3, 2200, ["math"]),
    problem(4, 4, 1500, ["graphs", "trees"]), problem(5, 5, 1700, ["graphs", "trees"]),
    problem(6, 6, 1400, ["dp"]), problem(7, 7, 2200, ["dp"])
  ]);
  expect(results.map(t => [t.tag, t.search.maxRating])).toEqual([
    ["graphs", 1800], ["trees", 1800], ["dp", 2000], ["math", 2400]
  ]);
  expect(results[3]!.misses.map(p => p.rating)).toEqual([800, 2200, 2400]);
});

it("uses only Participated problems even when participation differs within the same contest", () => {
  const report = compareTopics([
    { ...problem(1, 1, 1400), status: "attempted", hasSubmission: true },
    { ...problem(2, 1, 800), inUpsolving: false, status: "new" },
    { ...problem(3, 1, 0, []), inUpsolving: false, status: "new" }
  ]);
  expect(report).toMatchObject({ total: 1, missed: 1, untagged: 0, unrated: 0 });
  expect(report.results[0]).toMatchObject({ level: 1400 });
  expect(report.results[0]!.search).toEqual({
    tags: "dp", judges: "codeforces-contest,codeforces-gym", participation: "participated",
    defaultSort: "rating-asc", maxRating: 1600
  });
});

it("clears solved problems and gives no recommendations without eligible contests", () => {
  expect(compareTopics([]).results).toEqual([]);
  expect(compareTopics([{ ...problem(1, 1, 1200), status: "solved", hasSubmission: true }]))
    .toMatchObject({ total: 1, missed: 0, results: [] });
});
