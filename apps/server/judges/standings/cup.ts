import { estimateTrainingRating } from "../sync/problemRating.js";
import type { Snapshot } from "./store.js";

async function read(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000), redirect: "error" });
  if (!response.ok) throw Error("Archive unavailable");
  return response.text();
}

interface Stage { id: string; date: number; rated: Set<string> }

// Dates establish order only. The archive does not establish a team's exact
// start window or which people were present behind a shared Cup account.
export async function cupStages(): Promise<Stage[]> {
  const base = "https://assets.ucup.ac/data/seasons/4/";
  const { stages, rows } = JSON.parse(await read(base + "rating.json")) as {
    stages: { href: string }[]; rows: { id?: string; scores: unknown[] }[]
  };
  const schedule = JSON.parse(await read(base + "schedule.json")) as {
    rows: { date: string; upsolving?: { href: string }[] }[]
  };
  return stages.flatMap(({ href }, i) => {
    const id = /^https:\/\/contest\.ucup\.ac\/contest\/(\d+)$/.exec(href)?.[1];
    const day = schedule.rows.find(row => row.upsolving?.some(link => link.href === `https://qoj.ac/contest/${id}`));
    const rated = new Set(rows.flatMap(r =>
      r.id && /^ucup-team\d+$/.test(r.id) && Number.isFinite(r.scores[i]) ? [r.id] : []));
    if (!id || !day || !rated.size) return [];
    return [{ id, date: Date.parse(day.date) / 1000, rated }];
  });
}

type Cells = Record<string, Record<number, [number, number]>>;

export function parseCup(stage: Stage, page: string): Snapshot {
  // Read JSON literals only. Never evaluate scripts from the judge.
  function value<T>(key: string): T {
    const match = page.match(new RegExp(`^\\s*${key}=(.+);\\s*$`, "m"));
    if (!match) throw Error("Missing standings data");
    return JSON.parse(match[1]!);
  }
  if (String(value("contest_id")) !== stage.id || value("contest_type") !== "ICPC" ||
    value("icpc_partial_scores") !== false ||
    ["banned_users", "untrusted_users", "withheld_users"].some(key => value<unknown[]>(key).length !== 0)) {
    throw Error("Unsupported Cup field");
  }
  const ids = value<number[]>("problems");
  const rows = value<[number, number, [string], number][]>("standings");
  const cells = value<Cells>("score");
  const seen = new Set<string>();
  const entries: Snapshot["entries"] = [];
  const duration = 18000;
  for (const [score, penalty, [handle], rank] of rows) {
    if (!cells[handle] || seen.has(handle)) throw Error("Inconsistent standings");
    seen.add(handle);
    if (!stage.rated.has(handle)) continue;
    const row = Object.entries(cells[handle]);
    if (!row.length || row.some(([, [points, seconds]]) => points === 100 &&
      !(Number.isInteger(seconds) && seconds >= 0 && seconds <= duration))) continue;
    if (row.some(([j]) => !ids[Number(j)])) throw Error("Unknown task");
    const outcomes = ids.map((_, j) => {
      const cell = cells[handle]![j];
      if (!cell || cell[0] === 0) return false;
      return cell[0] === 100 ? cell[1] : null;
    });
    if (!outcomes.includes(null) && score !== 100 * outcomes.filter(x => x !== false).length) {
      throw Error("Inconsistent solve count");
    }
    entries.push({ members: [handle], mode: "official", startedAt: stage.date, rank, score, penalty, outcomes });
  }
  if (entries.length < stage.rated.size * 0.8) throw Error("Insufficient coverage of rated Cup teams");
  // Retain the contemporaneous all-row Wider comparison separately. It may
  // include later practice, so never use it as a held-out target.
  const tasks = ids.map((id, j) => {
    const points = rows.map(([, , [handle]]) => cells[handle]![j]?.[0] ?? 0);
    const solves = points.filter(p => p === 100).length;
    const rating = points.every(p => p === 100 || p === 0) ? estimateTrainingRating({
      stars: 4, participants: rows.length, solves, maxSolvesInContest: solves
    }, "qoj") : null;
    return { id: String(id), rating };
  });
  return { source: "cup", key: "qoj:" + stage.id, startedAt: stage.date, duration, format: "ICPC", tasks, entries };
}

export async function fetchCup(stage: Stage) {
  return parseCup(stage, await read(`https://contest.ucup.ac/contest/${stage.id}/standings`));
}
