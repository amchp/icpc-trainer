import { bucket, curve, fit, missingRating, seedRating, type Model } from "./fit.js";
import { soloForecast } from "./adaptive.js";
import type { Entry } from "./store.js";

// Retrospective diagnostic only. No virtual run can enter official rating
// history. Freeze all anchors at the original event start, even for later runs.
export function checkGym(rows: Entry[], seeds: Map<number, number>, stars: number, model: Model) {
  const results = [];
  const used = new Set<number>();
  const sorted = rows.toSorted((a, b) => a.startedAt - b.startedAt ||
    JSON.stringify(a.roster).localeCompare(JSON.stringify(b.roster)));
  for (const mode of ["official", "virtual"] as const) {
    const unique = sorted.filter(row => {
      if (row.mode !== mode || row.roster.some(id => used.has(id))) return false;
      for (const id of row.roster) used.add(id);
      return true;
    });
    for (const [size, group] of Map.groupBy(unique, row => row.roster.length)) {
      const n = group.length;
      if (n < 30) continue;
      const fallback = missingRating(group, seeds, 400 * (stars + 1), model);
      const { probability, smoothing } = curve(model, "gym", size);
      const bands = new Map<number, number>();
      const parties = group.map(({ roster, outcomes }) => {
        const rating = seedRating(roster.map(id => seeds.get(id) ?? fallback), model);
        const band = bucket(rating);
        bands.set(band, (bands.get(band) ?? 0) + 1);
        return { outcomes, rating, band, known: roster.filter(id => seeds.has(id)).length };
      });
      const targets = parties.filter(p => p.known > 0);
      if (!targets.length) continue;
      let pooled = 0, members = 0, forecasts = 0;
      for (let j = 0; j < group[0]!.outcomes.length; j++) {
        if (parties.some(p => p.outcomes[j] == null)) continue;
        const winners = parties.filter(p => p.outcomes[j] !== false);
        const solves = winners.length;
        const predictSolo = model === "adaptive" && size === 1
          ? soloForecast(bands, winners.map(p => p.band)) : undefined;
        const estimate = fit(bands, n, solves, probability, smoothing);
        for (const p of targets) {
          const y = Number(p.outcomes[j] !== false);
          const error = (q: number) => -Math.log(Math.max(1e-12, y ? q : 1 - q));
          pooled += error((solves - y + 2) / (n - 1 + 4));
          members += error(predictSolo?.(p.band, y) ?? probability(p.rating, estimate(p.band, y)));
          forecasts++;
        }
      }
      if (forecasts) results.push({ mode, size, participants: n, covered: targets.length,
        complete: targets.filter(p => p.known === size).length, forecasts, pooled, members });
    }
  }
  return results;
}

export function summarizeGym(results: ReturnType<typeof checkGym>) {
  return Array.from(Map.groupBy(results, r => r.mode + (r.size === 1 ? "Solo" : "Team")), ([group, rows]) => ({
    group, groups: rows.length,
    participants: rows.reduce((s, r) => s + r.participants, 0),
    covered: rows.reduce((s, r) => s + r.covered, 0),
    complete: rows.reduce((s, r) => s + r.complete, 0),
    forecasts: rows.reduce((s, r) => s + r.forecasts, 0),
    pooledLogLoss: rows.reduce((s, r) => s + r.pooled / r.forecasts, 0) / rows.length,
    memberLogLoss: rows.reduce((s, r) => s + r.members / r.forecasts, 0) / rows.length
  }));
}
