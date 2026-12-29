// Run offline with Node 24+. Only aggregated observations are required.
import assert from "node:assert/strict";
import { estimateTrainingRating } from "../../../apps/server/judges/sync/problemRating.ts";
import catalog from "./catalog.json" with { type: "json" };
import fields from "./fields.json" with { type: "json" };

const sum = xs => xs.reduce((a, b) => a + b, 0);
const chance = (skill, difficulty) => 1 / (1 + 10 ** ((difficulty - skill) / 400));
const wider = (participants, solves) => estimateTrainingRating({
  stars: 4, participants, solves, maxSolvesInContest: solves
}, "qoj");

function root(increasing) {
  let lo = 0, hi = 5000;
  assert.ok(increasing(lo) < 0 && increasing(hi) > 0);
  for (let i = 0; i < 36; i++) {
    const m = (lo + hi) / 2;
    if (increasing(m) > 0) hi = m;
    else lo = m;
  }
  return (lo + hi) / 2;
}

// Anchor each prior-performance band to the archived Wider scale on earlier stages only.
function anchors(previous) {
  // Pool adjacent bands if the sparse early fit reverses their order.
  const blocks = [];
  for (let i = 0; i < 4; i++) {
    let bands = [i];
    for (;;) {
      const skill = root(r => sum(previous.map(t =>
        sum(bands.map(b => t.sizes[b] * chance(r, t.original) - t.wins[b])))));
      if (!blocks.length || blocks.at(-1).skill <= skill) {
        blocks.push({ bands, skill });
        break;
      }
      bands = blocks.pop().bands.concat(bands);
    }
  }
  return blocks.flatMap(({ bands, skill }) => bands.map(() => skill));
}

// Apply identical add-two smoothing to the pooled and strength-aware models.
// The latter chooses D so the field's mean solve probability equals the smoothed rate.
function difficulty(skills, sizes, solves, observations = sum(sizes)) {
  const n = sum(sizes);
  const target = (solves + 2) / (observations + 4);
  return root(d => target - sum(skills.map((r, i) => sizes[i] * chance(r, d))) / n);
}

function evaluate(task, skills, typical) {
  const { sizes, wins } = task;
  const n = sum(sizes), s = sum(wins);
  const losses = [0, 0, 0, 0, 0];
  for (const [i, r] of skills.entries()) {
    // Every team with the same band and outcome has the same leave-one-out forecast.
    const peers = sizes.map((size, j) => size - Number(i === j));
    for (const y of [0, 1]) {
      const weight = y ? wins[i] : sizes[i] - wins[i];
      if (!weight) continue;
      const p = [
        (s - y + 2) / (n - 1 + 4),
        chance(r, wider(n - 1, s - y)),
        chance(r, difficulty(skills, peers, s - y)),
        // Descriptive only. The archived counts may include the evaluated team.
        chance(r, task.original),
        chance(r, difficulty(skills, typical, s - y, n - 1))
      ];
      p.forEach((v, j) => { losses[j] -= weight * Math.log(y ? v : 1 - v); });
    }
  }
  return losses.map(loss => loss / n);
}

const history = [], stages = [], problems = [];
assert.equal(catalog.length, fields.length);
for (const [k, c] of catalog.entries()) {
  const { groups, contest, listed, allSolves } = fields[k];
  assert.equal(c.contest, contest);
  assert.ok(k === 0 || c.stage > catalog[k - 1].stage);
  assert.equal(groups.length, 4);
  const sizes = groups.map(g => g.n);
  const tasks = [];
  for (const [j, id] of c.problems.entries()) {
    const wins = groups.map(g => g.solves[j]);
    if (wins.every(x => x === null)) continue;
    assert.ok(wins.every((x, i) => Number.isInteger(x) && x >= 0 && x <= sizes[i]));
    const refreshed = allSolves[j] === null ? null : wider(listed, allSolves[j]);
    tasks.push({ id, sizes, wins, refreshed, original: wider(c.participants, c.solves[j]) });
  }
  if (history.length) {
    const skills = anchors(history);
    const perturbations = history.map(omit => anchors(history.filter(t => t !== omit)));
    // Hold skill fixed and substitute the average field mix from previous tasks.
    const typical = sizes.map((_, i) => sum(history.map(t => t.sizes[i])));
    const losses = tasks.map(task => evaluate(task, skills, typical));
    const meanLoss = losses[0].map((_, i) => sum(losses.map(row => row[i])) / losses.length);
    stages.push({ name: c.name, teams: sum(sizes), tasks: tasks.length,
      skills: skills.map(Math.round), meanLoss, forecasts: sum(sizes) * tasks.length });
    for (const { id, wins, original, refreshed } of tasks) {
      const d = difficulty(skills, sizes, sum(wins));
      const sensitivity = perturbations.map(rs => difficulty(rs, sizes, sum(wins)));
      const baseline = difficulty(skills, typical, sum(wins), sum(sizes));
      problems.push({
        id, original, refreshed, wins, sizes, recount: wider(sum(sizes), sum(wins)),
        sensitivity: [Math.min(...sensitivity), Math.max(...sensitivity)].map(Math.round),
        typical: Math.round(baseline), typicalRounded: 100 * Math.round(baseline / 100),
        estimate: Math.round(d), rounded: 100 * Math.round(d / 100)
      });
    }
  }
  history.push(...tasks);
}
const meanLoss = stages[0].meanLoss.map((_, i) => sum(stages.map(s => s.meanLoss[i])) / stages.length);
const summary = {
  forecasts: sum(stages.map(s => s.forecasts)),
  higher: problems.filter(p => p.rounded > p.original).length,
  lower: problems.filter(p => p.rounded < p.original).length,
  unchanged: problems.filter(p => p.rounded === p.original).length,
  mixChanges: problems.filter(p => p.typicalRounded !== p.rounded).length,
  models: ["pooled", "recount", "actualMix", "archiveOverlap", "typicalMix"]
};
console.log(JSON.stringify({ summary, meanLoss, stages, problems }, null, 2));
