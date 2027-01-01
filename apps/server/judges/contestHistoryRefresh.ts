import { chunks } from "@icpc-trainer/db";
import type { Client } from "@libsql/client";
import { Effect } from "effect";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { requestCodeforcesPublic, type CodeforcesSubmission } from "./codeforces.js";

// Scope includes Friends only where their attempts contribute to a Profile's review.
const eligible = `exists (
  select 1 from app_user_judge_users r join app_user_judge_users profile
    on profile.app_user_id = r.app_user_id and profile.role = 'profile'
  join user_contest_states st on st.user_id = profile.user_id and st.contest_id = c.id and st.simulated = 1
  where r.user_id = s.user_id and (r.role = 'friend' or profile.user_id = r.user_id)
)`;
const match = `s.judge = 'codeforces' and p.judge = s.judge and c.judge = s.judge
  and cast(c.judge_id as integer) between 1 and 99999 and p.app_user_id is null
  and (h.user_id is null or (h.is_pending = 0 and h.virtual_start_seconds is null and h.is_practice = 0
    and h.judge_contest_id = c.judge_id and h.judge_problem_id = p.judge_id and h.submitted_at = s.submitted_at))
  and ${eligible}`;
const joins = `join problems p on p.id = s.problem_id join contests c on c.id = p.contest_id
  left join judge_submission_history h on h.user_id = s.user_id and h.judge_id = s.judge_id`;

export const candidatesSql = `select s.id, s.user_id, s.judge_id, s.submitted_at, c.judge_id contest, p.judge_id problem,
  u.username from users u join submissions s on s.user_id = u.id ${joins}
  left join contest_submission_modes m on m.submission_id = s.id
  where u.judge = 'codeforces' and u.id > ? and (m.checked_at is null or m.checked_at < ?) and ${match}
  order by u.id, s.id`;

const candidate = z.object({
  id: z.int().positive(), user_id: z.int().positive(), judge_id: z.string(), submitted_at: z.int(),
  contest: z.string(), problem: z.string(), username: z.string()
});
type Candidate = z.infer<typeof candidate>;

export function verifiedMode(row: Candidate, entry: CodeforcesSubmission) {
  const party = entry.author;
  const mode = party?.participantType;
  if (!party || party.ghost || !party.members?.some(m => m.handle.toLowerCase() === row.username.toLowerCase())
    || !entry.verdict || entry.verdict === "TESTING" || row.judge_id !== String(entry.id)
    || row.contest !== String(entry.contestId) || row.problem !== `${entry.contestId}${entry.problem?.index}`
    || row.submitted_at !== entry.creationTimeSeconds * 1000
    || (mode !== "CONTESTANT" && mode !== "VIRTUAL" && mode !== "PRACTICE" && mode !== "OUT_OF_COMPETITION")) return;
  const start = mode === "VIRTUAL" ? party.startTimeSeconds : null;
  const team = mode === "VIRTUAL" ? party.teamId ?? null : null;
  if (mode === "VIRTUAL" && (!start || !Number.isSafeInteger(start) || start > entry.creationTimeSeconds || start < 1)) return;
  if (team !== null && (!Number.isSafeInteger(team) || team < 1)) return;
  return { ...row, mode, start, team };
}

// Recheck identity, ownership and pending status in the write itself. Never
// overwrite a different mode or a newer refresh, even if the judge disagrees.
export const saveModesSql = `insert into contest_submission_modes
  (submission_id, mode, virtual_start_seconds, virtual_team_id, checked_at)
  select s.id, j.value ->> '$.mode', j.value ->> '$.start', j.value ->> '$.team', ?
  from json_each(?) j cross join submissions s on s.id = j.value ->> '$.id'
  cross join users u on u.id = s.user_id ${joins}
  where s.user_id = j.value ->> '$.user_id' and u.judge = s.judge and u.username = j.value ->> '$.username'
    and s.judge_id = j.value ->> '$.judge_id' and s.submitted_at = j.value ->> '$.submitted_at'
    and c.judge_id = j.value ->> '$.contest' and p.judge_id = j.value ->> '$.problem' and ${match}
  on conflict(submission_id) do update set checked_at = excluded.checked_at
    where checked_at < excluded.checked_at and mode = excluded.mode
      and virtual_start_seconds is excluded.virtual_start_seconds and virtual_team_id is excluded.virtual_team_id`;

export async function refreshModes(db: Client, options: { after: number; limit: number; apply: boolean }) {
  const checkedAt = Date.now();
  const result = await db.execute({ sql: candidatesSql, args: [options.after, checkedAt - 30 * 86400000] });
  const groups = Map.groupBy(z.array(candidate).parse(result.rows), r => r.user_id);
  let requests = 0, matched = 0, virtual = 0, saved = 0, unmatched = 0, after = options.after;
  for (const [user, rows] of groups) {
    const pending = new Map(rows.map(row => [row.judge_id, row]));
    const verified = [];
    const handle = rows[0]!.username;
    let complete = false;
    let lastId = Infinity;
    for (let from = 1; requests < options.limit; from += 1000) {
      if (requests > 0) await delay(2100);
      requests++;
      const response = await Effect.runPromise(Effect.either(
        requestCodeforcesPublic<CodeforcesSubmission[]>("user.status", { handle, from, count: 1000 })
      ));
      if (response._tag === "Left") {
        // A renamed or deleted handle must not block independent profiles.
        // Stop the entire run on throttling, outages or ambiguous errors.
        if (from === 1 && /HTTP 400:.*(?:not found|does not exist)/i.test(response.left.comment ?? "")) {
          console.warn("Codeforces handle unavailable. Existing data retained.");
          complete = true;
          break;
        }
        throw Error("Codeforces history unavailable");
      }
      const page = response.right;
      if (!Array.isArray(page)) throw Error("Unexpected response");
      const oldestId = page.at(-1)?.id;
      if (oldestId !== undefined) {
        if (!Number.isSafeInteger(oldestId) || oldestId >= lastId) throw Error("Invalid Codeforces pagination");
        lastId = oldestId;
      }
      for (const submission of page) {
        const row = pending.get(String(submission.id));
        if (!row) continue;
        const value = verifiedMode(row, submission);
        if (value) {
          pending.delete(row.judge_id);
          verified.push(value);
        }
      }
      if (page.length < 1000 || !pending.size) { complete = true; break; }
    }
    if (!complete) break;
    unmatched += pending.size;
    matched += verified.length;
    virtual += verified.filter(row => row.mode === "VIRTUAL").length;
    if (options.apply && verified.length) {
      const writes = chunks(verified, 200).map(batch => ({
        sql: saveModesSql, args: [checkedAt, JSON.stringify(batch)]
      }));
      for (const write of await db.batch(writes, "write")) saved += write.rowsAffected;
    }
    after = user;
    console.log({ after, requests, matched, virtual, saved, unmatchedForHandle: pending.size });
  }
  return { candidates: result.rows.length, requests, matched, virtual, saved, unmatched, after,
    remaining: result.rows.length - matched - unmatched };
}
