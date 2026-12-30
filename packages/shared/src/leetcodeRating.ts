export const leetcodeDifficulties = ["EASY", "MEDIUM", "HARD"] as const;
export type LeetcodeDifficulty = typeof leetcodeDifficulties[number];

export function defaultLeetcodeRating(difficulty?: LeetcodeDifficulty | null) {
  return difficulty === "EASY" ? 400 : difficulty === "HARD" ? 2000 : 1200;
}
