import { JUDGES } from "@icpc-trainer/shared";
import { chunks, schema, type DatabaseService } from "@icpc-trainer/db";
import { and, asc, eq, sql } from "drizzle-orm";
import { estimateTrainingRating } from "../sync/problemRating.js";
import { bucket, curve, fit, missingRating, seedRating, type Model } from "./fit.js";
import { soloForecast, solvePace, updateCup } from "./adaptive.js";
import { checkGym, summarizeGym } from "./gymCheck.js";
import type { Entry } from "./store.js";

type Field = typeof schema.contestFields.$inferSelect;
type Level = { rating: number; games: number; frozen: number; ended: number; information?: number };
type Reader = Pick<DatabaseService["db"], "select" | "all">;
// Fetch a timeline in one query, limited to people seen in the Gym sample.
// Advance the cursor once per field, never looking up individual profiles.
function memberChanges(db: Reader) {
  return db.all<{ id: number; rating: number; published: number }>(sql`
    with members as (
      select distinct member.value as id
      from field_entries e join contest_fields f on f.key = e.field, json_each(e.roster) member
      where f.source = 'gym' and f.format = 'ICPC'
    )
    select m.id as id, json_extract(e.official_change, '$.after') as rating,
      json_extract(e.official_change, '$.published') as published
    from field_entries e join contest_fields f on f.key = e.field
    join members m on m.id = json_extract(e.roster, '$[0]')
    where f.source = 'regular' and e.mode = 'official' and json_array_length(e.roster) = 1
      and json_extract(e.official_change, '$.published') is not null
    order by published, e.field
  `);
}

// Percentile midranks keep ties together for both the diagnostic and the ranking test.
function ranks(values: number[]) {
  const order = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const result = new Array<number>(order.length);
  for (let lo = 0; lo < order.length;) {
    let hi = lo + 1;
    while (hi < order.length && order[hi]!.v === order[lo]!.v) hi++;
    const percentile = 50 * (lo + hi - 1) / (order.length - 1);
    for (let i = lo; i < hi; i++) result[order[i]!.i] = percentile;
    lo = hi;
  }
  return result;
}

export function rateField(field: Field, rows: Entry[], history: Map<string, Level>, stars: number,
  seeds = new Map<number, number>(), widerOffset = 0, model: Model = "baseline") {
  const { probability, smoothing } = curve(model, field.source, rows[0]?.roster.length ?? 0);
  const adaptiveCup = model === "adaptive" && field.source === "cup";
  const adaptiveSolo = model === "adaptive" && field.source === "gym" && rows[0]?.roster.length === 1;
  const initial = 400 * (stars + 1);
  const fallback = field.source === "gym" ? missingRating(rows, seeds, initial, model) : initial;
  const people = rows.map(row => {
    const key = JSON.stringify([field.source, field.duration, row.roster]);
    const prior = history.get(key);
    if (prior && prior.ended > field.startedAt) return null;
    let seededMembers = 0;
    let seed = initial;
    if (!prior && field.source === "gym") {
      // A known member influences only the first start of this exact roster.
      const slots = row.roster.map(id => {
        const solo = history.get(JSON.stringify(["gym", field.duration, [id]]));
        const rating = seeds.get(id) ?? (solo && solo.games >= 3 && solo.ended <= field.startedAt
          ? solo.rating : undefined);
        if (rating !== undefined) seededMembers++;
        return rating ?? fallback;
      });
      seed = seedRating(slots, model);
    }
    return {
      key, row, seededMembers, prior: prior ?? { rating: seed, games: 0, frozen: seed, ended: 0 },
      solved: 0, expected: 0, variance: 0, pace: 0, quartile: null as number | null
    };
  }).filter(p => p !== null);
  const n = people.length;
  if (n < 30) return;
  const sizes = new Map<number, number>();
  const veterans = people.filter(p => p.prior.games >= 3);
  // History gates calibration and evaluation. Every active party contributes
  // to each complete task, including first-timers who skipped that task.
  for (const { prior } of people) {
    const r = bucket(prior.rating);
    sizes.set(r, (sizes.get(r) ?? 0) + 1);
  }
  const calibrated = veterans.length >= 31 && veterans.length >= n * 0.6;
  // Group returning parties before looking at task outcomes. Newer parties stay unranked.
  const priorRanks = calibrated ? ranks(veterans.map(p => p.prior.rating)) : [];
  priorRanks.forEach((rank, i) => { veterans[i]!.quartile = Math.min(4, 1 + Math.floor(rank / 25)); });
  const tasks = [];
  const loss = { pooled: 0, wider: 0, alignedWider: 0, frozen: 0, evolving: 0 };
  const newTeams = { forecasts: 0, starLoss: 0, memberLoss: 0 };
  let forecasts = 0;
  for (const [j, task] of field.tasks.entries()) {
    if (people.some(p => p.row.outcomes[j] == null)) continue;
    const solved = people.filter(p => p.row.outcomes[j] !== false).length;
    const wider = (total: number, s: number) => estimateTrainingRating({
      stars, participants: total, solves: s, maxSolvesInContest: s
    }, field.source === "cup" ? "qoj" : "gym");
    const estimate = fit(sizes, n, solved, probability, smoothing);
    const predictSolo = adaptiveSolo
      ? soloForecast(sizes, people.filter(p => p.row.outcomes[j] !== false).map(p => bucket(p.prior.rating)))
      : undefined;
    const pace = adaptiveCup ? solvePace(people.map(p => p.row.outcomes[j])) : undefined;
    const reference = wider(n, solved);
    const byStrength = new Map<number | null, { participants: number; solved: number; expected: number }>();
    for (const person of people) {
      const { row, prior } = person;
      const y = Number(row.outcomes[j] !== false);
      const old = wider(n - 1, solved - y);
      const bandRating = bucket(prior.rating);
      const d = calibrated || adaptiveCup ? estimate(bandRating, y) : old;
      const p = predictSolo?.(bandRating, y) ?? probability(prior.rating, d);
      if (pace) {
        person.variance += p * (1 - p);
        person.pace += pace(row.outcomes[j]);
      }
      person.solved += y;
      person.expected += p;
      const error = (q: number) => -Math.log(Math.max(1e-12, y ? q : 1 - q));
      // Compare the two starts against the very same leave-one-out difficulty.
      if (row.roster.length > 1 && person.seededMembers > 0) {
        newTeams.forecasts++;
        newTeams.starLoss += error(probability(initial, d));
        newTeams.memberLoss += error(p);
      }
      if (!calibrated) continue;
      const band = byStrength.get(person.quartile) ?? { participants: 0, solved: 0, expected: 0 };
      band.participants++;
      band.solved += y;
      band.expected += p;
      byStrength.set(person.quartile, band);
      if (prior.games < 3) continue;
      loss.pooled += error((solved - y + 2) / (n - 1 + 4));
      loss.wider += error(probability(prior.rating, old));
      loss.alignedWider += error(probability(prior.rating + widerOffset, old));
      loss.frozen += error(predictSolo?.(bandRating, y, bucket(prior.frozen)) ?? probability(prior.frozen, d));
      loss.evolving += error(p);
      forecasts++;
    }
    tasks.push({ id: task.id, archived: task.rating, reference, solved, participants: n, solveRate: solved / n,
      candidate: calibrated ? Math.round(estimate()) : null,
      byStrength: Array.from(byStrength, ([quartile, stats]) => ({ quartile, ...stats }))
        .sort((a, b) => (a.quartile ?? 5) - (b.quartile ?? 5)) });
  }
  if (!tasks.length) return;
  const actual = calibrated ? ranks(veterans.map(p => p.solved)) : [];
  function rankError(predicted: number[]) {
    return predicted.reduce((sum, rank, i) => sum + Math.abs(rank - actual[i]!), 0) / predicted.length;
  }
  const rank = calibrated ? {
    frozen: rankError(ranks(veterans.map(p => p.prior.frozen))), evolving: rankError(priorRanks)
  } : null;
  const players = people.map(({ key, prior, solved, expected, row, seededMembers, variance, pace }) => {
    const { change, information } = adaptiveCup
      ? updateCup(prior.information, variance, solved - expected, pace)
      : { change: Math.max(-100, Math.min(100, Math.round(32 * (solved - expected)))), information: undefined };
    const rating = prior.rating + change;
    const games = prior.games + 1;
    history.set(key, { games, rating, information, frozen: games === 3 ? rating : prior.frozen,
      ended: field.startedAt + field.duration });
    return { roster: row.roster, games, seededMembers, information, before: prior.rating, solved, expected, rating };
  });
  return { key: field.key, size: rows[0]!.roster.length, tasks, players, forecasts, newTeams, loss, rank, veterans: veterans.length };
}

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = values.toSorted((a, b) => a - b);
  return (sorted[Math.floor(sorted.length / 2)]! + sorted[Math.floor((sorted.length - 1) / 2)]!) / 2;
}

async function compute(db: Reader, source: Field["source"], model: Model, history: Map<string, Level>) {
  const changes = source === "gym" ? await memberChanges(db) : [];
  const seeds = new Map<number, number>();
  let cursor = 0;
  const results = [];
  const diagnostics: ReturnType<typeof checkGym> = [];
  const offsets: number[] = [];
  const comparisons = new Map<string, { end: number; gap: number }[]>();
  const fields = await db.select().from(schema.contestFields).where(eq(schema.contestFields.source, source))
    .orderBy(asc(schema.contestFields.startedAt), asc(schema.contestFields.key));
  const catalog = await db.select({ id: schema.contests.judgeId, stars: schema.contests.stars })
    .from(schema.contests).where(eq(schema.contests.judge, JUDGES.Codeforces));
  const stars = new Map(catalog.map(c => [c.id, c.stars]));
  for (const field of fields) {
    // Unknown roster composition in the Cup stays in its own proxy population.
    // Never mix CF point contests, virtual replays or different party sizes.
    if (field.format !== "ICPC" || field.source === "regular") continue;
    const base = field.source === "cup" ? 4 : stars.get(field.key.split(":")[1]!);
    if (!base || base < 1 || base > 5) continue;
    while (cursor < changes.length && changes[cursor]!.published < field.startedAt) {
      const { id, rating } = changes[cursor++]!;
      if (rating > 0) seeds.set(id, rating);
      else seeds.delete(id);
    }
    const rows = await db.select().from(schema.fieldEntries).where(eq(schema.fieldEntries.field, field.key));
    if (source === "gym") diagnostics.push(...checkGym(rows, seeds, base, model));
    const official = rows.filter(r => r.mode === "official");
    for (const group of Map.groupBy(official, row => row.roster.length).values()) {
      // Let Wider correct its scale using earlier comparable fields too.
      const cohort = JSON.stringify([field.duration, group[0]!.roster.length]);
      const previous = comparisons.get(cohort) ?? [];
      const widerOffset = median(previous.filter(x => x.end <= field.startedAt).map(x => x.gap)) ?? 0;
      const result = rateField(field, group, history, base, seeds, widerOffset, model);
      if (!result) continue;
      // The absolute team scale floats. Use only earlier Cup tasks for a
      // display translation. Never feed it into forecasts or rating updates.
      results.push({ ...result, displayOffset: median(offsets), widerOffset });
      for (const t of result.tasks) {
        if (t.candidate === null) continue;
        previous.push({ end: field.startedAt + field.duration, gap: t.reference - t.candidate });
        if (source === "cup" && t.archived !== null) offsets.push(t.archived - t.candidate);
      }
      comparisons.set(cohort, previous);
    }
  }
  const starts = results.filter(r => r.newTeams.forecasts);
  const startMean = (metric: "starLoss" | "memberLoss") => starts.length
    ? starts.reduce((sum, r) => sum + r.newTeams[metric] / r.newTeams.forecasts, 0) / starts.length : null;
  const tested = results.filter(r => r.forecasts);
  const mean = (model: keyof typeof tested[number]["loss"]) => tested.length
    ? tested.reduce((s, r) => s + r.loss[model] / r.forecasts, 0) / tested.length : null;
  const rankMean = (model: "frozen" | "evolving") => tested.length
    ? tested.reduce((s, r) => s + r.rank![model], 0) / tested.length : null;
  return {
    summary: { source, model,
      gymChecks: source === "gym" ? summarizeGym(diagnostics) : undefined,
      newTeams: { forecasts: starts.reduce((sum, r) => sum + r.newTeams.forecasts, 0),
        starLogLoss: startMean("starLoss"), memberLogLoss: startMean("memberLoss") },
      fields: fields.length, ratedParties: history.size, testedGroups: tested.length,
      forecasts: tested.reduce((s, r) => s + r.forecasts, 0),
      percentileMAE: { frozen: rankMean("frozen"), evolving: rankMean("evolving") },
      meanLogLoss: { pooled: mean("pooled"), wider: mean("wider"),
        alignedWider: mean("alignedWider"), frozen: mean("frozen"), evolving: mean("evolving") } },
    results
  };
}

// Rebuild from evidence, never from a previous replay's final ratings. A failed
// run leaves the last complete snapshot intact. Ordinary replay stays read-only.
export async function replay({ db }: DatabaseService, source: Field["source"],
  model: Model = "baseline", saveRatings = false) {
  const history = new Map<string, Level>();
  if (!saveRatings) return compute(db, source, model, history);
  if (source === "regular") throw Error("Regular rounds only supply seeds");
  const table = schema.standingsRatings;
  return db.transaction(async tx => {
    const report = await compute(tx, source, model, history);
    await tx.delete(table).where(and(eq(table.source, source), eq(table.model, model)));
    const records = Array.from(history, ([key, { rating, games, ended }]) => {
      const [, duration, roster] = JSON.parse(key) as [string, number, number[]];
      return { source, model, duration, roster, rating, games, ended };
    });
    for (const batch of chunks(records, 70)) await tx.insert(table).values(batch);
    return report;
  });
}
