import { type DatabaseService } from "@icpc-trainer/db";
import { JUDGES } from "@icpc-trainer/shared";
import { Effect } from "effect";

import { getContestFinderCatalog } from "../contestFinder/index.js";
import { upsertExistingContestParticipations } from "../contestParticipation.js";
import { codeforcesContestParticipations } from "../contestFinder/codeforces.js";
import { syncUserSubmissions, type SyncUser } from "./persistence.js";
import { fetchCodeforcesSubmissionHistory } from "./submissionHistory.js";

export const syncCodeforcesFriendSubmissions = (
  database: DatabaseService,
  friend: SyncUser,
  getSubmissions: Parameters<typeof fetchCodeforcesSubmissionHistory>[2]
) => Effect.gen(function* () {
  const history = yield* fetchCodeforcesSubmissionHistory(database, friend, getSubmissions);
  const result = yield* syncUserSubmissions(database, "codeforces", JUDGES.Codeforces, friend, {
    queueMissingSubmissions: false,
    userSubmissions: history.submissions
  });
  const catalog = yield* getContestFinderCatalog(database, "codeforces", JUDGES.Codeforces);
  // Rebuild from local history so incremental pages never replace earlier participation.
  yield* upsertExistingContestParticipations(database, "codeforces", JUDGES.Codeforces,
    codeforcesContestParticipations(friend, history.submissions, catalog));
  return { ...result, fetched: history.fetched };
});
