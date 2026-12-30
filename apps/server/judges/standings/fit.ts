import type { schema } from "@icpc-trainer/db";
import type { Entry } from "./store.js";

export type Model = typeof schema.standingsRatings.$inferSelect["model"];
export function curve(model: Model, source: string, size: number) {
  const cupTrial = model !== "baseline" && source === "cup";
  const soloTrial = model !== "baseline" && source === "gym" && size === 1;
  const scale = cupTrial ? 200 : soloTrial ? 800 : 400;
  return {
    smoothing: cupTrial || model === "adaptive" ? 0.5 : 2,
    probability: (r: number, d: number) => 1 / (1 + 10 ** ((d - r) / scale))
  };
}

// Partial rosters keep every member slot. In the Gym trial use the local
// mean of pre-contest ratings in this group for unknown members.
export function missingRating(rows: Entry[], seeds: Map<number, number>, initial: number, model: Model) {
  if (model === "baseline") return initial;
  let total = 0, count = 0;
  for (const row of rows) for (const id of row.roster) {
    const rating = seeds.get(id);
    if (rating !== undefined) {
      total += rating;
      count++;
    }
  }
  return count ? total / count : initial;
}

// For an adaptive team start, give half the weight to the strongest
// filled slot and half to the average. A solo rating is unchanged.
export function seedRating(slots: number[], model: Model) {
  const mean = slots.reduce((sum, r) => sum + r, 0) / slots.length;
  return Math.round(model === "adaptive" ? (mean + Math.max(...slots)) / 2 : mean);
}

export const bucket = (r: number) => Math.round(r / 25) * 25;

// Hold out the target's rating as well as its result. Cache the inverse
// by band and outcome so a large field doesn't need a fit per person.
export function fit(sizes: Map<number, number>, n: number, solved: number,
  probability: (r: number, d: number) => number, smoothing: number) {
  const cache = new Map<string, number>();
  return (omit?: number, win = 0) => {
    const key = `${omit}/${win}`;
    const known = cache.get(key);
    if (known !== undefined) return known;
    const count = omit === undefined ? n : n - 1;
    const target = count * (solved - win + smoothing) / (count + 2 * smoothing);
    let lo = 0, hi = 5000;
    for (let step = 0; step < 24; step++) {
      const d = (lo + hi) / 2;
      let expected = 0;
      for (const [r, size] of sizes) expected += (size - Number(r === omit)) * probability(r, d);
      if (expected > target) lo = d;
      else hi = d;
    }
    const result = (lo + hi) / 2;
    cache.set(key, result);
    return result;
  };
}
