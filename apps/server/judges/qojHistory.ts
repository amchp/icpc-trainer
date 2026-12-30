import { SUBMISSION_STATUSES as Verdict } from "@icpc-trainer/shared";
import type { JudgeSubmission } from "./judges.js";

const verdicts = new Map([
  ["AC", Verdict.AC], ["WA", Verdict.WA], ["RE", Verdict.RTE], ["TL", Verdict.TLE],
  ["ML", Verdict.MLE], ["TLE", Verdict.TLE], ["MLE", Verdict.MLE], ["RTE", Verdict.RTE]
]);

const text = (s = "") => s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
const rows = (html: string) => html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) ?? [];
function timestamp(html: string) {
  const value = /\bdatetime="(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-]\d\d:\d\d))"/i.exec(html)?.[1];
  return value ? Date.parse(value) : NaN;
}

// The global submitter feed has absolute times even when the contest tab
// shows only a relative clock. Profile "tried" markers are not verdicts.
export function parseQojHistory(html: string, handle: string, page: number) {
  const records: JudgeSubmission[] = [];
  const selected = /<input\b[^>]*name="submitter"[^>]*value="([^"]*)"/i.exec(html)?.[1];
  if (selected?.toLowerCase() !== handle.toLowerCase()) throw Error("Unexpected QOJ submitter filter");
  const ids: string[] = [];
  for (const row of rows(html)) {
    const cells = row.match(/<td\b[^>]*>[\s\S]*?<\/td>/gi);
    if (!cells) continue;
    const id = /href="\/submission\/(\d+)"/.exec(cells[0] ?? "")?.[1];
    if (!id) continue;
    const author = text(/<span[^>]*class="uoj-username"[^>]*>([^<]+)<\/span>/.exec(cells[2] ?? "")?.[1]);
    if (author?.toLowerCase() !== handle.toLowerCase()) throw Error("Unexpected QOJ submission owner");
    ids.push(id);
    const task = /href="\/(?:contest\/(\d+)\/)?problem\/(\d+)"/.exec(cells[1] ?? "");
    const time = timestamp(cells.at(-1) ?? "");
    const verdict = verdicts.get(text(cells[3]).split(" ")[0]!);
    if (!task?.[2] || !verdict || !Number.isFinite(time)) continue;
    records.push({
      judgeId: id, judgeProblemId: task[2], judgeContestId: task[1],
      problemName: text(cells[1]).replace(/^#\d+\.\s*/, ""), submittedAt: new Date(time), verdict
    });
  }
  const more = [...html.matchAll(/href="\/submissions\?[^"]*?\bpage=(\d+)(?:&[^"]*)?"/g)]
    .some(m => Number(m[1]) === page + 1);
  return { records, ids, more };
}

export function virtualStart(html: string, contestId: string) {
  const section = html.split(/Virtual Participations/i)[1]?.split("</table>")[0];
  const matches = rows(section ?? "").filter(row => row.includes(`href="/contest/${contestId}"`));
  if (matches.length !== 1) return undefined;
  const ms = timestamp(matches[0]!);
  return Number.isFinite(ms) ? ms / 1000 : undefined;
}

export function contestDurations(html: string) {
  const durations = new Map<string, number>();
  for (const row of rows(html)) {
    const id = /href=["'][^"']*\/contest\/(\d+)(?:[?#][^"']*)?["']/i.exec(row)?.[1];
    if (!id) continue;
    const value = text(row.split("</td>")[2]);
    const m = /^(?:(\d+) hours?\s*)?(?:(\d+) minutes?)?$/.exec(value);
    if (!m) continue;
    const seconds = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60;
    if (Number.isSafeInteger(seconds) && seconds > 0) durations.set(id, seconds);
  }
  return durations;
}
