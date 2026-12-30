import { Effect } from "effect";
import { setTimeout as delay } from "node:timers/promises";
import {
  requestCodeforcesPublic, requestCodeforcesWithAuth, type CodeforcesAuth, type CodeforcesStandings
} from "../codeforces.js";
import type { Snapshot } from "./store.js";

export function normalizeCodeforces(
  source: "gym" | "regular", { contest, problems, rows }: CodeforcesStandings, now = Date.now() / 1000
): Snapshot {
  const { startTimeSeconds: startedAt, durationSeconds: duration } = contest;
  if (contest.phase !== "FINISHED" || contest.frozen !== false || !startedAt || !duration ||
      startedAt + duration > now || !problems.length) throw Error("Incomplete contest");
  const entries = new Map<string, Snapshot["entries"][number]>();
  const officials = new Set<string>();
  for (const { party, problemResults, rank, penalty, points } of rows) {
    if (party.ghost || !["CONTESTANT", "VIRTUAL"].includes(party.participantType ?? "")) continue;
    const virtual = party.participantType === "VIRTUAL";
    const start = virtual ? party.startTimeSeconds : startedAt;
    if (!start || !Number.isSafeInteger(start) || start < startedAt || start + duration > now) continue;
    if (!party.members?.length || problemResults.length !== problems.length ||
      problemResults.some(p => p.type !== "FINAL" || !Number.isFinite(p.points))) {
      throw Error("Incomplete Codeforces row");
    }
    if (!problemResults.some(p => p.points! > 0 || (p.rejectedAttemptCount ?? 0) > 0)) continue;
    const members = party.members.map(m => m.handle).sort();
    const keys = members.map(h => h.toLowerCase()).sort();
    if (new Set(keys).size !== keys.length) throw Error("Repeated member");
    if (!virtual) {
      for (const key of keys) {
        if (officials.has(key)) throw Error("Overlapping official rosters");
        officials.add(key);
      }
    }
    const key = JSON.stringify([virtual, keys]);
    const prior = entries.get(key);
    if (prior && prior.startedAt <= start) continue;
    const outcomes = problemResults.map(p => {
      if (contest.type !== "ICPC" || (p.points !== 0 && p.points !== 1)) return null;
      if (p.points === 0) return false;
      const t = p.bestSubmissionTimeSeconds;
      return t !== undefined && Number.isSafeInteger(t) && t >= 0 && t <= duration ? t : true;
    });
    entries.set(key, { members, mode: virtual ? "virtual" : "official", startedAt: start,
      points: contest.type === "ICPC" ? null : problemResults.map(p => p.points!),
      rank, score: points, penalty, outcomes });
  }
  return {
    key: "codeforces:" + contest.id, source, startedAt, duration, format: contest.type,
    tasks: problems.map(p => ({ id: `${p.contestId ?? contest.id}${p.index}`, rating: p.rating ?? null })),
    entries: [...entries.values()]
  };
}

export async function fetchCodeforcesField(
  contestId: string, source: "regular" | "gym", auth?: Required<CodeforcesAuth>
): Promise<Snapshot> {
  // Public regular rounds require exactly contestId. Gym pagination uses
  // dedicated operator credentials, never an app user's connection.
  if (source === "regular") {
    const data = await Effect.runPromise(requestCodeforcesPublic<CodeforcesStandings>("contest.standings", { contestId }));
    if (String(data.contest.id) !== contestId) throw Error("Wrong contest");
    const field = normalizeCodeforces(source, data);
    await delay(2100);
    type Change = { contestId: number; handle: string; oldRating: number; newRating: number; ratingUpdateTimeSeconds: number };
    const changes = await Effect.runPromise(requestCodeforcesPublic<Change[]>("contest.ratingChanges", { contestId }).pipe(
      Effect.catchIf(e => /rating changes are unavailable for this contest/i.test(e.comment ?? ""), () => Effect.succeed([] as Change[]))
    ));
    const byHandle = new Map(changes.map(c => [c.handle.toLowerCase(), c]));
    for (const row of field.entries) {
      if (row.mode !== "official" || row.members.length !== 1) continue;
      const change = byHandle.get(row.members[0]!.toLowerCase());
      if (!change) continue;
      if (String(change.contestId) !== contestId ||
          ![change.oldRating, change.newRating, change.ratingUpdateTimeSeconds].every(Number.isSafeInteger) ||
          change.ratingUpdateTimeSeconds < field.startedAt + field.duration) throw Error("Invalid rating change");
      row.officialChange = { before: change.oldRating, after: change.newRating, published: change.ratingUpdateTimeSeconds };
    }
    return field;
  }
  if (!auth?.apiKey || !auth.apiSecret) throw Error("Missing Gym credentials");
  const count = 5000;
  const rows: CodeforcesStandings["rows"][number][] = [];
  let metadata: string | undefined;
  const seen = new Set<string>();
  for (;;) {
    const page = await Effect.runPromise(requestCodeforcesWithAuth<CodeforcesStandings>(
      "contest.standings", { contestId, from: rows.length + 1, count, showUnofficial: true }, auth
    ));
    const current = JSON.stringify([page.contest.id, page.contest.phase, page.contest.frozen,
      page.contest.startTimeSeconds, page.contest.durationSeconds, page.contest.type, page.problems]);
    if (String(page.contest.id) !== contestId || (metadata && current !== metadata)) throw Error("Standings changed");
    metadata = current;
    for (const row of page.rows) rows.push(row);
    if (page.rows.length < count) return normalizeCodeforces(source, { ...page, rows });
    const boundary = JSON.stringify(page.rows[0]?.party);
    if (seen.has(boundary)) throw Error("Repeated standings page");
    seen.add(boundary);
    await delay(2100);
  }
}
