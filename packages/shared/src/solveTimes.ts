// Interpolate between neighboring observations. Combining solve-count groups
// requires pooling their times before calculating any of these percentiles.
export function summarizeSolveTimes(times: readonly number[]) {
  const sorted = [...times].sort((a, b) => a - b);
  function quantile(fraction: number): number | null {
    if (!sorted.length) return null;
    const offset = (sorted.length - 1) * fraction;
    const left = Math.floor(offset);
    return sorted[left]! + (sorted[Math.ceil(offset)]! - sorted[left]!) * (offset - left);
  }
  return { timed: sorted.length, median: quantile(.5), q1: quantile(.25), q3: quantile(.75) };
}
