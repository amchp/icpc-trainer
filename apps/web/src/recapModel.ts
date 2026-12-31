import type { RecapSubmission } from "@icpc-trainer/api";

// Move between local midnights, including days when the UTC offset changes.
export function dayStart(time: number, offset = 0) {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset).getTime();
}

export function weekStart(time: number) {
  return dayStart(time, -((new Date(time).getDay() + 6) % 7));
}

export const dateInput = (time: number) =>
  new Date(time - new Date(time).getTimezoneOffset() * 60000).toISOString().slice(0, 10);

export function submissionUrl(row: RecapSubmission) {
  if (!/^\d+$/.test(row.id)) return undefined;
  if (row.judge === "qoj") return "https://qoj.ac/submission/" + row.id;
  if (!row.contestId || !/^\d+$/.test(row.contestId)) return undefined;
  const section = Number(row.contestId) >= 100000 ? "gym" : "contest";
  return "https://codeforces.com/" + section + "/" + row.contestId + "/submission/" + row.id;
}

const submissionKey = (a: RecapSubmission) => a.judge + "/" + a.id;

// One virtual team submission can be present in multiple selected handles' feeds.
export function timelineEvents(rows: RecapSubmission[]) {
  return [...Map.groupBy(rows, submissionKey)].map(([key, copies]) => {
    const row = copies[0]!;
    return { key, row, problemKey: row.judge + "/" + row.problemId,
      handles: [...new Set(copies.map(a => a.handle))].join(", ") };
  });
}

export type TimelineEvent = ReturnType<typeof timelineEvents>[number];

// Count each problem once, regardless of how often the team switched back to it.
export function problemCounts(events: TimelineEvent[]) {
  const problems = Map.groupBy(events, event => event.problemKey);
  const accepted = [...problems.values()].filter(attempts => attempts.some(a => a.row.status === "AC")).length;
  return { accepted, attempted: problems.size - accepted };
}

// Keep switches between problems in order. A new day always starts a new group.
export function groupAttempts(events: TimelineEvent[]) {
  const groups: { day: number; attempts: TimelineEvent[] }[] = [];
  for (const event of events) {
    const day = dayStart(event.row.time);
    const previous = groups.at(-1);
    if (previous?.day === day && previous.attempts[0]!.problemKey === event.problemKey) {
      previous.attempts.push(event);
    } else {
      groups.push({ day, attempts: [event] });
    }
  }
  return groups;
}
