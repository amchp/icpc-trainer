import { expect, it } from "vitest";
import { practiceLevel, practiceScore } from "./practiceScore.js";

it("uses a provisional level until a five-hour window closes and replays only observed contests", () => {
  const signals = { runs: [[1, 100, 11, 12] as [number, number, number, number]], participants: {}, solves: {} };
  const ratings = new Map([[1, new Map([[11, 1800], [12, 1800]])],
    [2, new Map([[21, 800], [22, 900]])]]);
  const end = 100 + 5 * 60 * 60 * 1000;
  expect(practiceLevel(signals, ratings, [], end - 1)).toMatchObject({ source: "starter", rating: 1200 });
  expect(practiceLevel(signals, ratings, [1400, 2000], end - 1)).toMatchObject({ source: "solves", rating: 1700 });
  expect(practiceLevel(signals, ratings, [], end)).toEqual({ rating: 1832, seed: 1800, contests: 1, source: "contests" });
});

it("favors a stretch and dampens Friends boosts for tiny groups and distant problems", () => {
  const level = { rating: 2000, seed: 2000, contests: 3, source: "contests" } as const;
  expect(practiceScore(2100, level, 2, 2).score).toBe(100);
  expect(practiceScore(2100, level, 8, 6).score).toBe(130);
  expect(practiceScore(2300, level).score).toBeGreaterThan(practiceScore(1900, level).score);
  expect(practiceScore(2900, level, 8, 6).bonus).toBeLessThan(1);
});
