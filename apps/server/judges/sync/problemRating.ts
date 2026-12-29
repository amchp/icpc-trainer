type ContestStar = 1 | 2 | 3 | 4 | 5;

export const CONTEST_STAR_BASE_RATINGS: Record<ContestStar, number> = {
  1: 800,
  2: 1200,
  3: 1600,
  4: 2000,
  5: 2400
};

interface EstimateProblemRatingInput {
  readonly stars: number;
  readonly participants: number;
  readonly solves: number;
  readonly maxSolvesInContest: number;
}

interface EstimateSolvePercentageInput {
  readonly participants: number;
  readonly solves: number;
  readonly maxSolvesInContest: number;
}

const isContestStar = (value: number): value is ContestStar =>
  Number.isInteger(value) && value >= 1 && value <= 5;

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

const roundToNearestHundred = (value: number): number =>
  Math.round(value / 100) * 100;

const solveDenominator = (participants: number, maxSolvesInContest: number): number =>
  Math.max(participants, maxSolvesInContest);

export const estimateSolvePercentage = ({
  participants,
  solves,
  maxSolvesInContest
}: EstimateSolvePercentageInput): number => {
  const denominator = solveDenominator(participants, maxSolvesInContest);

  if (denominator <= 0) {
    return 0;
  }

  return Math.round(clamp(solves / denominator, 0, 1) * 100);
};

export const estimateProblemRating = ({
  stars,
  participants,
  solves,
  maxSolvesInContest
}: EstimateProblemRatingInput): number => {
  if (!isContestStar(stars)) {
    return 0;
  }

  const denominator = solveDenominator(participants, maxSolvesInContest);

  if (denominator <= 0) {
    return 0;
  }

  const base = CONTEST_STAR_BASE_RATINGS[stars];
  const solveRate = clamp(solves / denominator, 0.01, 0.99);
  const rawRating = base + 400 * Math.log10((1 - solveRate) / solveRate);
  const boundedRating = clamp(rawRating, base - 500, base + 700);

  return roundToNearestHundred(boundedRating);
};

export const estimateContestStarsFromName = (name: string): number => {
  if (/\bworld\s+finals\b/i.test(name)) {
    return 5;
  }

  if (/\b(?:icpc|cerc|regional)\b/i.test(name)) {
    return 4;
  }

  return 0;
};

// Regular Codeforces rounds keep their catalog ratings, even on a contest refetch.
export const trainingRatingSource = (judge: string, contestLink: string | undefined) => {
  if (judge === "qoj") return "qoj";
  if (judge === "codeforces" && contestLink?.startsWith("https://codeforces.com/gym/")) return "gym";
  return undefined;
};

// Frozen fit over 110 matched four-star problems in nine Gym/QOJ contests.
// Recompute from counts, never from a previously adjusted database rating.
export const estimateTrainingRating = (
  input: EstimateProblemRatingInput,
  source: ReturnType<typeof trainingRatingSource>
): number => {
  const legacy = estimateProblemRating(input);
  const { stars, solves, participants, maxSolvesInContest } = input;
  if (!source || (stars !== 3 && stars !== 4) || !Number.isSafeInteger(participants) ||
      participants < 20 || !Number.isSafeInteger(solves) || solves < 0 ||
      solves > participants || maxSolvesInContest > participants) return legacy;

  const base = CONTEST_STAR_BASE_RATINGS[stars];
  const offset = 400 * Math.log10((participants - solves + 2) / (solves + 2));
  let baseline = legacy;
  if (source === "qoj" && stars === 4 && legacy < 2400) {
    const smoothed = roundToNearestHundred(base + clamp(offset, -500, 700));
    const calibrated = 2174.231512607722 + 0.7002851329025516 * (smoothed - base);
    baseline = roundToNearestHundred(clamp(calibrated, 1500, 2400));
  }
  if (participants < 50) return baseline;

  // Wider trial: ease in the bonus, then retain 75% of the signal past the old cap.
  const lift = 100 * clamp((offset - 150) / 250, 0, 1);
  const extension = clamp((offset - 700) * 0.75, 0, 300);
  const wider = base + Math.min(offset, 700) + lift + extension;
  return Math.max(baseline, roundToNearestHundred(wider));
};
