export interface PracticeLevel {
  rating: number;
  seed: number;
  contests: number;
  source: "contests" | "solves" | "starter";
}

export const median = (values: number[]) => {
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return Math.round((values[middle]! + values[Math.floor((values.length - 1) / 2)]!) / 2);
};

// This is a private practice estimate, not an official personal or team rating.
// Use all rated tasks in each observed run, including ones never attempted.
export function practiceLevel(
  signals: { runs: [contest: number, start: number, ...solved: number[]][] },
  ratings: Map<number, Map<number, number>>,
  solvedRatings: number[],
  now: number,
): PracticeLevel {
  const history = [];
  for (const [contest, start, ...solved] of signals.runs) {
    if (start + 5 * 60 * 60 * 1000 > now) continue;
    const tasks = ratings.get(contest);
    if (!tasks || tasks.size < 2) continue;
    const wins = solved.flatMap(id => tasks.get(id) ?? []);
    history.push({ tasks, wins });
  }
  if (!history.length) {
    const seed = solvedRatings.length ? median(solvedRatings) : 1200;
    return { rating: seed, seed, contests: 0, source: solvedRatings.length ? "solves" : "starter" };
  }

  // Anchor the replay to actual performance instead of assuming a 2000 rating.
  const best = history.slice(0, 3).flatMap(({ wins }) => wins.length ? Math.max(...wins) : []);
  const seed = best.length ? median(best) : 1200;
  let rating = seed;
  for (const { tasks, wins } of history) {
    let expected = 0;
    for (const difficulty of tasks.values()) expected += 1 / (1 + 10 ** ((difficulty - rating) / 400));
    const change = Math.round(32 * (wins.length - expected));
    rating += Math.max(-100, Math.min(100, change));
  }
  return { rating, seed, contests: history.length, source: "contests" };
}
