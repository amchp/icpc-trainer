import type { ExistingContestParticipationInput } from "../contestParticipation.js";
import type { JudgeSubmission } from "../judges.js";
import type { SyncUser } from "../sync/sync.js";

// upsertExistingContestParticipations already resolves just these contest IDs
// and skips unknown contests. Friends never need to read the complete catalog.
export const codeforcesContestParticipations = (
  user: SyncUser,
  submissions: readonly JudgeSubmission[]
): readonly ExistingContestParticipationInput[] => {
  const byContest = new Map<string, JudgeSubmission[]>();
  for (const submission of submissions) {
    if (submission.judgeContestId === undefined) continue;
    const entries = byContest.get(submission.judgeContestId) ?? [];
    entries.push(submission);
    byContest.set(submission.judgeContestId, entries);
  }
  return [...byContest].map(([contestJudgeId, submissions]) => ({ user, contestJudgeId, submissions }));
};
