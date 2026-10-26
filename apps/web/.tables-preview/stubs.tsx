import { QueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";

const params = new URLSearchParams(window.location.search);
export function Link({ children, to, className, activeProps: _a, ...rest }: any) { return <a href={`?path=${to}`} className={className} {...rest}>{children}</a>; }
export function useNavigate() { return () => undefined; }
export function useRouterState({ select }: any) { return select({ location: { pathname: "/find-problems" } }); }
export function useParams() { return {}; }
export function useSearch() { return {}; }
export function useAuth() { return { isSignedIn: true, userId: "preview" }; }
export function SignInButton({ children }: { children: ReactNode }) { return <>{children}</>; }

const tagPool = ["greedy", "math", "dp", "graphs", "implementation", "binary search", "constructive algorithms", "data structures", "strings", "sortings", "number theory", "trees"];
const names = ["Two Arrays", "Permutation Game", "Make It Increasing", "Tree Queries", "Minimum Cost Path", "Balanced Brackets", "Lucky Numbers", "Grid Walk", "XOR Sum", "Segment Painting", "Robot on Board", "Prefix Flip"];
const statuses = ["new", "new", "new", "upsolved", "attempted", "in_progress", "review_later", "solved"] as const;
const catalogRows = Array.from({ length: 60 }, (_, i) => ({
  contestName: `Codeforces Round ${900 + i} (Div. ${1 + (i % 3)})`,
  contestLink: "https://codeforces.com",
  problemJudgeId: `${1900 + i}${"ABCDEF"[i % 6]}`,
  problemName: names[i % names.length]!,
  problemLink: "https://codeforces.com",
  rating: 800 + ((i * 300) % 2200),
  solvePercentage: (i * 37) % 100,
  friendSolvedCount: i % 5,
  tags: tagPool.filter((_, j) => (i + j) % 5 === 0).slice(0, 1 + (i % 4)),
  status: i % 4 === 0 ? statuses[i % statuses.length] : undefined
}));
const upsolvingRows = Array.from({ length: 12 }, (_, i) => ({
  contestName: i % 2 ? "2024 ICPC Latin America Regional" : `Codeforces Round ${700 + i}`,
  judge: i % 2 ? "qoj" : "codeforces",
  problemJudgeId: i % 2 ? `${8000 + i}` : `${1700 + i}${"ABCD"[i % 4]}`,
  problemName: names[(i + 3) % names.length]!,
  problemLink: "https://codeforces.com",
  solvePercentage: (i * 13) % 100,
  rating: 1200 + i * 100,
  friendSolvedCount: i % 3,
  status: statuses[3 + (i % 5)],
  tags: tagPool.slice(i % 6, (i % 6) + 2)
}));
const contests = Array.from({ length: 8 }, (_, i) => ({ id: i, judge: i % 3 ? "codeforces" : "qoj", judgeId: `${2000 + i}`, name: i % 3 ? `Codeforces Round ${2000 + i} (Div. 2)` : `2023 ICPC Regional ${i}`, link: "#", problemCount: 10, solvedCount: i, averageSolvePercentage: 30, updatedAt: "" }));
const finder = Array.from({ length: 14 }, (_, i) => ({ id: 100 + i, judge: i % 4 ? "codeforces" : "qoj", judgeId: `${1500 + i}`, name: i % 4 ? `Educational Codeforces Round ${150 + i}` : `2022 ICPC Asia Regional ${i}`, link: "#", participants: 1000 + i * 50, stars: null, friendCount: (i * 7) % 5, handles: ["tourist", "jiangly"].slice(0, (i % 3)) }));
const delay = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), 50));
export const trpc = {
  findProblems: { overview: { query: () => delay({ rows: catalogRows, tags: [], ratingRange: { min: 800, max: 3000 } }) } },
  upsolving: { overview: { query: () => delay({ rows: upsolvingRows, contests, summary: { contestCount: 0, problemCount: 0, solvedCount: 0, attemptedCount: 0 } }) }, setProblemStatus: { mutate: async () => undefined } },
  contestFinder: { overview: { query: () => delay({ contests: finder }) } }
};
export function useConnectedJudges() { return { status: "ready", connectedJudges: [{ id: "codeforces", label: "Codeforces" }], hasConnectedJudge: true }; }
export function useFriendSubmissionSync() { return { states: [] }; }
export function useToaster() { return { warning: () => undefined, success: () => undefined, error: () => undefined, info: () => undefined }; }
export const queryClient = new QueryClient();
