import { type RevisitState, type JournalReason, APP_LOCALE_VALUES, JUDGES, LEARNING_PROGRESS_STATUSES, SUBMISSION_STATUSES, USER_TYPES, UPSOLVING_MANUAL_PROBLEM_STATUSES, UPSOLVING_PROBLEM_STATUSES } from "@icpc-trainer/shared";
import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const enumValues = <T extends Record<string, string>>(values: T): [T[keyof T], ...T[keyof T][]] =>
  Object.values(values) as [T[keyof T], ...T[keyof T][]];

const timestamps = {
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull()
};

export const healthChecks = sqliteTable("health_checks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ...timestamps
});

export const appUsers = sqliteTable("app_users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  clerkUserId: text("clerk_user_id").notNull(),
  primaryEmail: text("primary_email"),
  displayName: text("display_name"),
  imageUrl: text("image_url"),
  preferredLocale: text("preferred_locale", { enum: [...APP_LOCALE_VALUES] }),
  ...timestamps
}, (table) => [
  uniqueIndex("app_users_clerk_user_id_unique").on(table.clerkUserId)
]);

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  username: text("username").notNull(),
  judge: text("judge", { enum: enumValues(JUDGES) }).notNull(),
  ...timestamps
}, (table) => [
  uniqueIndex("users_username_judge_unique").on(sql`lower(${table.username})`, table.judge),
  index("users_judge_id_idx").on(table.judge, table.id)
]);

export const appUserJudgeUsers = sqliteTable("app_user_judge_users", {
  appUserId: integer("app_user_id").references(() => appUsers.id).notNull(),
  userId: integer("user_id").references(() => users.id).notNull(),
  role: text("role", { enum: enumValues(USER_TYPES) }).notNull(),
  ...timestamps
}, (table) => [
  primaryKey({ columns: [table.appUserId, table.userId] }),
  index("app_user_judge_users_app_role_idx").on(table.appUserId, table.role),
  index("app_user_judge_users_user_idx").on(table.userId)
]);

export const classMembers = sqliteTable("class_members", {
  userId: integer("user_id").references(() => users.id).primaryKey().notNull(),
  addedByAppUserId: integer("added_by_app_user_id").references(() => appUsers.id).notNull(),
  ...timestamps
});

// Retain fetched submissions independently of imported contest problems for incremental sync.
export const judgeSubmissionHistory = sqliteTable("judge_submission_history", {
  userId: integer("user_id").references(() => users.id).notNull(),
  judgeId: text("judge_id").notNull(),
  judgeContestId: text("judge_contest_id"),
  judgeProblemId: text("judge_problem_id").notNull(),
  problemName: text("problem_name").notNull(),
  status: text("status", { enum: enumValues(SUBMISSION_STATUSES) }).notNull(),
  submittedAt: integer("submitted_at", { mode: "timestamp_ms" }).notNull(),
  isPractice: integer("is_practice", { mode: "boolean" }).notNull().default(false),
  virtualStartSeconds: integer("virtual_start_seconds"),
  virtualTeamId: integer("virtual_team_id"),
  isPending: integer("is_pending", { mode: "boolean" }).notNull().default(false)
}, (table) => [
  primaryKey({ columns: [table.userId, table.judgeId] }),
  index("history_user_contest_idx").on(table.userId, table.judgeContestId),
  index("history_user_time_idx").on(table.userId, table.submittedAt)
]);

export const learningProgress = sqliteTable("learning_progress", {
  appUserId: integer("app_user_id").references(() => appUsers.id).notNull(),
  guideId: text("guide_id").notNull(),
  status: text("status", { enum: enumValues(LEARNING_PROGRESS_STATUSES) }).notNull(),
  startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
  completedAt: integer("completed_at", { mode: "timestamp_ms" }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull()
}, (table) => [
  primaryKey({ columns: [table.appUserId, table.guideId] }),
  index("learning_progress_app_status_idx").on(table.appUserId, table.status)
]);

export const contests = sqliteTable("contests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  judgeId: text("judge_id").notNull(),
  judge: text("judge", { enum: enumValues(JUDGES) }).notNull(),
  name: text("name").notNull(),
  link: text("link").notNull(),
  participants: integer("participants"),
  durationSeconds: integer("duration_seconds"),
  stars: integer("stars"),
  ...timestamps
}, (table) => [
  uniqueIndex("contests_judge_id_judge_unique").on(table.judgeId, table.judge),
  index("contests_judge_idx").on(table.judge),
  index("contests_updated_name_idx").on(table.updatedAt, table.name),
  index("contests_name_idx").on(table.name)
]);

export const problems = sqliteTable("problems", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  judgeId: text("judge_id").notNull(),
  judge: text("judge", { enum: [...enumValues(JUDGES), "private"] }).notNull(),
  name: text("name").notNull().default(""),
  link: text("link").notNull(),
  contestId: integer("contest_id").references(() => contests.id),
  appUserId: integer("app_user_id").references(() => appUsers.id, { onDelete: "cascade" }),
  privateContest: text("private_contest"),
  privateContestName: text("private_contest_name"),
  privateTags: text("private_tags", { mode: "json" }).$type<string[]>(),
  completed: integer("completed", { mode: "boolean" }).notNull().default(false),
  difficulty: text("difficulty", { enum: ["easy", "medium", "hard"] }),
  solves: integer("solves").notNull(),
  solvePercentage: integer("solve_percentage").notNull().default(0),
  rating: integer("rating").notNull(),
  ...timestamps
}, (table) => [
  check("problem_visibility", sql`(
    (app_user_id IS NULL AND contest_id IS NOT NULL AND judge <> 'private' AND private_contest_name IS NULL
      AND private_contest IS NULL AND private_tags IS NULL AND completed = 0 AND difficulty IS NULL)
    OR (app_user_id IS NOT NULL AND contest_id IS NULL AND judge = 'private'
      AND (completed = 1 OR difficulty IS NULL))
  )`),
  index("problems_owner_idx").on(table.appUserId, table.id).where(sql`${table.appUserId} is not null`),
  uniqueIndex("problems_judge_id_judge_unique").on(table.judgeId, table.judge),
  index("problems_contest_id_idx").on(table.contestId),
  index("problems_solve_percentage_idx").on(table.solvePercentage),
  index("problems_rating_idx").on(table.rating),
  index("problems_judge_rating_idx").on(table.judge, table.rating)
]);

export const problemTags = sqliteTable("problem_tags", {
  problemId: integer("problem_id").references(() => problems.id).notNull(),
  tag: text("tag").notNull()
}, (table) => [
  primaryKey({ columns: [table.problemId, table.tag] }),
  index("problem_tags_tag_idx").on(table.tag)
]);

// Manual problem status is owned by the App User, independently of Judge Submissions.
export const appUserProblemReviews = sqliteTable("app_user_problem_reviews", {
  appUserId: integer("app_user_id").references(() => appUsers.id).notNull(),
  problemId: integer("problem_id").references(() => problems.id).notNull(),
  status: text("status", { enum: [...UPSOLVING_MANUAL_PROBLEM_STATUSES] }).notNull().default(UPSOLVING_PROBLEM_STATUSES.ReviewLater),
  ...timestamps
}, (table) => [
  primaryKey({ columns: [table.appUserId, table.problemId] })
]);

export const problemJournal = sqliteTable("problem_journal", {
  appUserId: integer("app_user_id").references(() => appUsers.id, { onDelete: "cascade" }).notNull(),
  problemId: integer("problem_id").references(() => problems.id, { onDelete: "cascade" }).notNull(),
  context: text("context", { enum: ["solo", "team"] }).notNull(),
  reasons: text("reasons", { mode: "json" }).$type<JournalReason[]>().notNull(),
  tags: text("tags", { mode: "json" }).$type<string[]>().notNull(),
  note: text("note").notNull(),
  revisit: text("revisit", { mode: "json" }).$type<RevisitState & { previous?: RevisitState | null }>(),
  ...timestamps
}, (table) => [
  primaryKey({ columns: [table.appUserId, table.problemId] })
]);

export const submissions = sqliteTable("submissions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  judgeId: text("judge_id").notNull(),
  judge: text("judge", { enum: enumValues(JUDGES) }).notNull(),
  problemId: integer("problem_id").references(() => problems.id).notNull(),
  userId: integer("user_id").references(() => users.id).notNull(),
  status: text("status", { enum: enumValues(SUBMISSION_STATUSES) }).notNull(),
  submittedAt: integer("submitted_at", { mode: "timestamp_ms" }).notNull(),
  ...timestamps
}, (table) => [
  uniqueIndex("submissions_judge_id_judge_user_unique").on(table.judgeId, table.judge, table.userId),
  // Problem-first serves per-Problem status lookups; status-first serves the Leaderboard's first-AC scan.
  index("submissions_problem_user_status_idx").on(table.problemId, table.userId, table.status),
  index("submissions_user_time_idx").on(table.userId, table.submittedAt),
  index("submissions_user_judge_idx").on(table.userId, table.judge),
  index("submissions_status_user_problem_submitted_idx").on(
    table.status,
    table.userId,
    table.problemId,
    table.submittedAt
  )
]);

// A public refresh can only verify already mapped attempts. It must never
// establish a pagination boundary for authenticated judge syncs.
export const contestSubmissionModes = sqliteTable("contest_submission_modes", {
  submissionId: integer("submission_id").primaryKey().references(() => submissions.id, { onDelete: "cascade" }),
  mode: text("mode", { enum: ["CONTESTANT", "VIRTUAL", "PRACTICE", "OUT_OF_COMPETITION"] }).notNull(),
  virtualStartSeconds: integer("virtual_start_seconds"),
  virtualTeamId: integer("virtual_team_id"),
  checkedAt: integer("checked_at").notNull()
});

export const userContestStates = sqliteTable("user_contest_states", {
  userId: integer("user_id").references(() => users.id).notNull(),
  contestId: integer("contest_id").references(() => contests.id).notNull(),
  submissionCount: integer("submission_count").notNull(),
  acceptedCount: integer("accepted_count").notNull(),
  distinctProblemCount: integer("distinct_problem_count").notNull().default(0),
  practiceOnly: integer("practice_only", { mode: "boolean" }).notNull().default(false),
  simulated: integer("simulated", { mode: "boolean" }).notNull().default(false),
  lastSubmissionAt: integer("last_submission_at", { mode: "timestamp_ms" }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull()
}, (table) => [
  primaryKey({ columns: [table.userId, table.contestId] }),
  index("user_contest_states_contest_simulated_idx").on(table.contestId, table.simulated),
  index("user_contest_states_user_simulated_idx").on(table.userId, table.simulated),
  index("user_contest_states_user_submission_idx").on(table.userId, table.submissionCount)
]);

export const providerCredentials = sqliteTable("provider_credentials", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  appUserId: integer("app_user_id").references(() => appUsers.id).notNull(),
  provider: text("provider").notNull(),
  providerUserKey: text("provider_user_key").notNull(),
  credentialType: text("credential_type").notNull(),
  expiredAt: integer("expired_at", { mode: "timestamp_ms" }),
  allowQojCatalogSync: integer("allow_qoj_catalog_sync", { mode: "boolean" }).notNull().default(false),
  encryptedPayload: text("encrypted_payload").notNull(),
  lastValidatedAt: integer("last_validated_at", { mode: "timestamp_ms" }),
  ...timestamps
}, (table) => [
  uniqueIndex("provider_credentials_provider_user_type_unique").on(
    table.appUserId,
    table.provider,
    table.providerUserKey,
    table.credentialType
  )
]);

// Snapshots belong to the canonical judge handle, never to a viewer's roster.
export const problemProgress = sqliteTable("problem_progress", {
  userId: integer("user_id").references(() => users.id).primaryKey(),
  revision: integer("revision").notNull(),
  builtRevision: integer("built_revision"),
  bits: text("bits")
});

export const trainingVersions = sqliteTable("training_versions", {
  scope: text("scope").notNull(),
  owner: integer("owner").notNull(),
  token: text("token").notNull()
}, (table) => [primaryKey({ columns: [table.scope, table.owner] })]);

// Personal comparison counts only. Team identities and raw standings stay out of this cache.
export const upsolvingComparisons = sqliteTable("upsolving_comparisons", {
  appUserId: integer("app_user_id").references(() => appUsers.id, { onDelete: "cascade" }).notNull(),
  contestId: integer("contest_id").references(() => contests.id, { onDelete: "cascade" }).notNull(),
  profiles: text("profiles").notNull(),
  checkedAt: integer("checked_at").notNull(),
  counts: text("counts", { mode: "json" }).$type<{
    judgeId: string; total: number; teams: number; timed: number
  }[]>().notNull()
}, table => [primaryKey({ columns: [table.appUserId, table.contestId] })]);

// A standings import can precede catalog import. Keys are judge-local and
// independent of app accounts, profile submissions and personal simulations.
export const contestFields = sqliteTable("contest_fields", {
  key: text("key").primaryKey(),
  source: text("source", { enum: ["cup", "gym", "regular"] }).notNull(),
  startedAt: integer("started_at").notNull(),
  duration: integer("duration").notNull(),
  format: text("format").notNull(),
  // Keep the archived comparison separate from an explicitly published Cup estimate.
  tasks: text("tasks", { mode: "json" }).$type<{
    id: string; rating: number | null; publishedRating?: number
  }[]>().notNull(),
  revision: text("revision").notNull(),
  capturedAt: integer("captured_at").notNull()
});

export const fieldEntries = sqliteTable("field_entries", {
  field: text("field").references(() => contestFields.key, { onDelete: "cascade" }).notNull(),
  // Sorted canonical Judge User IDs identify an exact party. Cup accounts are
  // a single team proxy and are always analyzed separately from individuals.
  roster: text("roster", { mode: "json" }).$type<number[]>().notNull(),
  rank: integer("rank").notNull(),
  score: integer("score").notNull(),
  penalty: integer("penalty").notNull(),
  mode: text("mode", { enum: ["official", "virtual"] }).notNull(),
  startedAt: integer("started_at").notNull(),
  officialChange: text("official_change", { mode: "json" })
    .$type<{ before: number; after: number; published: number }>(),
  points: text("points", { mode: "json" }).$type<number[]>(),
  // In task order. Null is unknown, false is unsolved, true is solved
  // without a clock and a number is elapsed seconds at acceptance.
  outcomes: text("outcomes", { mode: "json" }).$type<(number | boolean | null)[]>().notNull()
}, table => [primaryKey({ columns: [table.field, table.mode, table.roster] })]);

// Internal replay snapshots. Exact rosters and team proxies never feed solo history.
export const standingsRatings = sqliteTable("standings_ratings", {
  source: text("source", { enum: ["cup", "gym"] }).notNull(),
  model: text("model", { enum: ["baseline", "trial", "adaptive"] }).notNull(),
  duration: integer("duration").notNull(),
  roster: text("roster", { mode: "json" }).$type<number[]>().notNull(),
  rating: integer("rating").notNull(),
  games: integer("games").notNull(),
  ended: integer("ended").notNull()
}, table => [primaryKey({ columns: [table.source, table.model, table.duration, table.roster] })]);

// Published as one snapshot. CLIST IDs and ratings have no judge submission semantics.
export const leetcodeCatalog = sqliteTable("leetcode_catalog", {
  id: integer("id").primaryKey(),
  entries: text("entries", { mode: "json" }).$type<Array<{
    id: number;
    slug: string;
    name: string;
    rating: number | null;
    // Older snapshots omit this field. Null means CLIST provides no usable contest counts.
    contestStats?: { accepted: number; total: number } | null;
  }>>().notNull(),
  checkedAt: integer("checked_at").notNull(),
  reconciledAt: integer("reconciled_at").notNull()
});

// Pasted solves survive a CLIST disconnect and never create user-authored problems.
export const leetcodeImports = sqliteTable("leetcode_imports", {
  appUserId: integer("app_user_id").notNull().references(() => appUsers.id, { onDelete: "cascade" }),
  slug: text("slug").notNull(),
  fallbackRating: integer("fallback_rating").notNull()
}, table => [primaryKey({ columns: [table.appUserId, table.slug] })]);

// CLIST IDs survive title/slug changes and snapshot replacements.
export const leetcodeProblemReviews = sqliteTable("leetcode_problem_reviews", {
  appUserId: integer("app_user_id").notNull().references(() => appUsers.id, { onDelete: "cascade" }),
  clistId: integer("clist_id").notNull(),
  status: text("status", { enum: [...UPSOLVING_MANUAL_PROBLEM_STATUSES] }).notNull()
}, table => [primaryKey({ columns: [table.appUserId, table.clistId] })]);

type ClistSolve = { id: number; slug: string };

// Private CLIST evidence is scoped to the signed-in Trainer account.
export const leetcodeProgress = sqliteTable("leetcode_progress", {
  appUserId: integer("app_user_id").primaryKey().references(() => appUsers.id, { onDelete: "cascade" }),
  username: text("username").notNull(),
  encryptedKey: text("encrypted_key"),
  solves: text("solves", { mode: "json" }).$type<ClistSolve[]>().notNull(),
  reviewed: integer("reviewed", { mode: "boolean" }).notNull().default(false),
  pending: text("pending", { mode: "json" }).$type<{ solves: ClistSolve[]; total: number }>(),
  checkedAt: integer("checked_at").notNull(),
  attemptedAt: integer("attempted_at").notNull(),
  failed: integer("failed", { mode: "boolean" }).notNull()
});

// Freeze the personal rating boundary on first practice import, including
// a zero boundary when the viewer has no contest-based estimate yet.
export const practiceImports = sqliteTable("practice_imports", {
  appUserId: integer("app_user_id").references(() => appUsers.id, { onDelete: "cascade" }).notNull(),
  contestId: integer("contest_id").references(() => contests.id, { onDelete: "cascade" }).notNull(),
  cutoff: integer("cutoff").notNull()
}, table => [primaryKey({ columns: [table.appUserId, table.contestId] })]);

// A missing row or null identifier means analytics is off.
export const analyticsPreferences = sqliteTable("analytics_preferences", {
  appUserId: integer("app_user_id").primaryKey().references(() => appUsers.id, { onDelete: "cascade" }),
  distinctId: text("distinct_id"),
  version: integer("version").notNull(),
  changedAt: integer("changed_at", { mode: "timestamp_ms" }).notNull(),
  entered: integer("entered", { mode: "boolean" }).notNull().default(false)
});

export const schema = {
  analyticsPreferences,
  practiceImports,
  leetcodeProblemReviews,
  leetcodeImports,
  leetcodeProgress,
  leetcodeCatalog,

  upsolvingComparisons,
  standingsRatings,
  contestFields,
  fieldEntries,
  problemProgress,
  trainingVersions,
  healthChecks,
  appUsers,
  users,
  appUserJudgeUsers,
  classMembers,
  judgeSubmissionHistory,
  contestSubmissionModes,
  learningProgress,
  contests,
  problems,
  problemTags,
  appUserProblemReviews,
  problemJournal,
  submissions,
  userContestStates,
  providerCredentials
};
