import { DatabaseLive, DatabaseServiceTag, schema, type DatabaseService } from "@icpc-trainer/db";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fetchCodeforcesField } from "../judges/standings/codeforces.js";
import { cupStages, fetchCup } from "../judges/standings/cup.js";
import { replay } from "../judges/standings/replay.js";
import { saveField, type Snapshot } from "../judges/standings/store.js";

const { values } = parseArgs({ options: {
  file: { type: "string", default: ".local/standings.sqlite" },
  source: { type: "string", default: "cup" },
  sample: { type: "boolean" },
  replay: { type: "boolean" },
  trial: { type: "boolean" },
  adaptive: { type: "boolean" },
  "save-ratings": { type: "boolean" },
  details: { type: "boolean" },
  refresh: { type: "boolean" },
  after: { type: "string" },
  limit: { type: "string", default: "30" }
} });
const limit = Number(values.limit);
if (!Number.isSafeInteger(limit) || limit <= 0) throw Error("Expected a positive limit");
if (/[:?#]/.test(values.file)) throw Error("Use a local SQLite path");

if (values.sample && values.source !== "cup") throw Error("The sample uses the Cup archive");
if (values.trial && values.adaptive) throw Error("Choose one replay model");
if ((values.details || values.trial || values.adaptive || values["save-ratings"]) && !values.replay) {
  throw Error("Use --details, --trial, --adaptive or --save-ratings with --replay");
}
if (values["save-ratings"] && values.source === "regular") throw Error("Regular rounds only supply seeds");
if (!values.replay && values.source === "gym" && (!process.env.STANDINGS_CF_KEY || !process.env.STANDINGS_CF_SECRET)) {
  throw Error("Set STANDINGS_CF_KEY and STANDINGS_CF_SECRET for Gym sync");
}

async function run(database: DatabaseService) {
  const source = values.source;
  if (source !== "cup" && source !== "gym" && source !== "regular") throw Error("Unknown source");
  if (values.replay) {
    const model = values.adaptive ? "adaptive" : values.trial ? "trial" : "baseline";
    const report = await replay(database, source, model, values["save-ratings"]);
    console.log(JSON.stringify(values.details ? report : report.summary, null, 2));
    return;
  }
  const catalog = await database.db.selectDistinct({
    judge: schema.contests.judge, judgeId: schema.contests.judgeId, link: schema.contests.link
  }).from(schema.contests).innerJoin(schema.problems, eq(schema.problems.contestId, schema.contests.id))
    .orderBy(schema.contests.judgeId);
  const saved = new Set((await database.db.select({ key: schema.contestFields.key }).from(schema.contestFields)).map(r => r.key));
  let attempts = 0;
  let skipping = Boolean(values.after);
  async function sync(key: string, fetchField: () => Promise<Snapshot>) {
    if (skipping) {
      if (key === values.after) skipping = false;
      return;
    }
    if ((!values.refresh && saved.has(key)) || attempts >= limit) return;
    if (attempts++) await delay(2100);
    try {
      const snapshot = await fetchField();
      console.log(key, await saveField(database, snapshot), snapshot.entries.length, "entries");
    } catch {
      console.error(key, "unavailable or inconsistent, previous snapshot retained");
      process.exitCode = 1;
    }
  }
  if (source === "cup") {
    const ids = new Set(catalog.filter(c => c.judge === "qoj").map(c => c.judgeId));
    for (const stage of await cupStages()) {
      if (values.sample || ids.has(stage.id)) await sync("qoj:" + stage.id, () => fetchCup(stage));
    }
  } else {
    const apiKey = process.env.STANDINGS_CF_KEY;
    const apiSecret = process.env.STANDINGS_CF_SECRET;
    const auth = apiKey && apiSecret ? { apiKey, apiSecret } : undefined;
    for (const contest of catalog) {
      if (contest.judge !== "codeforces" || !/^\d+$/.test(contest.judgeId)) continue;
      const prefix = source === "gym" ? "gym" : "contest";
      if (!contest.link.startsWith("https://codeforces.com/" + prefix + "/")) continue;
      await sync("codeforces:" + contest.judgeId, () => fetchCodeforcesField(contest.judgeId, source, auth));
    }
  }
  if (skipping) throw Error("Unknown cursor");
  console.log(attempts, "contests requested");
}

Effect.runPromise(Effect.gen(function* () {
  const db = yield* DatabaseServiceTag;
  if (values.replay && !values["save-ratings"]) yield* db.healthCheck;
  else yield* db.migrate;
  yield* Effect.promise(() => run(db));
}).pipe(Effect.provide(DatabaseLive({ url: "file:" + resolve(values.file) })), Effect.scoped))
  .catch(() => { console.error("Check local database, source and archive availability"); process.exitCode = 1; });
