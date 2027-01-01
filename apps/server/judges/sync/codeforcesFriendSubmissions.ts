import { type DatabaseService } from "@icpc-trainer/db";
import { JUDGES } from "@icpc-trainer/shared";
import { Effect } from "effect";

import { upsertExistingContestParticipations } from "../contestParticipation.js";
import { codeforcesContestParticipations } from "../contestFinder/codeforces.js";
import { syncUserSubmissions, type SyncUser } from "./persistence.js";
import { fetchCodeforcesSubmissionHistory } from "./submissionHistory.js";

export const syncCodeforcesFriendSubmissions = (
  database: DatabaseService,
  friend: SyncUser,
  getSubmissions: Parameters<typeof fetchCodeforcesSubmissionHistory>[2]
) => Effect.gen(function* () {
  const history = yield* fetchCodeforcesSubmissionHistory(database, friend, getSubmissions, "friend");
  const result = yield* syncUserSubmissions(database, "codeforces", JUDGES.Codeforces, friend, {
    queueMissingSubmissions: false,
    userSubmissions: history.submissions
  });
  // Rebuild from local history so incremental pages never replace earlier participation.
  yield* upsertExistingContestParticipations(database, "codeforces", JUDGES.Codeforces,
    codeforcesContestParticipations(friend, history.participation));
  return { ...result, fetched: history.fetched, skipped: result.skipped + history.skipped };
});
