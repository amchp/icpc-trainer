import { QueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

const params = new URLSearchParams(window.location.search);
const hrefFor = (to: string) => { const next = new URLSearchParams(params); next.set("path", to); return `?${next}`; };

export function Link({ children, to, className, onClick, activeProps: _a, ...rest }: any) {
  return <a href={hrefFor(to)} className={className} onClick={onClick} {...rest}>{children}</a>;
}
export function useNavigate() { return ({ to }: { to: string }) => { window.location.search = hrefFor(to); }; }
export function useRouterState({ select }: any) { return select({ location: { pathname: params.get("path") ?? "/find-problems" } }); }
export function useParams() { return {}; }

export function useAuth() { return { isSignedIn: params.get("guest") !== "1", userId: "preview-user" }; }
export function SignInButton({ children }: { children: ReactNode }) { return <>{children}</>; }
function UserButtonImpl({ children }: { children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button type="button" aria-label="User menu" onClick={() => setOpen(!open)} className="size-8 rounded-full bg-gradient-to-br from-blue-400 to-violet-500" />
      {open ? <div className="absolute right-0 top-10 z-50 grid w-56 gap-1 rounded-xl border border-zinc-200 bg-white p-2 text-sm text-zinc-800 shadow-xl">{children}</div> : null}
    </div>
  );
}
export const UserButton = Object.assign(UserButtonImpl, {
  MenuItems: ({ children }: { children: ReactNode }) => <>{children}</>,
  Action: ({ label, labelIcon, onClick }: any) => <button type="button" className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-zinc-100" onClick={onClick}>{labelIcon}{label}</button>
});

const rows = [
  ...Array.from({ length: 3 }, () => ({ status: "in_progress" })),
  ...Array.from({ length: 4 }, () => ({ status: "review_later" })),
  { status: "solved" }
];
const contests = [
  { id: 1, name: "2024 ICPC Latin America Regional", solvedCount: 7, problemCount: 13 },
  { id: 2, name: "Codeforces Round 975 (Div. 1)", solvedCount: 3, problemCount: 6 },
  { id: 3, name: "2023 NERC Northern Eurasia Finals", solvedCount: 5, problemCount: 12 },
  { id: 4, name: "Older contest", solvedCount: 1, problemCount: 10 }
];
const noJudge = params.get("nojudge") === "1";
export const trpc = {
  upsolving: { overview: { query: async () => ({ rows: noJudge ? [] : rows, contests: noJudge ? [] : contests }) } },
  account: { dataStatus: { query: async () => ({ hasSyncedContests: true, syncedContestJudges: params.get("attention") === "1" ? ["codeforces", "qoj"] : ["codeforces"] }) } }
};

export function useConnectedJudges() {
  const connectedJudges = noJudge ? [] : [{ id: "codeforces", label: "Codeforces" }];
  return { status: "ready", connectedJudges, hasConnectedJudge: connectedJudges.length > 0 };
}
export function useSync() { return { status: params.get("sync") ?? "idle", startSync: () => undefined }; }
export function useLearningProgress() {
  return { isLoading: false, data: [
    { guideId: "introduction", status: "completed" },
    { guideId: "programming-fundamentals", status: "completed" },
    { guideId: "time-complexity", status: "completed" },
    { guideId: "data-structures", status: "in_progress" }
  ] };
}
export function useToaster() { return { warning: () => undefined, success: () => undefined, error: () => undefined, info: () => undefined }; }
export const queryClient = new QueryClient();
