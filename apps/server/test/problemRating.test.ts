import { describe, expect, it } from "vitest";

import { estimateProblemRating, estimateSolvePercentage, estimateTrainingRating, trainingRatingSource } from "../judges/sync/problemRating.js";

describe("estimateProblemRating", () => {
  it("uses the contest star base when half of participants solve the problem", () => {
    expect(estimateProblemRating({
      stars: 3,
      participants: 100,
      solves: 50,
      maxSolvesInContest: 50
    })).toBe(1600);
  });

  it("rates high solve-rate problems easier than the contest base", () => {
    expect(estimateProblemRating({
      stars: 3,
      participants: 100,
      solves: 80,
      maxSolvesInContest: 80
    })).toBe(1400);
  });

  it("rates low solve-rate problems harder than the contest base", () => {
    expect(estimateProblemRating({
      stars: 3,
      participants: 100,
      solves: 20,
      maxSolvesInContest: 20
    })).toBe(1800);
  });

  it("rates hard four-star problems near the upper side of the contest base", () => {
    expect(estimateProblemRating({
      stars: 4,
      participants: 100,
      solves: 10,
      maxSolvesInContest: 10
    })).toBe(2400);
  });

  it("keeps invalid stars unrated", () => {
    expect(estimateProblemRating({
      stars: 0,
      participants: 100,
      solves: 50,
      maxSolvesInContest: 50
    })).toBe(0);
  });

  it("keeps contests without a denominator unrated", () => {
    expect(estimateProblemRating({
      stars: 3,
      participants: 0,
      solves: 0,
      maxSolvesInContest: 0
    })).toBe(0);
  });

  it("uses the maximum contest solves when solves exceed parsed participants", () => {
    expect(estimateProblemRating({
      stars: 4,
      participants: 3,
      solves: 235,
      maxSolvesInContest: 235
    })).toBe(1500);
  });

  it("clamps zero-solve problems to the contest upper bound", () => {
    expect(estimateProblemRating({
      stars: 3,
      participants: 100,
      solves: 0,
      maxSolvesInContest: 50
    })).toBe(2300);
  });
});

describe("estimateSolvePercentage", () => {
  it("rounds solve rate to an integer percentage", () => {
    expect(estimateSolvePercentage({
      participants: 100,
      solves: 33,
      maxSolvesInContest: 80
    })).toBe(33);
  });

  it("uses the maximum contest solves when solves exceed parsed participants", () => {
    expect(estimateSolvePercentage({
      participants: 3,
      solves: 128,
      maxSolvesInContest: 235
    })).toBe(54);
  });

  it("keeps contests without a denominator at zero percent", () => {
    expect(estimateSolvePercentage({
      participants: 0,
      solves: 0,
      maxSolvesInContest: 0
    })).toBe(0);
  });

  it("clamps percentages to 100", () => {
    expect(estimateSolvePercentage({
      participants: 10,
      solves: 12,
      maxSolvesInContest: 10
    })).toBe(100);
  });
});

describe("Wider training ratings", () => {
  const score = (source: "gym" | "qoj" | undefined, stars: number, participants: number, solves: number,
    maxSolvesInContest = solves) =>
    estimateTrainingRating({ stars, participants, solves, maxSolvesInContest }, source);

  it("retains the calibrated QOJ examples without stacking boosts", () => {
    expect(score("qoj", 4, 242, 161)).toBe(2100);
    expect(score("qoj", 4, 182, 78)).toBe(2200);
    expect(score("qoj", 4, 279, 131)).toBe(2200);
    expect(score("qoj", 4, 77, 77)).toBe(1800);
  });

  it("separates hard problems and limits the increase", () => {
    expect(score("gym", 3, 3442, 281)).toBe(2100);
    expect(score("gym", 3, 1000, 20)).toBe(2400);
    expect(score("gym", 3, 1000, 1)).toBe(2600);
    expect(score("gym", 3, 10000, 0)).toBe(2700);
    expect(score("qoj", 4, 10000, 0)).toBe(3100);
  });

  it("keeps legacy estimates for invalid or small samples and other contest groups", () => {
    expect(score("qoj", 4, 3, 235, 235)).toBe(1500);
    expect(score("qoj", 4, 120, 100, 121)).toBe(1700);
    expect(score("qoj", 4, 19, 19)).toBe(1500);
    expect(score("gym", 3, 49, 0)).toBe(2300);
    expect(score("gym", 5, 1000, 0)).toBe(3100);
    expect(score(undefined, 4, 1000, 0)).toBe(2700);
    expect(trainingRatingSource("codeforces", "https://codeforces.com/contest/77")).toBeUndefined();
    expect(trainingRatingSource("codeforces", "https://codeforces.com/gym/100123")).toBe("gym");
    expect(trainingRatingSource("qoj", "https://qoj.ac/contest/1")).toBe("qoj");
  });

  it("never makes a problem harder when more teams solve it", () => {
    for (const source of ["gym", "qoj"] as const) {
      for (const stars of [3, 4]) {
        const values = Array.from({ length: 1001 }, (_, solves) => score(source, stars, 1000, solves));
        expect(values).toEqual(values.toSorted((a, b) => b - a));
      }
    }
  });
});
