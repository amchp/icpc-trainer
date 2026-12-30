import { revisitDue, utcDay } from "@icpc-trainer/shared";
import type { CombinedProblemRow } from "./combinedTrainingModel.js";
import type { trpc } from "./trpc.js";

type Candidate = Awaited<ReturnType<typeof trpc.problemJournal.revisits.query>>[number];

export const minimumGap = 200;

export function revisitRows(problems: readonly CombinedProblemRow[], candidates: Candidate[], now: number) {
  const journal = new Map(candidates.map(item => [item.id, item]));
  const today = utcDay(now);
  return problems.flatMap(problem => {
    if (problem.status !== "solved" || !problem.id || !problem.practice) return [];
    const item = journal.get(problem.id);
    const gap = problem.rating - problem.practice.level.rating;
    if (!item || gap < minimumGap) return [];
    const { state, editorial, recurring, solvedAt } = item;
    const reviews = state?.reviews.length ?? 0;
    const due = revisitDue(solvedAt, state);
    const elapsed = due === null || today < due ? null : 30 + Math.min(30, (today - due) / 86_400_000);
    const fit = Math.max(5, 25 - Math.round(Math.abs(gap - 300) / 100) * 5);
    const history = reviews || (editorial && recurring) ? 15 : 10;
    const score = elapsed === null ? null : elapsed + fit + history;
    return [{ ...item, problem, gap, reviews, due, elapsed, fit, history, score }];
  });
}

export type RevisitRow = ReturnType<typeof revisitRows>[number];
export type RevisitSort = "problem" | "rating" | "score" | "solvedAt" | "due" | "reviews";

export function compareRevisits(key: RevisitSort, desc: boolean) {
  function value(row: RevisitRow) {
    if (key === "problem") return row.problem.displayProblemName;
    if (key === "rating") return row.problem.rating;
    return row[key];
  }
  return (a: RevisitRow, b: RevisitRow) => {
    const left = value(a);
    const right = value(b);
    if (left === null || right === null) {
      if (left !== right) return left === null ? 1 : -1;
    } else if (left !== right) {
      const order = typeof left === "string" ? left.localeCompare(String(right)) : left - Number(right);
      return desc ? -order : order;
    }
    return (a.due ?? Infinity) - (b.due ?? Infinity) || a.id - b.id;
  };
}
