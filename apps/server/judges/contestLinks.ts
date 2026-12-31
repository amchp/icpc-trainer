import { JUDGES } from "@icpc-trainer/shared";

export const FIRST_GYM_ID = 100000;

export function isGymContestId(id: number): boolean {
  return Number.isInteger(id) && id >= FIRST_GYM_ID && id <= 200000;
}

export function contestLink(judge: JUDGES, judgeId: string) {
  const id = encodeURIComponent(judgeId);
  switch (judge) {
    case JUDGES.Qoj: return `https://qoj.ac/contest/${id}`;
    case JUDGES.Codeforces: return `https://codeforces.com/${isGymContestId(Number(judgeId)) ? "gym" : "contest"}/${id}`;
  }
}
