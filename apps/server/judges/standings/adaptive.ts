// Cup clocks measure time since the start, including work on other tasks.
// Only use them in the post-contest update. Limit their effect to 0.1 solve per task.
export function solvePace(outcomes: (number | boolean | null | undefined)[]) {
  const times = outcomes.filter(t => typeof t === "number");
  if (times.length < 5) return () => 0;
  const mean = times.reduce((s, t) => s + t, 0) / times.length;
  const variance = times.reduce((s, t) => s + (t - mean) ** 2, 0) / times.length;
  const deviation = Math.max(1200, Math.sqrt(variance));
  return (t: typeof outcomes[number]) => typeof t === "number"
    ? Math.min(2, Math.max(-2, (mean - t) / deviation)) : 0;
}

// One regularized logistic update in log-odds units. Close calls add more
// information than predictable outcomes. Allow skill to drift between starts.
export function updateCup(previous: number | undefined, variance: number, residual: number, pace: number) {
  const total = (previous ?? 0.25) + variance;
  const gain = (200 / Math.LN10) / total;
  const change = Math.round(gain * (residual + 0.05 * pace));
  return { change: Math.max(-200, Math.min(200, change)), information: total / (1 + 0.02 * total) };
}

// In Gym solo fields, how well a prior rating predicts a solve can vary by task.
// Fit an intercept and a nonnegative slope, pulling the slope toward the original
// 800-point curve. Cache one fit per omitted band and outcome.
export function soloForecast(sizes: Map<number, number>, winners: number[]) {
  const bands = [...sizes];
  const count = bands.reduce((s, [, n]) => s + n, 0) - 1;
  const total = bands.reduce((s, [r, n]) => s + r * n, 0);
  const solvedTotal = winners.reduce((s, r) => s + r, 0);
  const cache = new Map<number, (testRating: number) => number>();
  const unit = Math.LN10 / 800;
  return (rating: number, y: number, testRating = rating) => {
    const key = rating * 2 + y;
    const saved = cache.get(key);
    if (saved) return saved(testRating);
    const center = (total - rating) / count;
    const solved = winners.length - y;
    const skillSum = (solvedTotal - y * rating - center * solved) * unit;
    const rate = (solved + 0.5) / (count + 1);
    let intercept = Math.log(rate / (1 - rate)), slope = 1;
    for (let step = 0; step < 10; step++) {
      // Newton step for the two coefficients, with a ridge penalty of four.
      let a = count * rate, b = skillSum - 4 * (slope - 1);
      let aa = 1e-6, ab = 0, bb = 4;
      for (const [r, n] of bands) {
        const x = (r - center) * unit;
        const p = 1 / (1 + Math.exp(-intercept - slope * x));
        const expected = (n - Number(r === rating)) * p;
        const v = expected * (1 - p);
        a -= expected;
        b -= expected * x;
        aa += v;
        ab += v * x;
        bb += v * x * x;
      }
      const delta = (b - ab * a / aa) / (bb - ab * ab / aa);
      const next = Math.max(0, Math.min(3, slope + Math.max(-1, Math.min(1, delta))));
      const shift = (a - ab * (next - slope)) / aa;
      intercept += Math.max(-2, Math.min(2, shift));
      const done = Math.abs(next - slope) + Math.abs(shift) < 1e-6;
      slope = next;
      if (done) break;
    }
    const predict = (r: number) => 1 / (1 + Math.exp(-intercept - slope * (r - center) * unit));
    cache.set(key, predict);
    return predict(testRating);
  };
}
