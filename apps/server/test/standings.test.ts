import { DatabaseLive, DatabaseServiceTag, schema } from "@icpc-trainer/db";
import { Effect } from "effect";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

import { soloForecast, solvePace, updateCup } from "../judges/standings/adaptive.js";
import { fetchCodeforcesField, normalizeCodeforces } from "../judges/standings/codeforces.js";
import { checkGym } from "../judges/standings/gymCheck.js";
import { parseCup } from "../judges/standings/cup.js";
import { rateField, replay } from "../judges/standings/replay.js";
import { saveField, type Entry } from "../judges/standings/store.js";

const entry = (handles: string[], mode = "CONTESTANT", startTimeSeconds = 1000) => ({
  rank: 1, points: 1, penalty: 2,
  party: { participantType: mode, startTimeSeconds, members: handles.map(handle => ({ handle })) },
  problemResults: [{ type: "FINAL", points: 1, bestSubmissionTimeSeconds: 0 }, { type: "FINAL", points: 0 }]
});
const standings = {
  contest: { id: 123, phase: "FINISHED", type: "ICPC", name: "Round", startTimeSeconds: 1000,
    durationSeconds: 18000, frozen: false },
  problems: [{ index: "A", name: "A" }, { index: "B", name: "B" }],
  rows: [entry(["alpha", "beta"]), entry(["solo"])]
};

afterEach(() => vi.unstubAllGlobals());

it("sends no auth or filters on public rounds and ignores practice and idle rows", async () => {
  const fetch = vi.fn(async (url: string) => Response.json({ status: "OK", result: url.includes("ratingChanges")
    ? ["ALPHA", "SOLO"].map(handle => ({
      contestId: 123, handle, oldRating: 1600, newRating: 1620, ratingUpdateTimeSeconds: 20000
    })) : { ...standings,
    rows: [...standings.rows, entry(["later"], "PRACTICE"), {
      ...entry(["idle"]), problemResults: [{ type: "FINAL", points: 0 }, { type: "FINAL", points: 0 }]
    }] } }));
  vi.stubGlobal("fetch", fetch);
  const field = await fetchCodeforcesField("123", "regular", { apiKey: "key", apiSecret: "secret" });
  expect(fetch).toHaveBeenCalledWith("https://codeforces.com/api/contest.standings?contestId=123", expect.anything());
  expect(field.entries.map(e => e.officialChange)).toEqual([undefined, { before: 1600, after: 1620, published: 20000 }]);
  expect(field.entries.map(e => e.outcomes)).toEqual([[0, false], [0, false]]);
});

it("retains the first completed virtual run separately and rejects invalid official fields", async () => {
  const rows = [...standings.rows, entry(["solo"], "VIRTUAL", 3000), entry(["SOLO"], "VIRTUAL", 2000)];
  const mock = vi.fn(async () => Response.json({ status: "OK", result: { ...standings, rows } }));
  vi.stubGlobal("fetch", mock);
  const field = await fetchCodeforcesField("123", "gym", { apiKey: "key", apiSecret: "secret" });
  expect(mock).toHaveBeenCalledWith(expect.stringContaining("apiSig="), expect.anything());
  expect(field.entries).toHaveLength(3);
  expect(field.entries[2]).toMatchObject({ mode: "virtual", startedAt: 2000 });
  expect(() => normalizeCodeforces("gym", { ...standings, rows: [...rows, entry(["ALPHA"])] })).toThrow();
  expect(() => normalizeCodeforces("gym", { ...standings, contest: { ...standings.contest, frozen: true } })).toThrow();
  expect(() => normalizeCodeforces("gym", { ...standings, rows: [{ ...rows[0]!, problemResults: [] }] })).toThrow();
});

it("imports only rated Cup accounts, keeps missing scores unknown and declines truncated pages", () => {
  const stage = { id: "321", date: 1000, rated: new Set(["ucup-team1"]) };
  const page = Object.entries({
    contest_id: 321, contest_type: "ICPC", icpc_partial_scores: false,
    banned_users: [], untrusted_users: [], withheld_users: [], problems: [1, 2, 3],
    standings: [[100, 30, ["ucup-team1"], 1], [0, 0, ["practice"], 2]],
    score: { "ucup-team1": { 0: [100, 30], 1: [97, 60] }, practice: {} }
  }).map(([key, v]) => `${key}=${JSON.stringify(v)};`).join("\n");
  const snapshot = parseCup(stage, page);
  expect(snapshot.entries).toHaveLength(1);
  expect(snapshot.entries[0]?.outcomes).toEqual([30, null, false]);
  expect(() => parseCup(stage, page.split("score=")[0]!)).toThrow();
  expect(() => parseCup({ ...stage, rated: new Set(["ucup-team1", "ucup-team2"]) }, page)).toThrow();
});

it("reuses canonical users, replaces a rejudge atomically and never creates personal progress", async () => {
  const folder = mkdtempSync(join(tmpdir(), "field-"));
  try {
    await Effect.runPromise(Effect.gen(function* () {
      const db = yield* DatabaseServiceTag;
      yield* db.migrate;
      yield* Effect.promise(async () => {
        const snapshot = normalizeCodeforces("gym", standings);
        expect(await saveField(db, snapshot)).toBe("imported");
        expect(await saveField(db, snapshot)).toBe("unchanged");
        const changed = { ...snapshot.entries[0]!, members: ["Beta", "ALPHA"], rank: 3 };
        expect(await saveField(db, { ...snapshot, entries: [changed] })).toBe("replaced");
        const invalid = { ...changed, members: ["other"] };
        await expect(saveField(db, { ...snapshot, entries: [invalid, invalid] })).rejects.toThrow();
        expect(await db.db.select().from(schema.fieldEntries)).toMatchObject([{ roster: [1, 2], rank: 3 }]);
        expect(await db.db.select().from(schema.users)).toHaveLength(3);
        const now = new Date();
        await db.db.insert(schema.contests).values({ judge: "codeforces", judgeId: "123", stars: 4,
          name: "Cup", link: "https://codeforces.com/gym/123", createdAt: now, updatedAt: now });
        const solo = snapshot.entries[1]!;
        for (const published of [800, 1000, 1100]) {
          await saveField(db, { ...snapshot, source: "regular", key: "codeforces:" + published, startedAt: 10,
            duration: 500, entries: [{ ...solo, startedAt: 10, officialChange: { before: 1500, after: 1000 + published, published } }] });
        }
        await saveField(db, { ...snapshot, entries: [solo, ...Array.from({ length: 30 }, (_, i) =>
          ({ ...solo, members: ["team" + i] }))] });
        const report = await replay(db, "gym");
        expect(report.results[0]?.players.find(p => p.roster[0] === 3)?.before).toBe(1800);
        for (const table of [schema.appUserJudgeUsers, schema.submissions, schema.userContestStates, schema.problems]) {
          expect(await db.db.select().from(table)).toHaveLength(0);
        }
      });
    }).pipe(Effect.provide(DatabaseLive({ url: "file:" + join(folder, "test.db") })), Effect.scoped));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

it("seeds a Gym roster once from prior member ratings and refreshes local snapshots after a rejudge", async ({ onTestFinished }) => {
  const folder = mkdtempSync(join(tmpdir(), "ratings-"));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  await Effect.runPromise(Effect.gen(function* () {
    const db = yield* DatabaseServiceTag;
    yield* db.migrate;
    yield* Effect.promise(async () => {
      const gym = normalizeCodeforces("gym", { ...standings, rows: [
        entry(["a", "b"]), entry(["c", "d"]),
        ...Array.from({ length: 28 }, (_, i) => entry(["p" + i, "q" + i]))
      ] });
      const now = new Date();
      await db.db.insert(schema.contests).values(["123", "124"].map(judgeId => ({
        judge: "codeforces" as const, judgeId, stars: 4, name: "Gym", link: "https://codeforces.com/gym/" + judgeId,
        createdAt: now, updatedAt: now
      })));
      await saveField(db, gym);
      const regular = normalizeCodeforces("regular", { ...standings, rows: ["a", "b", "c"].map(h => entry([h])) });
      for (const published of [800, 1000]) {
        await saveField(db, { ...regular, key: "codeforces:" + published, startedAt: 1, duration: 500,
          entries: regular.entries.map((row, i) => ({ ...row, startedAt: 1, officialChange: {
            before: 1500, after: published === 800 ? [1600, 2200, 2400][i]! : 3000, published
          } })) });
      }
      await saveField(db, { ...gym, key: "codeforces:124", startedAt: 20000,
        entries: gym.entries.map(row => ({ ...row, startedAt: 20000 })) });
      const report = await replay(db, "gym");
      const pair = (index: number, first: number) => report.results[index]!.players.find(p => p.roster[0] === first)!;
      expect(pair(0, 1)).toMatchObject({ before: 1900, seededMembers: 2 });
      expect(pair(0, 3)).toMatchObject({ before: 2200, seededMembers: 1 });
      expect(pair(1, 1)).toMatchObject({ before: pair(0, 1).rating, seededMembers: 0 });
      expect(report.summary.newTeams.forecasts).toBe(4);
      const ratings = () => db.db.select().from(schema.standingsRatings);
      expect(await ratings()).toHaveLength(0);
      for (const model of ["baseline", "trial", "trial"] as const) await replay(db, "gym", model, true);
      const trial = await replay(db, "gym", "trial");
      expect(trial.results[0]!.players.find(p => p.roster[0] === 3)?.before).toBe(2233);
      expect(trial.summary.gymChecks).toMatchObject([
        { group: "officialTeam", participants: 60, covered: 4, complete: 2, forecasts: 8 }
      ]);
      const adaptive = await replay(db, "gym", "adaptive", true);
      const first = adaptive.results[0]!.players.find(p => p.roster[0] === 1)!;
      expect(first.before).toBe(2050);
      expect(adaptive.results[1]!.players.find(p => p.roster[0] === 1)?.before).toBe(first.rating);
      const saved = await ratings();
      expect(saved).toHaveLength(90);
      expect(saved.find(r => r.model === "baseline" && r.roster[0] === 1))
        .toMatchObject({ roster: [1, 2], games: 2, rating: pair(1, 1).rating });
      expect(await saveField(db, gym)).toBe("unchanged");
      expect(await ratings()).toHaveLength(90);
      await saveField(db, { ...gym, entries: gym.entries.slice(1) });
      expect(await ratings()).toHaveLength(0);
    });
  }).pipe(Effect.provide(DatabaseLive({ url: "file:" + join(folder, "test.db") })), Effect.scoped));
});

it("holds a party out of its forecast, uses only known tasks and updates the whole roster once", () => {
  const { entries: _, ...field } = normalizeCodeforces("gym", standings);
  const rows: Entry[] = Array.from({ length: 40 }, (_, i) => ({
    field: field.key, roster: [i, i + 100], points: null, officialChange: null, mode: "official", startedAt: 1000, score: 1,
    penalty: 0, rank: i + 1, outcomes: [i < 20, i === 3 ? null : false]
  }));
  const history = new Map();
  for (const start of [1000, 21000, 41000]) {
    rateField({ ...field, startedAt: start, revision: "test", capturedAt: 1 }, rows, history, 4);
  }
  expect(history.size).toBe(40);
  const target = { ...field, startedAt: 61000, revision: "test", capturedAt: 1 };
  const win = rateField(target, rows, new Map(history), 4)!;
  rows[0]!.outcomes[0] = false;
  const miss = rateField(target, rows, history, 4)!;
  expect(win.forecasts).toBe(40);
  expect(win.tasks).toHaveLength(1);
  // Equal pre-contest ratings stay together even when the outcome changes.
  expect(miss.tasks[0]!.byStrength).toMatchObject([
    { quartile: 1, participants: 20, solved: 0 },
    { quartile: 4, participants: 20, solved: 19 }
  ]);
  expect(miss.tasks[0]!.byStrength[1]!.expected)
    .toBeCloseTo(miss.players.slice(0, 20).reduce((n, p) => n + p.expected, 0));
  expect(win.players[0]!.expected).toEqual(miss.players[0]!.expected);
  expect(win.players[0]!.rating - miss.players[0]!.rating).toBe(32);
  expect(miss.players[0]!.games).toBe(4);
  expect(rateField(target, rows.slice(0, 10), new Map(), 4)).toBeUndefined();
});

it("counts six solves among 1,000 active entrants even when only newcomers tried the task", () => {
  const rows = Array.from({ length: 1000 }, (_, i) => ({
    ...entry([String(i)]),
    problemResults: [
      { type: "FINAL", points: Number(i < 6) },
      { type: "FINAL", points: 0, rejectedAttemptCount: 1 }
    ]
  }));
  const { entries, ...snapshot } = normalizeCodeforces("gym", { ...standings, rows });
  const field = { ...snapshot, revision: "test", capturedAt: 1 };
  const parties = entries.map(({ members, ...row }, i) => ({
    ...row, field: field.key, roster: [i], officialChange: null, points: null
  }));
  const history = new Map(parties.slice(400).map(({ roster }) => [
    JSON.stringify(["gym", field.duration, roster]), { rating: 2000, frozen: 2000, games: 3, ended: 1 }
  ]));
  const result = rateField(field, parties, new Map(history), 4)!;
  const cup = { ...field, source: "cup" as const };
  const cupHistory = new Map([...history].map(([key, prior]) => [key.replace("gym", "cup"), prior]));
  const trial = rateField(cup, parties, cupHistory, 4, new Map(), 0, "trial")!;
  expect(trial.tasks[0]!.candidate).toBe(Math.round(2000 + 200 * Math.log10(994.5 / 6.5)));
  expect(result.tasks[0]).toMatchObject({
    participants: 1000, solved: 6, solveRate: 0.006,
    candidate: Math.round(2000 + 400 * Math.log10(996 / 8))
  });
  expect(result.veterans).toBe(600);
  expect(result.tasks[0]!.byStrength).toMatchObject([
    { participants: 600, solved: 0 },
    { quartile: null, participants: 400, solved: 6 }
  ]);
  parties[0]!.outcomes[0] = false;
  const miss = rateField(field, parties, history, 4)!;
  expect(miss.players[0]!.expected).toEqual(result.players[0]!.expected);
  expect(miss.tasks[0]!.candidate).toBeGreaterThan(result.tasks[0]!.candidate!);
});

it("checks Gym virtual runs separately, excluding repeated members and unknown tasks", () => {
  const rows: Entry[] = Array.from({ length: 31 }, (_, i) => ({
    field: "codeforces:123", roster: [i], points: null, officialChange: null, mode: "virtual",
    startedAt: 2000, score: 1, penalty: 0, rank: i + 1, outcomes: [i < 15, i === 1 ? null : false]
  }));
  rows.push({ ...rows[0]!, mode: "official", startedAt: 1000 });
  rows.push({ ...rows[1]!, startedAt: 3000, outcomes: [false, false] });
  const seeds = new Map([[0, 2200], [1, 2000]]);
  const [result] = checkGym(rows.reverse(), seeds, 4, "baseline");
  expect(result).toMatchObject({ mode: "virtual", participants: 30, covered: 1, forecasts: 1 });
  expect(result!.pooled).toBeCloseTo(-Math.log(15 / 33));
  expect(result!.members).toBeCloseTo(result!.pooled);
  expect(checkGym(rows, new Map(), 4, "trial")).toEqual([]);
});

it("learns how predictive solo strength is from peers without the target's own result", () => {
  const field = new Map([[1200, 20], [2000, 21]]);
  const top = Array<number>(20).fill(2000);
  const miss = soloForecast(field, top);
  const win = soloForecast(field, [...top, 2000]);
  expect(miss(2000, 0)).toBeCloseTo(win(2000, 1), 10);
  expect(miss(2000, 0)).toBeGreaterThan(0.75);
  expect(miss(2000, 0, 1200)).toBeLessThan(0.25);
  const inverted = soloForecast(field, Array<number>(20).fill(1200));
  expect(inverted(2000, 0)).toBeCloseTo(0.5);
  expect(soloForecast(field, [])(2000, 0)).toBeGreaterThan(0);
});

it("uses timed Cup solves only after forecasting and reduces movement with accumulated evidence", () => {
  const pace = solvePace([0, 2000, 4000, 6000, 8000, true, false]);
  expect(pace(0)).toBeGreaterThan(pace(8000));
  expect(pace(true)).toBe(0);
  expect(solvePace([0, 300, false])(0)).toBe(0);
  const first = updateCup(undefined, 1, 1, 0);
  expect(updateCup(first.information, 1, 1, 0).change).toBeLessThan(first.change);
  expect(updateCup(undefined, 0, 10, 0).change).toBe(200);
  const { entries: _, ...snapshot } = normalizeCodeforces("gym", standings);
  const field = { ...snapshot, source: "cup" as const, revision: "test", capturedAt: 1 };
  const rows: Entry[] = Array.from({ length: 30 }, (_, i) => ({
    field: field.key, roster: [i], points: null, officialChange: null, mode: "official",
    startedAt: 1000, score: 1, penalty: 0, rank: i + 1, outcomes: [i * 300, false]
  }));
  const result = rateField(field, rows, new Map(), 4, new Map(), 0, "adaptive")!;
  expect(result.players[0]!.expected).toEqual(result.players[29]!.expected);
  expect(result.players[0]!.rating).toBeGreaterThan(result.players[29]!.rating);
  expect(result.tasks[0]!.candidate).toBeNull();
});
