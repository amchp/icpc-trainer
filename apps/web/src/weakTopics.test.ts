import { expect, it } from "vitest";

import { compareTopics } from "./weakTopics.js";

function problem(id: number, tags: string[], rating: number, status: "solved" | "new" | "attempted" | "in_progress") {
  return { id, tags, rating, status, judge: "codeforces" as const, displayProblemName: String(id), problemLink: "#" };
}

it("matches the difficulty mix, counts a multi-tag problem once overall and excludes missing evidence", () => {
  const rows = [
    problem(1, ["dp", "math"], 1200, "solved"),
    problem(2, ["dp"], 1600, "attempted"),
    problem(3, ["dp"], 1600, "in_progress"),
    problem(4, ["dp"], 1600, "attempted"),
    problem(5, ["math"], 1200, "solved"),
    problem(6, ["math"], 1200, "solved"),
    problem(7, ["math"], 1600, "solved"),
    problem(8, [], 1600, "attempted"),
    problem(9, ["dp"], 0, "solved"),
    problem(10, ["dp"], 1200, "in_progress")
  ];
  const activity = Object.fromEntries(rows.slice(0, 9).map(({ id }) => [id, id]));
  const report = compareTopics(rows, activity);
  expect(report).toMatchObject({ total: 7, solved: 4, untagged: 1, unrated: 1 });
  // DP's expected rate is (100 + 25 + 25 + 25) / 4, not the overall 4/7.
  expect(report.results[0]).toMatchObject({ tag: "dp", wins: 1, rate: 25, baseline: 44, gap: -19, level: undefined });
});

it("counts the full history for results and practice even when the only recent attempt failed", () => {
  const rows = [
    problem(1, ["dp"], 1200, "solved"),
    problem(2, ["dp"], 1300, "solved"),
    problem(3, ["dp"], 1400, "solved"),
    problem(4, ["dp"], 1500, "attempted"),
    problem(5, ["graphs"], 1300, "new"),
    problem(6, ["dp"], 1200, "new"),
    problem(7, ["dp"], 1500, "new")
  ];
  const report = compareTopics(rows, { 1: 1, 2: 2, 3: 3, 4: Date.now() });
  expect(report).toMatchObject({ total: 4, solved: 3, sparse: true });
  expect(report.results[0]).toMatchObject({
    tag: "dp", rate: 75, gap: null, level: 1300,
    search: { tags: "dp", minRating: 1200, maxRating: 1200, status: "upsolved" }
  });
});
