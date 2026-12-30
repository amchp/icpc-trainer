import { JUDGES } from "@icpc-trainer/shared";
import { expect, it } from "vitest";
import { applyTeam, combineTeam } from "./problemTeam.js";

const team: Parameters<typeof combineTeam>[0] = { members: [
  { id: 1, judge: JUDGES.Codeforces, handle: "a", submissions: [[7, null], [8, 500]] },
  { id: 2, judge: JUDGES.Codeforces, handle: "b", submissions: [[7, 400], [8, 300]] },
  { id: 3, judge: JUDGES.Qoj, handle: "a", submissions: [[1_000_000_000, 100]] }
] };

it("uses only checked profiles for first solves and keeps separate accounts with the same handle", () => {
  expect(combineTeam(team, [])).toBeUndefined();
  expect(combineTeam(team, [99])).toBeUndefined();
  expect(combineTeam(team, [3])!.firstSolves).toEqual({ 7: 400, 8: 300 });
  const remaining = combineTeam(team, [2])!;
  expect(remaining.attempted.has(7)).toBe(true);
  expect(remaining.firstSolves).toEqual({ 8: 500, 1000000000: 100 });
});

it("preserves manual marks and leaves the original rows intact with no profiles checked", () => {
  const row = {
    judge: "codeforces", problemName: "Test", problemJudgeId: "1A", problemLink: "/1A",
    contestName: "Round", rating: 1200, solvePercentage: 40, friendSolvedCount: 2,
    displayProblemName: "A. Test", searchText: "test", inUpsolving: true, inCatalog: true, tags: []
  } as const;
  const rows = [
    { ...row, id: 7, status: "solved" as const },
    { ...row, id: 8, status: "attempted" as const },
    { ...row, id: 9, status: "review_later" as const },
    { ...row, id: 10, status: "in_progress" as const }
  ];
  const filtered = applyTeam(rows, combineTeam(team, [1, 2, 3])!);
  expect(filtered.map(r => r.status)).toEqual(["new", "new", "review_later", "in_progress"]);
  expect(filtered[0]?.statusLocked).toBe(true);
  expect(rows[0]?.status).toBe("solved");
});
