import { schema, type DatabaseService } from "@icpc-trainer/db";
import { eq, lt } from "drizzle-orm";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import type { ServerConfig } from "./config.js";

const { leetcodeCatalog } = schema;
type Entry = (typeof leetcodeCatalog.$inferSelect)["entries"][number];
type Credentials = NonNullable<ServerConfig["clist"]>;
const pageSize = 100;
const week = 7 * 24 * 60 * 60 * 1000;

// Zod strips every other field, including account-specific flags, notes and favorites.
const item = z.object({
  id: z.number().int().positive(),
  resource: z.literal("leetcode.com"),
  name: z.string().trim().min(1).max(500),
  slug: z.string().max(250).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  system_solved: z.boolean().nullable().optional(),
  archive_url: z.string().nullable(),
  rating: z.number().int().nullable(),
  n_accepted: z.number().int().nullish(),
  n_total: z.number().int().nullish()
}).refine(p => !p.archive_url || p.archive_url === `https://leetcode.com/problems/${p.slug}/`
  || p.archive_url === `https://leetcode.com/problems/${p.slug}`);
const pageSchema = z.object({
  meta: z.object({
    limit: z.number().int().positive().max(pageSize),
    offset: z.number().int().nonnegative(),
    total_count: z.number().int().nonnegative().optional().nullable()
  }),
  objects: z.array(item).max(pageSize)
});

export class CatalogError extends Error {}

class RejectedKey extends CatalogError {}

async function readPage(credentials: Credentials, offset: number, solvedOnly: boolean) {
  const url = new URL("https://clist.by/api/v4/problem/");
  url.search = new URLSearchParams({
    resource: "leetcode.com", format: "json", order_by: "-id",
    limit: String(pageSize), offset: String(offset),
    ...(solvedOnly ? { system_solved: "true" } : {}),
    ...(solvedOnly || offset === 0 ? { total_count: "true" } : {})
  }).toString();
  const response = await fetch(url, {
    headers: { Authorization: `ApiKey ${credentials.username}:${credentials.apiKey}` },
    redirect: "error", signal: AbortSignal.timeout(30_000)
  });
  if (response.status === 401) throw new RejectedKey("CLIST returned HTTP 401.");
  if (!response.ok) throw new CatalogError(`CLIST returned HTTP ${response.status}.`);
  const parsed = pageSchema.safeParse(await response.json());
  if (!parsed.success || parsed.data.meta.offset !== offset) {
    throw new CatalogError("Unexpected CLIST problem page.");
  }
  const { meta, objects } = parsed.data;
  if (objects.length > meta.limit) throw new CatalogError("Unexpected CLIST page size.");
  if (solvedOnly && objects.some(p => p.system_solved !== true)) throw new CatalogError("Unexpected CLIST solve flags.");
  return parsed.data;
}

async function readProblems(credentials: Credentials, solvedOnly: boolean, previous?: Entry[]) {
  const known = new Map(previous?.map(p => [p.id, p]));
  const fresh = new Map<number, Entry>();
  let total = 0;
  let lastId = Infinity;
  let full = false;
  let nextRequest = Date.now();
  for (let offset = 0; ; ) {
    // The standard CLIST allowance is ten requests per minute. Never retry a throttled page here.
    const remaining = nextRequest - Date.now();
    if (remaining > 0) await delay(remaining);
    nextRequest = Date.now() + 6100;
    const { meta, objects } = await readPage(credentials, offset, solvedOnly);
    if (!offset) {
      if (meta.total_count == null || (!solvedOnly && !meta.total_count)) throw new CatalogError("Missing CLIST catalog size.");
      total = meta.total_count;
    }
    if (meta.total_count != null && meta.total_count !== total) throw new CatalogError("CLIST catalog size changed.");
    for (const { id, name, rating, slug, n_accepted: accepted, n_total: totalParticipants } of objects) {
      if (id >= lastId) throw new CatalogError("Unstable CLIST page order.");
      lastId = id;
      // CLIST counts contest participants here, not all LeetCode submissions.
      const contestStats = accepted != null && totalParticipants != null &&
        accepted >= 0 && totalParticipants > 0 && accepted <= totalParticipants
        ? { accepted, total: totalParticipants } : null;
      fresh.set(id, { id, slug, name, rating: rating && rating > 0 ? rating : null, contestStats });
    }
    offset += objects.length;
    if (offset === total) {
      full = true;
      break;
    }
    if (objects.length !== meta.limit || offset > total) throw new CatalogError("Incomplete CLIST catalog.");
    // On daily runs overlap existing rows. A changed count that cannot be explained
    // by the new IDs requires a full scan (e.g. a late addition or a removal).
    if (previous && known.has(lastId)) {
      const additions = [...fresh.keys()].filter(id => !known.has(id)).length;
      if (known.size + additions === total) break;
    }
  }
  const scanned = fresh.size;
  if (!full) for (const [id, entry] of known) if (!fresh.has(id)) fresh.set(id, entry);
  const entries = [...fresh.values()].sort((a, b) => b.id - a.id);
  if (new Set(entries.map(p => p.slug)).size !== total) throw new CatalogError("Ambiguous CLIST catalog.");
  return { entries, full, scanned };
}

// A personal key must never populate the shared catalog or supply another user's progress.
export async function fetchClistSolves(credentials: Credentials, offset?: number) {
  const identity = ({ id, slug }: Entry) => ({ id, slug });
  try {
    // Only initial connection walks the entire history. Subsequent checks have a hard
    // budget of one HTTP request, even when the saved prefix needs another page.
    if (offset === undefined) {
      const { entries } = await readProblems(credentials, true);
      return { solves: entries.map(identity), total: entries.length };
    }
    const { meta, objects } = await readPage(credentials, offset, true);
    const total = meta.total_count;
    if (total == null || (objects.length > 0 && offset + objects.length > total) ||
        (offset + objects.length < total && objects.length !== meta.limit)) {
      throw new CatalogError("Incomplete CLIST solve page.");
    }
    return { solves: objects.map(identity), total };
  } catch (error) {
    if (error instanceof RejectedKey) return null;
    throw error;
  }
}

async function refresh({ db }: DatabaseService, credentials: Credentials) {
  const started = Date.now();
  const previous = await db.select().from(leetcodeCatalog).where(eq(leetcodeCatalog.id, 1)).get();
  // Upgrade rating-only snapshots once, including problems outside the daily overlap.
  const reconcile = !previous || started - previous.reconciledAt >= week ||
    previous.entries.some(entry => entry.contestStats === undefined);
  const { entries, full, scanned } = await readProblems(credentials, false, reconcile ? undefined : previous.entries);
  // Publish after verification, never while paging. An older run cannot replace a newer snapshot.
  const snapshot = { entries, checkedAt: started, reconciledAt: full ? started : previous!.reconciledAt };
  await db.insert(leetcodeCatalog).values({ id: 1, ...snapshot }).onConflictDoUpdate({
    target: leetcodeCatalog.id, set: snapshot, setWhere: lt(leetcodeCatalog.checkedAt, started)
  }).run();
  return { count: entries.length, scanned, full };
}

const active = new WeakMap<DatabaseService, ReturnType<typeof refresh>>();
export function syncLeetcodeCatalog(database: DatabaseService, credentials: Credentials) {
  const running = active.get(database);
  if (running) return running;
  const job = refresh(database, credentials).finally(() => active.delete(database));
  active.set(database, job);
  return job;
}
