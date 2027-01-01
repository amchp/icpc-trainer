import type { ContestTimeline, TimelineSubmission } from "@icpc-trainer/api";
import { z } from "zod";
import { buildTimeline, type TimelineEntry } from "./contestTimeline.js";

// QOJ embeds these fields as JSON literals. Never execute page scripts.
function literal(html: string, key: string): unknown {
  const raw = new RegExp(`^\\s*${key}=(.+);\\s*$`, "m").exec(html)?.[1];
  if (!raw) return undefined;
  try { return JSON.parse(raw); } catch { return undefined; }
}

const row = z.tuple([z.number(), z.number(), z.tuple([z.string(), z.unknown(), z.number()]).rest(z.unknown())]).rest(z.unknown());
const cell = z.tuple([z.number(), z.number(), z.number(), z.number(), z.number()]).rest(z.unknown());
const label = z.string().regex(/^[A-Z][A-Z0-9]{0,4}$/);
const taskId = z.number().int().positive();

export function analyzeQoj(
  html: string, contestId: string, duration: number,
  profiles: { handle: string; start?: number }[],
  tasks: { id: string; name: string; link: string }[], submissions: TimelineSubmission[],
  now = Date.now() / 1000
): ContestTimeline {
  if (!html.includes("Contest Ended")) return { state: "unfinished" };
  if (literal(html, "contest_type") !== "ICPC" || literal(html, "icpc_partial_scores") !== false)
    return { state: "unsupported" };
  const invalid = { state: "unavailable" } as const;
  if (literal(html, "contest_id") !== Number(contestId) || literal(html, "standings_version") !== 2 ||
      literal(html, "external") !== 0 || !Number.isSafeInteger(duration) || duration <= 0) return invalid;
  const ids = z.array(taskId).nonempty().safeParse(literal(html, "problems")).data;
  const labels = z.array(label).safeParse(literal(html, "problems_id")).data;
  const standings = z.array(z.unknown()).safeParse(literal(html, "standings")).data;
  const score = literal(html, "score");
  if (!ids || !labels || !standings || !score || typeof score !== "object" ||
      ids.length !== labels.length || new Set(ids).size !== ids.length || new Set(labels).size !== ids.length) return invalid;
  const problems = ids.map((id, i) => {
    const index = labels[i]!;
    const task = tasks.find(t => t.id === String(id));
    return { index, id: String(id), name: task?.name.replace(/^[A-Z][A-Z0-9]*\. /, "") || index,
      link: task?.link ?? `https://qoj.ac/contest/${contestId}/problem/${id}` };
  });
  const excluded = new Set<string>();
  for (const key of ["banned_users", "withheld_users", "untrusted_users"]) {
    const users = z.array(z.string()).safeParse(literal(html, key)).data;
    if (!users) return invalid;
    for (const user of users) excluded.add(user.toLowerCase());
  }
  const entries: TimelineEntry[] = [];
  let pending = false;
  for (const value of standings) {
    const parsed = row.safeParse(value).data;
    // QOJ lists official entrants (0) and imported original teams (3)
    // alongside virtual accounts (2). Only a virtual run has a profile clock.
    if (!parsed) continue;
    const [points,,[handle,,mode]] = parsed;
    if (mode !== 0 && mode !== 2 && mode !== 3) continue;
    const member = handle.toLowerCase();
    if (!member || excluded.has(member) || !Object.hasOwn(score, handle)) continue;
    const cells = (score as Record<string, unknown>)[handle];
    if (!cells || typeof cells !== "object") continue;
    const profile = profiles.find(p => p.handle.toLowerCase() === member);
    if (profile && (mode !== 2 || !profile.start)) continue;
    if (profile?.start && profile.start + duration > now) { pending = true; continue; }
    const results: TimelineEntry["results"] = [];
    for (let i = 0; i < problems.length; i++) {
      if (!Object.hasOwn(cells, i)) {
        results.push({ solved: false, elapsed: null });
        continue;
      }
      const item = cell.safeParse((cells as Record<number, unknown>)[i]).data;
      if (!item || item[4] !== 100 || item[0] < 0 || item[0] > 100) break;
      const [raw, seconds] = item;
      const timed = Number.isSafeInteger(seconds) && seconds >= 0 && seconds < duration;
      results.push({ solved: raw > 0, elapsed: raw > 0 && timed ? seconds : null });
    }
    // A starred ICPC acceptance may have a raw score below 100. Only
    // include it if the final binary total confirms every positive cell.
    if (results.length !== problems.length || points !== 100 * results.filter(r => r.solved).length) continue;
    excluded.add(member);
    entries.push({ members: [member], profile: profile?.handle, virtual: mode === 2, start: profile?.start, results });
  }
  if (pending && !entries.some(r => r.profile)) return { state: "unfinished" };
  return buildTimeline(entries, problems, duration, submissions, "qoj");
}
