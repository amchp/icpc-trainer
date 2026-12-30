import type { Attempt } from "./problemProgress.js";

const windowMs = 5 * 60 * 60 * 1000;

export interface PracticeSignals {
  // One run per contest. Only the viewer's own runs leave the server.
  runs: [contest: number, start: number, ...solved: number[]][];
  participants: Record<number, number>;
  solves: Record<number, number>;
  upsolving?: Record<number, { total: number; teams: number; timed: number }>;
}

export function practiceSignals(contests: Map<number, number>, simulated: Set<number>) {
  const runs = new Map<number, PracticeSignals["runs"][number]>();
  const participants: Record<number, number> = {};
  const solves: Record<number, number> = {};

  function include(attempts: Attempt[], profile: boolean) {
    // Group each handle separately. Two Profiles attempting one task each
    // cannot establish a simulation, and their solves must not be pooled.
    const groups = new Map<number, Attempt[]>();
    for (const attempt of attempts) {
      const contest = contests.get(attempt[0]);
      if (contest === undefined || (profile && !simulated.has(contest))) continue;
      const group = groups.get(contest);
      if (group) group.push(attempt);
      else groups.set(contest, [attempt]);
    }
    for (const [contest, group] of groups) {
      if (group.length < 2) continue;
      const start = group.reduce((min, attempt) => Math.min(min, attempt[1]), Infinity);
      let attempted = 0;
      const solved: number[] = [];
      for (const [id, first, accepted] of group) {
        if (first < start + windowMs) attempted++;
        if (accepted !== null && accepted < start + windowMs) solved.push(id);
      }
      if (attempted < 2) continue;
      if (profile) {
        const previous = runs.get(contest);
        if (!previous || previous[1] > start) runs.set(contest, [contest, start, ...solved]);
      } else {
        participants[contest] = (participants[contest] ?? 0) + 1;
        for (const id of solved) solves[id] = (solves[id] ?? 0) + 1;
      }
    }
  }

  return {
    include,
    result(): PracticeSignals {
      // Smaller groups cannot earn a bonus. Omit their timing-derived counts.
      for (const id of Object.keys(solves)) {
        if (participants[contests.get(Number(id))!]! < 3) delete solves[Number(id)];
      }
      for (const id of Object.keys(participants)) {
        if (participants[Number(id)]! < 3) delete participants[Number(id)];
      }
      return { runs: [...runs.values()].sort((a, b) => a[1] - b[1] || a[0] - b[0]), participants, solves };
    }
  };
}
