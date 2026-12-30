import { createHash } from "node:crypto";
import { chunks, schema, type DatabaseService } from "@icpc-trainer/db";
import { JUDGES } from "@icpc-trainer/shared";
import { and, eq, inArray, sql } from "drizzle-orm";

const { contestFields, fieldEntries, users } = schema;
export type Entry = typeof fieldEntries.$inferSelect;
export type Snapshot = Omit<typeof contestFields.$inferSelect, "capturedAt" | "revision"> & {
  entries: (Omit<typeof fieldEntries.$inferInsert, "field" | "roster"> & { members: string[] })[];
};

// All rows are validated before touching the database. A failed or partial
// refresh must leave the previous snapshot usable.
export async function saveField({ db }: DatabaseService, snapshot: Snapshot) {
  const { entries, ...field } = snapshot;
  const judge = field.source === "cup" ? JUDGES.Qoj : JUDGES.Codeforces;
  if (!entries.length || !field.tasks.length || new Set(field.tasks.map(t => t.id)).size !== field.tasks.length ||
    !Number.isSafeInteger(field.startedAt) || field.startedAt <= 0 || !Number.isSafeInteger(field.duration) ||
    field.duration <= 0 || field.startedAt + field.duration > Date.now() / 1000) throw Error("Incomplete contest");
  const handles = new Map<string, string>();
  for (const row of entries) {
    if (!row.members.length || row.outcomes.length !== field.tasks.length ||
      !Number.isSafeInteger(row.rank) || row.rank < 1 || !Number.isFinite(row.score) ||
      !Number.isFinite(row.penalty)) throw Error("Incomplete standings row");
    for (const handle of row.members) {
      if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(handle)) throw Error("Invalid judge handle");
      handles.set(handle.toLowerCase(), handle);
    }
  }
  const revision = createHash("sha256").update(JSON.stringify(snapshot)).digest("hex");
  const current = await db.select().from(contestFields).where(eq(contestFields.key, field.key)).get();
  if (current?.revision === revision) return "unchanged";
  const now = new Date();
  await db.transaction(async tx => {
    const ids = new Map<string, number>();
    for (const names of chunks([...handles.keys()], 400)) {
      await tx.insert(users).values(names.map(name => ({
        judge, username: handles.get(name)!, createdAt: now, updatedAt: now
      }))).onConflictDoNothing();
      const rows = await tx.select({ id: users.id, username: users.username }).from(users)
        .where(and(eq(users.judge, judge), inArray(sql`lower(${users.username})`, names)));
      for (const user of rows) ids.set(user.username.toLowerCase(), user.id);
    }
    if (ids.size !== handles.size) throw Error("Missing judge users");
    // A rejudge or a newly imported earlier event invalidates downstream ratings.
    await tx.delete(schema.standingsRatings).where(eq(schema.standingsRatings.source,
      field.source === "cup" ? "cup" : "gym"));
    await tx.delete(fieldEntries).where(eq(fieldEntries.field, field.key));
    const values = { ...field, revision, capturedAt: now.getTime() };
    await tx.insert(contestFields).values(values).onConflictDoUpdate({ target: contestFields.key, set: values });
    for (const part of chunks(entries, 100)) {
      await tx.insert(fieldEntries).values(part.map(({ members, ...row }) => ({
        ...row, field: field.key, roster: members.map(h => ids.get(h.toLowerCase())!).sort((a, b) => a - b)
      })));
    }
  });
  return current ? "replaced" : "imported";
}
