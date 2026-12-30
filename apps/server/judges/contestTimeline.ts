import type { ContestRun, ContestTimeline, TimelineProblem, TimelineSubmission } from "@icpc-trainer/api";
import { summarizeSolveTimes } from "@icpc-trainer/shared";
import type { CodeforcesStandings } from "./codeforces.js";

type Row = CodeforcesStandings["rows"][number];

function result(row: Row, index: number, duration: number) {
  const cell = row.problemResults[index];
  // Only binary ICPC scoring makes the best scoring submission the acceptance.
  if (cell?.type !== "FINAL" || (cell.points !== 0 && cell.points !== 1)) {
    return { solved: null, elapsed: null };
  }
  const time = cell.bestSubmissionTimeSeconds;
  return {
    solved: cell.points === 1,
    elapsed: cell.points === 1 && time !== undefined && Number.isInteger(time) && time >= 0 && time <= duration
      ? time : null
  };
}

function collect(rows: Row[], index: number, duration: number) {
  const times: number[] = [];
  let known = 0, solves = 0;
  for (const row of rows) {
    const cell = result(row, index, duration);
    if (cell.solved !== null) known++;
    if (cell.solved) solves++;
    if (cell.elapsed !== null) times.push(cell.elapsed);
  }
  return { known, solves, times };
}

function countSolved(row: Row, problemCount: number, duration: number): number | null {
  let total = 0;
  for (let i = 0; i < problemCount; i++) {
    const { solved } = result(row, i, duration);
    if (solved === null) return null;
    if (solved) total++;
  }
  return total;
}

export function analyzeStandings(
  standings: CodeforcesStandings, profiles: readonly string[],
  { now = Date.now() / 1000, submissions = [] }: { now?: number; submissions?: readonly TimelineSubmission[] } = {}
): ContestTimeline {
  const { contest, rows, problems } = standings;
  if (contest.type !== "ICPC") return { state: "unsupported" };
  if (contest.phase !== "FINISHED" || contest.frozen !== false) return { state: "unfinished" };
  const duration = contest.durationSeconds;
  if (!duration || !Number.isSafeInteger(duration) || duration < 1) return { state: "unavailable" };

  const mine = new Map(profiles.map(handle => [handle.toLowerCase(), handle]));
  type Entry = { row: Row; members: string[]; virtual: boolean; profile?: string; start: number };
  const entries = new Map<string, Entry>();
  let practice = false;
  for (const row of rows) {
    const party = row.party;
    const members = party.members?.map(m => m.handle.toLowerCase()).sort();
    if (!members?.length || party.ghost || members.some(handle => !handle)) continue;
    const profile = members.map(handle => mine.get(handle)).find(Boolean);
    if (profile && party.participantType === "PRACTICE") practice = true;
    const virtual = party.participantType === "VIRTUAL";
    if (!virtual && party.participantType !== "CONTESTANT") continue;
    const start = (virtual ? party.startTimeSeconds : contest.startTimeSeconds ?? party.startTimeSeconds) ?? 0;
    if (virtual && (!Number.isSafeInteger(start) || start <= 0 || start + duration > now)) continue;
    // One result per roster and mode, even if the standings contain repeat attempts.
    const key = JSON.stringify([virtual, members]);
    const previous = entries.get(key);
    if (!previous || previous.start > start) entries.set(key, { row, members, virtual, profile, start });
  }

  const field = [...entries.values()];
  const runs: ContestRun[] = [];
  for (const own of field) {
    if (!own.profile) continue;
    const size = own.members.length;
    const peers = field.filter(p => !p.profile && p.virtual === own.virtual
      && !p.members.some(handle => own.members.includes(handle))).map(p => p.row);
    // A missing result prevents an exact total, but known cells still count in All teams.
    const groups = Map.groupBy(peers, row => countSolved(row, problems.length, duration));
    const bySolved: ContestRun["bySolved"] = [];
    for (const [total, group] of groups) {
      if (total === null) continue;
      bySolved.push({
        total, peers: group.length,
        stats: Object.fromEntries(problems.map(({ index }, i) => {
          const { solves, times } = collect(group, i, duration);
          // Sort each problem independently so entries cannot be linked by row order.
          return [index, { solves, times: times.sort((a, b) => a - b) }];
        }))
      });
    }
    bySolved.sort((a, b) => a.total - b.total);
    // A team submission can be synced through more than one linked profile.
    const attemptsByProblem = new Map<string, NonNullable<TimelineProblem["attempts"]>>();
    const seen = new Set<string>();
    if (Number.isSafeInteger(own.start) && own.start > 0) {
      for (const submission of submissions) {
        if (!own.members.includes(submission.handle.toLowerCase()) || seen.has(submission.id)) continue;
        const elapsed = submission.submittedAt.getTime() / 1000 - own.start;
        if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= duration) continue;
        seen.add(submission.id);
        const attempts = attemptsByProblem.get(submission.problemId) ?? [];
        attempts.push({ elapsed, verdict: submission.verdict });
        attemptsByProblem.set(submission.problemId, attempts);
      }
    }
    const timeline = problems.map(({ index, name }, i): TimelineProblem => {
      const { known, solves, times } = collect(peers, i, duration);
      const ownResult = result(own.row, i, duration);
      const attempts = (attemptsByProblem.get(`${contest.id}${index}`) ?? [])
        .filter(a => a.verdict !== "AC" || ownResult.solved === true)
        .sort((a, b) => a.elapsed - b.elapsed);
      // Standings are authoritative even when the local sync is incomplete.
      const elapsed = ownResult.elapsed ?? attempts.find(a => a.verdict === "AC")?.elapsed ?? null;
      return { index, name, solved: ownResult.solved, elapsed, attempts, known, solves, ...summarizeSolveTimes(times) };
    });
    timeline.sort((a, b) => (a.elapsed ?? Infinity) - (b.elapsed ?? Infinity));
    runs.push({ profile: own.profile, size, virtual: own.virtual, peers: peers.length, problems: timeline, bySolved });
  }
  if (!runs.length) return { state: practice ? "practice" : "unmatched" };
  return { state: "ready", duration, runs: runs.sort((a,b) => b.size - a.size) };
}
