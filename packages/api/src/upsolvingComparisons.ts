import { schema, type DatabaseService } from "@icpc-trainer/db";
import { MIN_UPSOLVING_TEAMS } from "@icpc-trainer/shared";
import { sql } from "drizzle-orm";
import type { ContestTimeline } from "./contestDetail.js";

const { upsolvingComparisons: cache } = schema;
type Counts = typeof cache.$inferSelect["counts"];

export const profileKey = (ids: number[]) => ids.toSorted((a, b) => a - b).join(",");

export function comparisonCounts(timeline: ContestTimeline): Counts {
  if (timeline.state !== "ready") return [];
  const byProblem = new Map<string, Counts[number]>();
  for (const run of timeline.runs) {
    // Regular Codeforces compares Friends across modes, not a same-mode field.
    if (run.comparison === "friends" || run.problems.some(p => p.solved === null)) continue;
    const total = run.problems.filter(p => p.solved).length;
    const group = run.bySolved.find(g => g.total === total);
    if (!group || group.peers < MIN_UPSOLVING_TEAMS) continue;
    for (const p of run.problems) {
      if (!p.judgeId || p.solved !== false || !p.attempts?.length) continue;
      const timed = group.stats[p.index]?.times.length;
      if (timed === undefined) continue;
      // Multiple Profiles may cover one team. Use the largest sample once.
      const previous = byProblem.get(p.judgeId);
      if (!previous || previous.teams < group.peers) {
        byProblem.set(p.judgeId, { judgeId: p.judgeId, total, teams: group.peers, timed });
      }
    }
  }
  return [...byProblem.values()].sort((a, b) => a.judgeId.localeCompare(b.judgeId));
}

export async function cacheComparisons({ db }: DatabaseService, appUserId: number, contestId: number,
  ids: number[], timeline: ContestTimeline, checkedAt: number) {
  const profiles = profileKey(ids);
  const counts = comparisonCounts(timeline);
  const unavailable = timeline.state === "unavailable" || timeline.state === "totals";
  // A transient judge failure should not erase the last successful comparison.
  await db.insert(cache).values({ appUserId, contestId, profiles, counts, checkedAt })
    .onConflictDoUpdate({
      target: [cache.appUserId, cache.contestId],
      set: unavailable ? { checkedAt } : { profiles, counts, checkedAt },
      setWhere: sql`${cache.checkedAt} <= ${checkedAt}`
    });
}
