import type { ContestRun, ContestTimeline, TimelineProblem, TimelineSubmission } from "@icpc-trainer/api";
import { summarizeSolveTimes } from "@icpc-trainer/shared";
import type { CodeforcesStandings } from "./codeforces.js";

type Row = CodeforcesStandings["rows"][number];
type Outcome = { solved: boolean | null; elapsed: number | null };
export interface TimelineEntry {
  members: string[];
  profile?: string;
  start?: number;
  virtual: boolean;
  results: Outcome[];
}
type Task = { index: string; name: string; id: string; link?: string };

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

function collect(rows: TimelineEntry[], index: number) {
  const times: number[] = [];
  let known = 0, solves = 0;
  for (const row of rows) {
    const cell = row.results[index]!;
    if (cell.solved !== null) known++;
    if (cell.solved) solves++;
    if (cell.elapsed !== null) times.push(cell.elapsed);
  }
  return { known, solves, times };
}

function countSolved(row: TimelineEntry): number | null {
  if (row.results.some(r => r.solved === null)) return null;
  return row.results.filter(r => r.solved).length;
}

// A virtual team may appear through several synced handles. Group the same run before
// calculating results, and keep a retry or a practice submission out of its clock.
function regularVirtualRuns(
  submissions: TimelineSubmission[], profiles: Map<string, string>, tasks: Task[], duration: number, now: number
): TimelineEntry[] {
  const valid = submissions.filter(s => {
    const start = s.virtualStartSeconds;
    if (!start || !Number.isSafeInteger(start) || start <= 0 || start + duration > now) return false;
    const elapsed = s.submittedAt.getTime() / 1000 - start;
    return elapsed >= 0 && elapsed < duration && tasks.some(task => task.id === s.problemId);
  });
  const runs = Map.groupBy(valid, s =>
    JSON.stringify([s.virtualStartSeconds, s.virtualTeamId ?? s.handle.toLowerCase()]));
  return [...runs.values()].map(attempts => {
    const start = attempts[0]!.virtualStartSeconds!;
    const members = [...new Set(attempts.map(s => s.handle.toLowerCase()))];
    const solves = new Map<string, number>();
    for (const attempt of attempts) {
      if (attempt.verdict !== "AC") continue;
      const elapsed = attempt.submittedAt.getTime() / 1000 - start;
      solves.set(attempt.problemId, Math.min(solves.get(attempt.problemId) ?? Infinity, elapsed));
    }
    return {
      start, members, virtual: true, profile: members.map(m => profiles.get(m)).find(Boolean),
      results: tasks.map(({ id }) => ({ solved: solves.has(id), elapsed: solves.get(id) ?? null }))
    };
  }).sort((a, b) => a.start - b.start);
}

export function analyzeStandings(
  standings: CodeforcesStandings, profiles: readonly string[],
  { now = Date.now() / 1000, submissions = [], friendSubmissions }: { now?: number; submissions?: readonly TimelineSubmission[]; friendSubmissions?: readonly TimelineSubmission[] } = {}
): ContestTimeline {
  const { contest, rows, problems } = standings;
  if (contest.type !== "ICPC" && !(friendSubmissions && contest.type === "CF")) return { state: "unsupported" };
  if (contest.phase !== "FINISHED" || contest.frozen !== false) return { state: "unfinished" };
  const duration = contest.durationSeconds;
  if (!duration || !Number.isSafeInteger(duration) || duration < 1) return { state: "unavailable" };

  const mine = new Map(profiles.map(handle => [handle.toLowerCase(), handle]));
  // A regular round can contain tens of thousands of unrelated parties.
  // Only profiles and friends with local attempts contribute to this view.
  const all = [...submissions, ...friendSubmissions ?? []];
  const byHandle = Map.groupBy(all, s => s.handle.toLowerCase());
  type Entry = { row: Row; members: string[]; virtual: boolean; profile?: string; start: number };
  const entries = new Map<string, Entry>();
  let practice = false;
  for (const row of rows) {
    const party = row.party;
    const members = party.members?.map(m => m.handle.toLowerCase()).sort();
    if (!members?.length || party.ghost || members.some(handle => !handle)) continue;
    if (friendSubmissions && !members.some(handle => mine.has(handle) || byHandle.has(handle))) continue;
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

  const tasks = problems.map(p => ({ ...p, id: `${contest.id}${p.index}` }));
  const field: TimelineEntry[] = [];
  for (const entry of entries.values()) {
    const { start, row, ...party } = entry;
    if (!friendSubmissions) {
      field.push({ ...party, start, results: tasks.map((_, i) => result(row, i, duration)) });
      continue;
    }
    // Regular rounds expose only official standings. A score can include bonuses
    // or hacks, so use the first actual synced AC for the clock.
    if (party.virtual || !start) continue;
    const times = new Map<string, number>();
    let participated = false;
    for (const member of party.members) {
      for (const attempt of byHandle.get(member) ?? []) {
        if (attempt.virtualStartSeconds != null) continue;
        const time = attempt.submittedAt.getTime() / 1000 - start;
        if (!(time >= 0 && time < duration)) continue;
        participated = true;
        if (attempt.verdict === "AC") times.set(attempt.problemId, Math.min(times.get(attempt.problemId) ?? Infinity, time));
      }
    }
    if (!participated && !party.profile) continue;
    field.push({ ...party, start, results: tasks.map(({ id }, i) => {
      const cell = row.problemResults[i];
      if (cell?.type !== "FINAL" || cell.points === undefined) return { solved: null, elapsed: null };
      return { solved: cell.points > 0, elapsed: cell.points > 0 ? times.get(id) ?? null : null };
    }) });
  }
  if (friendSubmissions) {
    const counted = new Set(field.flatMap(entry => entry.members));
    for (const entry of regularVirtualRuns(all, mine, tasks, duration, now)) {
      // An official appearance takes precedence over a later attempt by the same friend.
      if (entry.profile ? counted.has(entry.profile.toLowerCase()) : entry.members.some(m => counted.has(m))) continue;
      field.push(entry);
      for (const member of entry.members) counted.add(member);
    }
  }
  if (!field.some(e => e.profile)) return { state: practice ? "practice" : "unmatched" };
  return buildTimeline(field, tasks, duration, submissions, friendSubmissions ? "friends" : undefined);
}

function groupBySolves(peers: TimelineEntry[], problems: Task[]) {
  // A missing result prevents an exact total, but known cells still count in All teams.
  const groups = Map.groupBy(peers, countSolved);
  const bySolved: ContestRun["bySolved"] = [];
  for (const [total, group] of groups) {
    if (total === null) continue;
    bySolved.push({
      total, peers: group.length,
      stats: Object.fromEntries(problems.map(({ index }, i) => {
        const { solves, times } = collect(group, i);
        // Sort each problem independently so entries cannot be linked by row order.
        return [index, { solves, times: times.sort((a, b) => a - b) }];
      }))
    });
  }
  bySolved.sort((a, b) => a.total - b.total);
  return bySolved;
}

export function buildTimeline(
  field: TimelineEntry[], problems: Task[], duration: number, submissions: readonly TimelineSubmission[],
  comparison?: ContestRun["comparison"]
): ContestTimeline {
  const runs: ContestRun[] = [];
  const qojOriginal = comparison === "qoj"
    ? groupBySolves(field.filter(p => !p.virtual && !p.profile), problems) : undefined;
  for (const own of field) {
    if (!own.profile) continue;
    const size = own.members.length;
    const peers = field.filter(p => !p.profile && (comparison === "friends" || p.virtual === own.virtual)
      && !p.members.some(handle => own.members.includes(handle)));
    const bySolved = groupBySolves(peers, problems);
    // A team submission can be synced through more than one linked profile.
    const attemptsByProblem = new Map<string, NonNullable<TimelineProblem["attempts"]>>();
    const seen = new Set<string>();
    if (own.start && Number.isSafeInteger(own.start) && own.start > 0) {
      for (const submission of submissions) {
        if (!own.members.includes(submission.handle.toLowerCase()) || seen.has(submission.id)) continue;
        if (comparison === "friends" && (submission.virtualStartSeconds ?? null) !== (own.virtual ? own.start : null)) continue;
        const elapsed = submission.submittedAt.getTime() / 1000 - own.start;
        if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= duration) continue;
        seen.add(submission.id);
        const attempts = attemptsByProblem.get(submission.problemId) ?? [];
        attempts.push({ elapsed, verdict: submission.verdict });
        attemptsByProblem.set(submission.problemId, attempts);
      }
    }
    const timeline = problems.map(({ index, name, id, link }, i): TimelineProblem => {
      const { known, solves, times } = collect(peers, i);
      const ownResult = own.results[i]!;
      const attempts = (attemptsByProblem.get(id) ?? [])
        .filter(a => a.verdict !== "AC" || ownResult.solved === true)
        .sort((a, b) => a.elapsed - b.elapsed);
      // Standings are authoritative even when the local sync is incomplete.
      const elapsed = ownResult.elapsed ?? attempts.find(a => a.verdict === "AC")?.elapsed ?? null;
      return { judgeId: id, index, name, link, solved: ownResult.solved, elapsed, attempts, known, solves, ...summarizeSolveTimes(times) };
    });
    timeline.sort((a, b) => (a.elapsed ?? Infinity) - (b.elapsed ?? Infinity));
    runs.push({ comparison, profile: own.profile, size, virtual: own.virtual, peers: peers.length, problems: timeline, bySolved, qojOriginal });
  }
  if (!runs.length) return { state: "unmatched" };
  return { state: "ready", duration, runs: runs.sort((a,b) => b.size - a.size) };
}
