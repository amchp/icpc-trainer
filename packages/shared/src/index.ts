export * from "./enum.js";

export const APP_NAME = "ICPC Trainer";
export const APP_SERVICE_ID = "icpc-trainer";

export interface HealthStatus {
  readonly ok: true;
  readonly service: typeof APP_SERVICE_ID;
  readonly database: "ok";
  readonly timestamp: string;
}
export * from "./problemLink.js";
export * from "./solveTimes.js";
export * from "./practiceLevel.js";

export const JOURNAL_MISTAKES = ["missedCase", "misread", "approach", "bug", "time"] as const;
export const JOURNAL_REASONS = [...JOURNAL_MISTAKES, "editorial", "smooth"] as const;
export type JournalReason = typeof JOURNAL_REASONS[number];

export const MIN_UPSOLVING_TEAMS = 8;
export * from "./revisit.js";
export * from "./leetcodeRating.js";
