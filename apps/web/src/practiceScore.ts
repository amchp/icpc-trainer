import { MIN_UPSOLVING_TEAMS, type PracticeLevel } from "@icpc-trainer/shared";
import type { CompleteSnapshot } from "./problemSnapshot.js";

export { practiceLevel, type PracticeLevel } from "@icpc-trainer/shared";

type Signals = NonNullable<CompleteSnapshot["personal"]["practice"]>;

export function practiceScore(rating: number, level: PracticeLevel, participants = 0, solved = 0,
  comparison?: NonNullable<Signals["upsolving"]>[number]) {
  const gap = rating - (level.rating + 100);
  const width = gap < 0 ? 140 : 240;
  const fit = 100 * Math.exp(-0.5 * (gap / width) ** 2);
  const bonus = participants >= 3 ? 60 * solved / (participants + 4) * Math.min(1, fit / 40) : 0;
  const upsolving = comparison && comparison.teams >= MIN_UPSOLVING_TEAMS
    ? 20 * comparison.timed / (comparison.teams + 4) : 0;
  return { level, gap, width, fit, participants, solved, bonus, comparison, upsolving, score: fit + bonus + upsolving };
}
