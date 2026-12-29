// One-off maintenance. Build the server first. No judge requests or automatic migrations.
import { createClient } from "@libsql/client";
import { readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import {
  estimateProblemRating, estimateTrainingRating, trainingRatingSource
} from "../dist/judges/sync/problemRating.js";

const [action = "preview", file] = process.argv.slice(2);
const url = process.env.ICPC_TRAINER_DATABASE_URL;
if (!url || !["preview", "prepare", "apply", "rollback"].includes(action) || (action !== "preview" && !file)) {
  throw new Error("Set ICPC_TRAINER_DATABASE_URL and use preview or prepare|apply|rollback <plan.json>.");
}
const client = createClient({ url, authToken: process.env.ICPC_TRAINER_DATABASE_AUTH_TOKEN });

async function readPlan(db) {
  const { rows } = await db.execute(`
    SELECT p.id, p.judge, p.judge_id, p.rating, p.solves, c.id AS contest, c.link, c.participants, c.stars,
           max(p.solves) OVER (PARTITION BY c.id) AS most
    FROM problems p JOIN contests c ON p.contest_id = c.id AND p.judge = c.judge
    WHERE c.stars IN (3, 4) AND (p.judge = 'qoj' OR
      (p.judge = 'codeforces' AND c.judge_id BETWEEN '100000' AND '200000' AND length(c.judge_id) = 6
        AND c.link LIKE 'https://codeforces.com/gym/%' AND p.link LIKE 'https://codeforces.com/gym/%'))
    ORDER BY p.id`);
  const plan = [];
  let unmatched = 0;
  for (const row of rows) {
    const source = trainingRatingSource(row.judge, row.link);
    if (!source) continue;
    const input = { stars: row.stars, participants: row.participants, solves: row.solves, maxSolvesInContest: row.most };
    const before = estimateProblemRating(input);
    const after = estimateTrainingRating(input, source);
    if (row.rating === after) continue;
    // Leave unexpected values alone, including any independently supplied ratings.
    if (row.rating !== before) {
      unmatched++;
      continue;
    }
    plan.push({ id: row.id, source, key: row.judge_id, contest: row.contest, stars: row.stars,
      participants: row.participants, solves: row.solves, before, after });
  }
  return { plan, unmatched, scanned: rows.length };
}

function report({ plan, unmatched, scanned }) {
  const groups = {};
  for (const row of plan) {
    const key = row.source + row.stars;
    groups[key] = (groups[key] ?? 0) + 1;
  }
  console.log({ scanned, unmatched, pending: plan.length, groups });
}

async function writePlan(plan, rollback) {
  if (!plan.length) throw new Error("Empty plan.");
  const tx = await client.transaction("write");
  try {
    // The write transaction holds the writer lock across validation and all updates.
    const state = await readPlan(tx);
    if (!rollback && !isDeepStrictEqual(state.plan, plan)) throw new Error("Stale plan. Prepare again.");
    // Validate rollback against live inputs too. Never restore over edits or a refetched set.
    const changes = plan.map(row => [row.id, rollback ? row.after : row.before, rollback ? row.before : row.after,
      row.contest, row.key, row.solves, row.participants, row.stars, row.source]);
    const result = await tx.execute({
      sql: `UPDATE problems AS p SET rating = json_extract(j.value, '$[2]')
        FROM json_each(?) AS j JOIN contests AS c ON c.id = json_extract(j.value, '$[3]')
        WHERE p.id = json_extract(j.value, '$[0]') AND p.rating = json_extract(j.value, '$[1]')
          AND p.contest_id = c.id AND p.judge = c.judge AND p.judge_id = json_extract(j.value, '$[4]')
          AND p.solves = json_extract(j.value, '$[5]') AND c.participants = json_extract(j.value, '$[6]')
          AND c.stars = json_extract(j.value, '$[7]') AND c.stars IN (3,4)
          AND ((c.judge = 'qoj' AND json_extract(j.value, '$[8]') = 'qoj') OR
            (c.judge = 'codeforces' AND json_extract(j.value, '$[8]') = 'gym'
             AND c.link LIKE 'https://codeforces.com/gym/%' AND p.link LIKE 'https://codeforces.com/gym/%'))`,
      args: [JSON.stringify(changes)]
    });
    if (result.rowsAffected !== plan.length) throw new Error("Stale or incomplete update.");
    const check = await readPlan(tx);
    if (rollback ? !isDeepStrictEqual(check.plan, plan) : check.plan.length || check.unmatched !== state.unmatched) {
      throw new Error("Verification failed.");
    }
    await tx.commit();
    console.log({ action, updated: result.rowsAffected });
  } finally {
    if (!tx.closed) await tx.rollback();
  }
}

try {
  if (action === "preview" || action === "prepare") {
    const state = await readPlan(client);
    report(state);
    if (action === "prepare") {
      writeFileSync(file, JSON.stringify(state.plan) + "\n", { mode: 0o600, flag: "wx" });
    }
  } else {
    await writePlan(JSON.parse(readFileSync(file, "utf8")), action === "rollback");
  }
} finally {
  client.close();
}
