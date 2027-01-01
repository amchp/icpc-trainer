import type { JudgePreviewContest, JudgeRegularCatalogProblem } from "../judges.js";
import type { CatalogEntry } from "./catalogImport.js";
import { estimateContestStarsFromName } from "./problemRating.js";

const regularContestStars = (contestName: string): number => {
  const divisionMatch = /(?:div\.?|division)\s*([1-4])/i.exec(contestName);
  const division = divisionMatch?.[1];

  switch (division) {
    case "1":
      return 5;
    case "2":
      return 4;
    case "3":
      return 3;
    case "4":
      return 2;
    default:
      return estimateContestStarsFromName(contestName) || 3;
  }
};

// Keep preview-only contests even when the problem set has no matching rows.
export function codeforcesCatalog(
  gyms: readonly JudgePreviewContest[],
  rounds: readonly JudgePreviewContest[],
  problems: readonly JudgeRegularCatalogProblem[]
): CatalogEntry[] {
  const catalog = new Map([...gyms, ...rounds].map(contest => [contest.judgeId, contest]));
  const regularIds = new Set(rounds.map(contest => contest.judgeId));
  const seen = new Set<string>();
  const byContest = new Map<string, JudgeRegularCatalogProblem[]>();
  for (const problem of problems) {
    const id = problem.judgeContestId;
    if (id === undefined || !regularIds.has(id) || seen.has(problem.judgeId)) continue;
    seen.add(problem.judgeId);
    const group = byContest.get(id) ?? [];
    group.push(problem);
    byContest.set(id, group);
  }
  return [...catalog.values()].map(contest => {
    const tasks = byContest.get(contest.judgeId);
    return tasks ? { ...contest, stars: regularContestStars(contest.name), problems: tasks } : contest;
  });
}
