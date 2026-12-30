import { leetcodeDifficulties, type LeetcodeDifficulty } from "@icpc-trainer/shared";

// The input is the body of a response the learner already has in their browser.
// Accept only known lists with per-problem solve evidence, never aggregate counts.
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function solvedSlugs(text: string) {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  if (!record(body) || !record(body.data) ||
    (body.errors != null && (!Array.isArray(body.errors) || body.errors.length))) return null;
  const data = body.data;
  const list = data.problemsetQuestionListV2 ?? data.problemsetQuestionList ?? data.questionList ?? data.userProgressQuestionList;
  if (!record(list) || !Array.isArray(list.questions)) return null;

  const solves = new Map<string, LeetcodeDifficulty | null>();
  let ignored = 0;
  for (const row of list.questions) {
    if (!record(row)) return null;
    const status = row.questionStatus ?? row.status;
    if (typeof status !== "string" || !/^(ac|solved|accepted)$/i.test(status)) {
      ignored++;
      continue;
    }
    if (typeof row.titleSlug !== "string" || row.titleSlug.length > 250 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.titleSlug)) return null;
    const difficulty = typeof row.difficulty === "string" ? row.difficulty.toUpperCase() : "";
    solves.set(row.titleSlug, leetcodeDifficulties.find(d => d === difficulty) ?? solves.get(row.titleSlug) ?? null);
  }
  const total = list.totalLength ?? list.totalNum ?? list.total;
  const count = list.questions.length;
  return {
    solves, ignored, count,
    total: typeof total === "number" && Number.isSafeInteger(total) && total >= count ? total : null,
    hasMore: list.hasMore === true
  };
}
