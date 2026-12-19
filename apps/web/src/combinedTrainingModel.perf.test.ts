import type { FindProblemRow, UpsolvingProblemRow } from "@icpc-trainer/api";
import { expect, it } from "vitest";
import { combineProblems } from "./combinedTrainingModel.js";

it("rebuilds only the edited search row across 20 status changes on a large catalog", () => {
  let nameReads = 0;
  let catalog = Array.from({ length: 8_000 }, (_, index): FindProblemRow => ({
    problemJudgeId: `${index}A`,
    get problemName() {
      nameReads++;
      return `Problem ${index}`;
    },
    contestName: `Contest ${index}`,
    contestLink: `/contest/${index}`,
    problemLink: `/contest/${index}/problem/A`,
    rating: 1200, solvePercentage: 50, friendSolvedCount: 0, tags: ["math"]
  }));
  let simulated = catalog.slice(0, 2_000).map((row): UpsolvingProblemRow => ({
    ...row, judge: "codeforces", status: "attempted"
  }));
  let rows = combineProblems(catalog, simulated);
  expect(rows).toHaveLength(8_000);
  nameReads = 0;
  let replacements = 0;
  for (let i = 0; i < 20; i++) {
    catalog = catalog.with(i, { ...catalog[i]!, status: "review_later" });
    const updated = simulated.with(i, { ...simulated[i]!, status: "review_later" });
    const next = combineProblems(catalog, updated);
    replacements += next.filter((row, index) => row !== rows[index]).length;
    expect(next[i]?.status).toBe("review_later");
    expect(next.at(-1)?.searchText).toContain("problem 7999");
    simulated = updated;
    rows = next;
  }
  expect(replacements).toBe(20);
  expect(nameReads).toBe(20);
});

it("refreshes overlap and fallback tags when only the catalog changes", () => {
  const row: UpsolvingProblemRow = {
    judge: "codeforces", problemJudgeId: "1A", problemName: "One", contestName: "First",
    problemLink: "/1/A", status: "attempted", rating: 900, solvePercentage: 45, friendSolvedCount: 1
  };
  const catalog = { ...row, contestLink: "/1", tags: ["dp"] };
  expect(combineProblems([catalog], [row])[0]).toMatchObject({ inCatalog: true, tags: ["dp"] });
  expect(combineProblems([{ ...catalog, tags: ["math"] }], [row])[0]?.tags).toEqual(["math"]);
  expect(combineProblems([], [row])[0]).toMatchObject({ inCatalog: false, tags: [] });
});
