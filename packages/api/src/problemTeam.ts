import { schema, type DatabaseService } from "@icpc-trainer/db";
import { USER_TYPES } from "@icpc-trainer/shared";
import { and, eq, isNull, sql } from "drizzle-orm";

import { accessibleProblem } from "./problemMetadata.js";
import { decodeProgress, rebuildProblemProgress } from "./problemProgress.js";

const { appUserJudgeUsers: roster, users, problems, problemProgress } = schema;

// Only send attempted problems. A null timestamp means no accepted submission.
export async function problemTeam(database: DatabaseService, owner: number) {
  const { db } = database;
  const [handles, catalog] = await db.batch([
    db.select({ id: users.id, handle: users.username, judge: users.judge, progress: problemProgress })
      .from(roster).innerJoin(users, eq(users.id, roster.userId))
      .leftJoin(problemProgress, eq(problemProgress.userId, roster.userId))
      .where(and(eq(roster.appUserId, owner), eq(roster.role, USER_TYPES.Profile)))
      .orderBy(users.username, users.judge),
    db.select({ ids: sql<string>`json_group_array(${problems.id})` }).from(problems)
      .where(and(isNull(problems.appUserId), accessibleProblem(database, owner)))
  ]);
  const accessible = new Set<number>(JSON.parse(catalog[0]!.ids));
  const rows = handles.map(({ progress, ...member }) => ({ member, attempts: progress && decodeProgress(progress) }));
  const repaired = await rebuildProblemProgress(database, rows.filter(r => !r.attempts).map(r => r.member.id));
  const members = rows.map(({ member, attempts }) => {
    const submissions: [problemId: number, firstSolvedAt: number | null][] = [];
    for (const [id, , accepted] of attempts ?? repaired.get(member.id)!) {
      if (accessible.has(id)) submissions.push([id, accepted]);
    }
    return { ...member, submissions };
  });
  return { members };
}
