// Optional refresh from public HTML and the static season archive. No Trainer data.
// Keep team IDs in memory only. Emit sufficient statistics for the offline replay.
import assert from "node:assert/strict";
import catalog from "./catalog.json" with { type: "json" };

async function read(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  assert.ok(response.ok, `${response.status} at ${url}`);
  return response.text();
}

const { stages, rows } = JSON.parse(await read("https://assets.ucup.ac/data/seasons/4/rating.json"));
const history = stages.map((_, i) => rows.map(r => r.scores[i]).filter(Number.isFinite));
const output = [];
for (const { name, contest, problems } of catalog) {
  // Some stages are absent from the rated series. Match by contest, not ordinal.
  const index = stages.findIndex(stage => stage.href === `https://contest.ucup.ac/contest/${contest}`);
  assert.equal(stages[index]?.name, name);
  const page = await read(stages[index].href + "/standings");
  const data = key => JSON.parse(page.match(new RegExp(`^\\s*${key}=(.+);\\s*$`, "m"))[1]);
  assert.equal(data("contest_id"), contest);
  assert.deepEqual(data("problems"), problems);
  assert.equal(data("contest_type"), "ICPC");
  assert.equal(data("icpc_partial_scores"), false);
  for (const key of ["banned_users", "untrusted_users", "withheld_users"]) assert.deepEqual(data(key), []);

  const scores = data("score");
  const standings = data("standings");
  const totals = new Map(standings.map(([points, , [id]]) => [id, points]));
  assert.equal(totals.size, standings.length);
  // Diagnostic only. Public standings can also contain later, unrated runs.
  const allSolves = problems.map((_, j) => {
    const values = standings.map(([, , [id]]) => scores[id][j]?.[0] ?? 0);
    return values.every(v => v === 100 || v === 0) ? values.filter(v => v === 100).length : null;
  });
  const groups = Array.from({ length: 4 }, () => ({ n: 0, solves: problems.map(() => 0) }));
  const excluded = new Set();
  const seen = new Set();
  for (const { id, scores: results } of rows) {
    if (!id || !Number.isFinite(results[index]) || !totals.has(id)) continue;
    assert.ok(!seen.has(id));
    seen.add(id);
    const past = [];
    for (let i = index - 1; i >= 0 && past.length < 5; i--) {
      const s = results[i];
      if (!Number.isFinite(s) || history[i].length < 2) continue;
      const below = history[i].filter(x => x < s).length;
      const tied = history[i].filter(x => x === s).length;
      past.push((below + (tied - 1) / 2) / (history[i].length - 1));
    }
    if (past.length < 3) continue;
    if (!/^ucup-team[0-9]+$/.test(id)) continue;
    const cells = Object.entries(scores[id]);
    if (!cells.length || cells.some(([, [p, t]]) => p === 100 && !(Number.isInteger(t) && t >= 0 && t <= 18000))) continue;
    const binary = cells.every(([, [p]]) => p === 100 || p === 0);
    if (binary) assert.equal(cells.reduce((s, [, [p]]) => s + p, 0), totals.get(id));
    const mean = past.reduce((a, b) => a + b) / past.length;
    const group = groups[Math.min(3, Math.floor(mean * 4))];
    group.n++;
    for (const [j, [points]] of cells) {
      assert.ok(problems[j]);
      if (points === 100) group.solves[j]++;
      else if (points !== 0) excluded.add(+j);
    }
  }
  for (const group of groups) for (const j of excluded) group.solves[j] = null;
  output.push({ contest, listed: totals.size, allSolves, rated: history[index].length, matched: seen.size, groups });
}
console.log("[\n" + output.map(row => "  " + JSON.stringify(row)).join(",\n") + "\n]");
