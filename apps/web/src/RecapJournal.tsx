import type { RecapSubmission } from "@icpc-trainer/api";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, BookOpenCheck, Check, ChevronLeft, ChevronRight, NotebookPen, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Button, Input } from "./components/ui.js";
import Editor, { journalTags, type JournalProblem } from "./ProblemJournalDialog.js";
import { queryKeys, trainingStaleTime } from "./queryKeys.js";
import { trpc } from "./trpc.js";

const asSet = (ids: number[]) => new Set(ids);
function useJournalIds() {
  return useQuery({
    queryKey: queryKeys.journal, staleTime: trainingStaleTime, retry: false,
    queryFn: ({ signal }) => trpc.problemJournal.index.query(undefined, { signal }),
    select: asSet
  });
}

function journalProblem(row: RecapSubmission): JournalProblem | undefined {
  if (row.status !== "AC" || !row.solved || !row.editable || !row.catalogId || !row.link) return;
  return { id: row.catalogId, displayProblemName: row.problem || row.problemId,
    problemLink: row.link, contestName: null };
}

// All mounted weeks share one index subscription and one editor.
const JournalContext = createContext<{
  logged: Set<number> | undefined;
  start: (problem: JournalProblem) => void;
} | null>(null);

export function JournalProvider({ children }: { children: ReactNode }) {
  const { data: logged } = useJournalIds();
  const [problem, start] = useState<JournalProblem>();
  const value = useMemo(() => ({ logged, start }), [logged]);
  return <JournalContext value={value}>
    {children}
    {problem && <Editor problem={problem} onClose={() => start(undefined)} />}
  </JournalContext>;
}

export function JournalAction({ row }: { row: RecapSubmission }) {
  const { t } = useTranslation("training");
  const { logged, start } = useContext(JournalContext)!;
  const problem = journalProblem(row);
  if (!problem) return null;
  const saved = logged?.has(problem.id);
  const Icon = saved ? BookOpenCheck : NotebookPen;
  const label = t(saved ? "journal.edit" : "journal.add", { problem: problem.displayProblemName });
  return <Button variant="ghost" className={`size-9 shrink-0 p-0 ${saved ? "text-emerald-300" : "text-blue-300"}`}
    aria-label={label} title={label} aria-haspopup="dialog"
    onClick={() => start(problem)}>
    <Icon size={16} />
  </Button>;
}

type PageCursor = { offset: number; after: { id: number; solvedAt: number } | null };
const firstPage: PageCursor = { offset: 0, after: null };
const pendingKey = [...queryKeys.journal, "pending"] as const;
const ahead = 3;

function useJournalQueue() {
  const client = useQueryClient();
  const [position, setPosition] = useState<number | null>(null);
  const active = position !== null;
  const queue = useInfiniteQuery({
    queryKey: pendingKey,
    initialPageParam: firstPage,
    enabled: !active, retry: false, staleTime: trainingStaleTime, gcTime: 0, maxPages: ahead + 1,
    queryFn: async ({ pageParam: { offset, after }, signal }) => {
      const input = after ? { after, limit: offset === 1 ? ahead : 1 } : undefined;
      const page = await trpc.problemJournal.pending.query(input, { signal });
      return { ...page, offset };
    },
    getNextPageParam: (page): PageCursor | undefined => {
      const last = page.problems.at(-1);
      if (!last || page.problems.length >= page.total) return;
      return { offset: page.offset + page.problems.length, after: { id: last.id, solvedAt: last.solvedAt } };
    }
  });
  const { data, hasNextPage, fetchNextPage, isFetching, isFetchNextPageError } = queue;
  const last = data?.pages.at(-1);
  const count = last ? last.offset + last.total : 0;
  const loaded = last ? last.offset + last.problems.length : 0;
  const index = position ?? 0;
  const page = data?.pages.find(page => page.offset <= index && index < page.offset + page.problems.length);
  const problem = page?.problems[index - page.offset];
  // The first problem can open immediately while the next three load.
  // Each advance opens one slot. Never replace an in-flight request.
  useEffect(() => {
    if (hasNextPage && loaded <= index + ahead && !isFetching && !isFetchNextPageError) {
      void fetchNextPage({ cancelRefetch: false });
    }
  }, [hasNextPage, loaded, index, isFetching, isFetchNextPageError, fetchNextPage]);
  const close = useCallback(() => {
    // Start the next session with skipped problems still eligible. Avoid
    // refetching extra pages after progressing beyond the initial four.
    if (loaded > ahead + 1) void client.resetQueries({ queryKey: pendingKey });
    setPosition(null);
  }, [client, loaded]);
  useEffect(() => {
    if (active && index >= count) close();
  }, [active, index, count, close]);
  const advance = () => index + 1 >= count ? close() : setPosition(index + 1);
  return {
    count, active, problem, close, start: () => setPosition(0),
    loading: queue.isPending, error: queue.isError && !data, retry: queue.refetch,
    retryNext: isFetchNextPageError ? () => void fetchNextPage() : undefined,
    review: { position: index + 1, total: count, advance }
  };
}

export function RecapJournal() {
  const { t } = useTranslation("training");
  const { t: common } = useTranslation("common");
  const [library, setLibrary] = useState(false);
  const queue = useJournalQueue();
  const { count, error } = queue;
  useQuery({ ...journalTags, enabled: count > 0 });
  const label = error ? common("retry") : queue.loading ? common("loading") :
    count ? t("journal.startAll", { count }) : t("journal.caughtUp");
  return <div className="inline-flex">
    <span title={label}>
      <Button variant="secondary" className="h-8 gap-1.5 rounded-r-none px-2 text-xs text-blue-300"
        aria-haspopup="dialog" aria-label={error ? label : t("journal.title")} aria-description={label}
        disabled={!error && !count} onClick={() => error ? void queue.retry() : queue.start()}>
        <NotebookPen size={16} />
        {error ? label : <span className="hidden sm:inline">{t("journal.title")}</span>}
        {!error && count > 0 && <span className="tabular-nums">{count}</span>}
      </Button>
    </span>
    <Button variant="secondary" className="size-8 rounded-l-none border-l-0 p-0"
      aria-label={t("journal.library")} title={t("journal.library")} aria-haspopup="dialog" onClick={() => setLibrary(true)}>
      <BookOpen size={16} />
    </Button>
    {library && <JournalList onClose={() => setLibrary(false)} />}
    {queue.active && (queue.problem ?
      <Editor problem={queue.problem} review={queue.review} onClose={queue.close} /> :
      <QueueStatus retry={queue.retryNext} onClose={queue.close} />)}
  </div>;
}

function QueueStatus({ retry, onClose }: { retry: (() => void) | undefined; onClose: () => void }) {
  const { t } = useTranslation("common");
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} onCancel={onClose} aria-label={t("loading")}
    className="m-auto rounded-xl border border-zinc-700 bg-zinc-900 p-4 text-sm text-zinc-100 backdrop:bg-black/65">
    {retry ? <Button onClick={() => retry()}>{t("retry")}</Button> : <span role="status">{t("loading")}</span>}
    <Button variant="ghost" onClick={onClose}>{t("cancel")}</Button>
  </dialog>;
}

function JournalList({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation("training");
  const { t: common } = useTranslation("common");
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<JournalProblem>();
  const [missing, setMissing] = useState(false);
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const ids = useJournalIds();
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  useEffect(() => {
    if (text.trim() === search) return;
    const timeout = window.setTimeout(() => { setSearch(text.trim()); setOffset(0); }, 250);
    return () => window.clearTimeout(timeout);
  }, [text, search]);

  const input = { search, offset, missing };
  const library = useQuery({
    queryKey: [...queryKeys.journal, "completed", input],
    queryFn: ({ signal }) => trpc.problemJournal.completed.query(input, { signal }),
    retry: false
  });
  const problems = library.data?.problems ?? [];
  const shown = missing ? problems.filter(p => !ids.data?.has(p.id)) : problems;
  const error = ids.isError ? ids : library.isError ? library : null;
  const pending = ids.isPending || library.isPending || text.trim() !== search;
  return <dialog ref={dialog} aria-labelledby="journal-list-title"
    onCancel={event => { if (event.target === event.currentTarget) onClose(); }}
    className="ph-no-capture ph-mask m-auto w-[min(31rem,94vw)] rounded-xl border border-zinc-700 bg-zinc-900 p-4 text-sm text-zinc-100 backdrop:bg-black/65">
    <div className="mb-3 flex items-center justify-between">
      <h2 id="journal-list-title" className="text-lg font-semibold">{t("journal.library")}</h2>
      <Button variant="ghost" aria-label={common("close")} className="size-8 p-0" onClick={onClose}><X size={16} /></Button>
    </div>
    <label className="flex items-center gap-2"><input type="checkbox" checked={missing}
      onChange={e => { setMissing(e.target.checked); setOffset(0); }} />{t("journal.missing")}</label>
    <Input className="mt-2" aria-label={t("journal.search")} placeholder={t("journal.search")}
      value={text} maxLength={200} onChange={e => setText(e.target.value)} />
    <div className="my-3 max-h-[48dvh] divide-y divide-zinc-800 overflow-y-auto border-y border-zinc-800">
      {error ? <Button variant="ghost" onClick={() => void error.refetch()}>{common("retry")}</Button> :
        pending ? <p role="status" className="py-5">{common("loading")}</p> :
        !shown.length ? <p role="status" className="py-5 text-zinc-400">{t("journal.empty")}</p> :
        shown.map(problem => {
          const logged = ids.data?.has(problem.id);
          const Icon = logged ? Check : NotebookPen;
          return <button key={problem.id} aria-haspopup="dialog" onClick={() => setSelected(problem)}
            aria-label={t(logged ? "journal.edit" : "journal.add", { problem: problem.displayProblemName })}
            className="flex w-full items-center gap-3 rounded-md px-2 py-3 text-left hover:bg-zinc-800">
            <Icon size={16} className={logged ? "shrink-0 text-emerald-300" : "shrink-0 text-blue-300"} />
            <span className="min-w-0 flex-1 truncate">{problem.displayProblemName}</span>
            <ChevronRight size={15} className="text-zinc-500" />
          </button>;
        })}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2">
      {(offset > 0 || library.data?.more) && <div className="ml-auto flex gap-2">
        <Button variant="secondary" aria-label={t("journal.previous")} disabled={!offset} onClick={() => setOffset(offset - 40)}><ChevronLeft size={16} /></Button>
        <Button variant="secondary" aria-label={t("journal.next")} disabled={!library.data?.more} onClick={() => setOffset(offset + 40)}><ChevronRight size={16} /></Button>
      </div>}
    </div>
    {selected && <Editor problem={selected} onClose={() => setSelected(undefined)} />}
  </dialog>;
}
