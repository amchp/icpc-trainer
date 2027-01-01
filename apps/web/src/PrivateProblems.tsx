import { parseContestLink, parseProblemLink } from "@icpc-trainer/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Ellipsis, CircleCheck, Link2, LockKeyhole, Pencil, Plus, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Input } from "./components/ui.js";
import { formatNumber } from "./i18n/format.js";
import { useLocale } from "./i18n/LocaleProvider.js";
import { ratingClassName } from "./upsolvingProblemTableModel.js";
import { PrivateTagField } from "./PrivateTagField.js";
import { queryKeys, trainingStaleTime } from "./queryKeys.js";
import { matchesProblemTags } from "./problemTopics.js";
import type { ProblemFilters } from "./trainingFilters.js";
import { trpc } from "./trpc.js";

const queryKey = queryKeys.privateProblems;
export type PrivateProblem = Awaited<ReturnType<typeof trpc.privateProblems.list.query>>[number];
const empty: PrivateProblem[] = [];

export function usePrivateProblems() {
  const query = useQuery({
    queryKey, staleTime: trainingStaleTime, retry: false,
    queryFn: ({ signal }) => trpc.privateProblems.list.query(undefined, { signal })
  });
  return { query, rows: query.data ?? empty };
}

// Never invalidate or reconstruct the shared training snapshot on a private write.
function useChange() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (write: () => Promise<PrivateProblem | { id: number }>) => {
      const cache = client.getQueryCache();
      const active = cache.find<PrivateProblem[]>({ queryKey, exact: true });
      const result = await write();
      if (!active || active !== cache.find({ queryKey, exact: true })) return;
      const previous = active.state.data?.find(row => row.id === result.id);
      if (previous && "completed" in result && previous.completed !== result.completed) {
        void client.invalidateQueries({ queryKey: queryKeys.journal });
      }
      if (!active.state.data || active.state.fetchStatus !== "idle") {
        await client.cancelQueries({ queryKey });
        await client.invalidateQueries({ queryKey });
        return;
      }
      client.setQueryData<PrivateProblem[]>(queryKey, previous => {
        if (!previous) return previous;
        if (!("title" in result)) return previous.filter(p => p.id !== result.id);
        const index = previous.findIndex(p => p.id === result.id);
        return index === -1 ? [result, ...previous] : previous.with(index, result);
      });
    }
  });
}

type Details = { title: string; rating: string; contestName: string; contest: string; tags: string[] };
const blank: Details = { title: "", rating: "", contestName: "", contest: "", tags: [] };
const validRating = (rating: string) => /^\d+$/.test(rating) && Number.isSafeInteger(Number(rating)) && Number(rating) > 0;
const invalidContest = (contest: string) => !!contest.trim() && !parseContestLink(contest);
const valid = (d: Details) => Boolean(d.title.trim() && validRating(d.rating) && !invalidContest(d.contest));
const payload = (d: Details) => ({ ...d, rating: Number(d.rating) });

function RequiredLabel({ children }: { children: string }) {
  return <span>{children} <span aria-hidden="true" className="text-rose-400">*</span></span>;
}

function Fields({ value, onChange, titleHint }: {
  value: Details;
  onChange: (details: Details) => void;
  titleHint?: string;
}) {
  const { t } = useTranslation("training");
  const invalidRating = value.rating !== "" && !validRating(value.rating);
  const label = "grid min-w-0 gap-1.5 text-xs font-medium text-zinc-300";
  return (
    <>
      <div className="grid min-w-0 gap-4 sm:grid-cols-[1fr_9rem]">
        <label className={label}>
          <RequiredLabel>{t("private.title")}</RequiredLabel>
          <Input value={value.title} required placeholder={titleHint} maxLength={200}
            onChange={e => onChange({ ...value, title: e.target.value })} />
        </label>
        <label className={label}>
          <RequiredLabel>{t("private.rating")}</RequiredLabel>
          <Input value={value.rating} required inputMode="numeric" placeholder="1200"
            aria-invalid={invalidRating || undefined}
            onChange={e => onChange({ ...value, rating: e.target.value })} />
        </label>
      </div>
      {invalidRating && (
        <p role="alert" className="-mt-2 text-xs text-rose-300">{t("private.invalidRating")}</p>
      )}
      <div className="grid min-w-0 items-start gap-4 sm:grid-cols-2">
        <label className={label}>
          {t("private.contestName")}
          <Input value={value.contestName} maxLength={200}
            onChange={e => onChange({ ...value, contestName: e.target.value })} />
        </label>
        <label className={label}>
          {t("private.contest")}
          <Input type="url" value={value.contest} placeholder="https://…" maxLength={2048}
            spellCheck={false} aria-invalid={invalidContest(value.contest) || undefined}
            onChange={e => onChange({ ...value, contest: e.target.value })} />
        </label>
        {invalidContest(value.contest) && (
          <p role="alert" className="col-span-full text-xs text-rose-300">{t("private.invalidContest")}</p>
        )}
      </div>
      <PrivateTagField selected={value.tags} onChange={tags => onChange({ ...value, tags })} />
    </>
  );
}

export function AddProblem({ rows, filters }: { rows: PrivateProblem[]; filters?: ProblemFilters }) {
  const { t } = useTranslation("training");
  const [open, setOpen] = useState(false);
  const mutation = useChange();
  const [savedLink, setSavedLink] = useState("");
  const saved = savedLink && rows.find(p => p.link === savedLink);
  const hidden = saved && filters && !matchesPrivate(saved, filters, filters.searchQuery.trim().toLowerCase());
  useEffect(() => {
    if (!savedLink) return;
    const timeout = window.setTimeout(() => setSavedLink(""), 5000);
    return () => window.clearTimeout(timeout);
  }, [savedLink]);

  return (
    <>
      <Button type="button" className="max-sm:px-2 max-sm:text-xs" aria-haspopup="dialog"
        disabled={mutation.isPending} onClick={() => { setSavedLink(""); mutation.reset(); setOpen(true); }}>
        <Plus className="size-4" />{t("private.add")}
      </Button>
      {open && <AddProblemDialog rows={rows} mutation={mutation} onSaved={setSavedLink} onClose={() => setOpen(false)} />}
      {saved && <p role="status" className="pointer-events-none fixed top-4 right-4 z-50 max-w-[min(26rem,calc(100vw-2rem))] rounded-lg border border-emerald-500/40 bg-zinc-950 px-4 py-3 text-sm break-words text-emerald-300 shadow-xl">
        {t("private.saved", { title: saved.title })} {hidden && t("private.filtered")}
      </p>}
    </>
  );
}

function AddProblemDialog({ rows, mutation, onSaved, onClose }: {
  rows: PrivateProblem[];
  mutation: ReturnType<typeof useChange>;
  onSaved: (link: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation("training");
  const [link, setLink] = useState("");
  const [details, setDetails] = useState(blank);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    input.current?.focus();
  }, []);
  const parsed = parseProblemLink(link);
  const keys = useMemo(() => new Set(rows.map(row => parseProblemLink(row.link)?.key)), [rows]);
  const duplicate = parsed && keys.has(parsed.key);
  const conflict = duplicate || (mutation.error as { data?: { code?: string } } | null)?.data?.code === "CONFLICT";
  const canAdd = parsed && valid(details) && !conflict && !mutation.isPending;

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="add-problem-title"
      className="fixed inset-0 m-auto max-h-[90dvh] w-[min(34rem,92vw)] overflow-y-auto overscroll-contain rounded-xl border border-zinc-700 bg-zinc-950 text-zinc-100 shadow-xl backdrop:bg-black/70">
      <form onSubmit={event => {
        event.preventDefault();
        if (!canAdd) return;
        mutation.mutate(() => trpc.privateProblems.add.mutate({ ...payload(details), link }), {
          onSuccess: () => {
            onSaved(link.trim());
            dialog.current?.close();
          }
        });
      }}>
        <div className="flex items-start justify-between gap-2 border-b border-zinc-800 p-5">
          <div>
            <h2 className="text-lg font-semibold tracking-tight" id="add-problem-title">{t("private.heading")}</h2>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-zinc-400">
              <LockKeyhole className="size-3.5 text-blue-300" />{t("private.onlyYou")}
            </p>
          </div>
          <Button type="button" variant="ghost" aria-label={t("private.close")} onClick={() => dialog.current?.close()}>
            <X className="size-4" />
          </Button>
        </div>
        <fieldset disabled={mutation.isPending} className="grid min-w-0 gap-4 p-5">
          <label className="grid min-w-0 gap-1.5 text-xs font-medium text-zinc-300">
            <RequiredLabel>{t("private.link")}</RequiredLabel>
            <span className="relative min-w-0">
              <Link2 className="pointer-events-none absolute top-3 left-3 size-4 text-zinc-500" />
              <Input ref={input} className="pl-9" type="url" required autoComplete="off" spellCheck={false} maxLength={2048}
                placeholder={t("private.placeholder")} value={link} onChange={e => { setLink(e.target.value); mutation.reset(); }} />
            </span>
          </label>
          {(link.trim() && !parsed || conflict || mutation.isError) && (
            <p role="alert" className="text-xs text-amber-300">
              {conflict ? t("private.duplicate") : !parsed ? t("private.invalid") : t("private.error")}
            </p>
          )}
          <Fields value={details} onChange={setDetails} titleHint={parsed?.title} />
        </fieldset>
        <div className="sticky bottom-0 flex justify-end gap-2 border-t border-zinc-800 bg-zinc-950 p-4">
          <Button type="button" variant="ghost" onClick={() => dialog.current?.close()}>{t("private.cancel")}</Button>
          <Button type="submit" variant={canAdd ? "default" : "secondary"} disabled={!canAdd}>{t("private.submit")}</Button>
        </div>
      </form>
    </dialog>
  );
}

export function matchesPrivate(p: PrivateProblem, f: ProblemFilters, search: string) {
  if (f.participation === "participated") return false;
  if (f.minRating !== undefined && p.rating < f.minRating) return false;
  if (f.maxRating !== undefined && p.rating > f.maxRating) return false;
  if (!f.statusFilters.includes(p.completed ? "solved" : "upsolved")) return false;
  if (!f.judgeSourceFilters.includes("private")) return false;
  if (!matchesProblemTags(p.tags, f.selectedTags)) return false;
  return !search || [p.title, p.contestName, p.contest, p.link, ...(p.tags ?? [])].join(" ").toLowerCase().includes(search);
}

export function UserProblemTitle({ problem: p }: { problem: PrivateProblem }) {
  const contest = p.contest && parseContestLink(p.contest);
  const hasContest = !!(p.contestName || p.contest);
  return (
    <div className="min-w-0 whitespace-normal">
      <a className="break-words font-medium text-zinc-100 underline-offset-2 hover:text-blue-300 hover:underline"
        href={p.link} target="_blank" rel="noreferrer">{p.title}</a>
      {(hasContest || !!p.tags?.length) && (
        <p className="mt-0.5 truncate text-xs text-zinc-500">
          {contest ? <a href={contest.href} target="_blank" rel="noreferrer" title={p.contest ?? undefined}
            className="text-blue-300 underline-offset-2 hover:underline">
            {p.contestName || contest.host + contest.pathname.replace(/\/$/, "") + contest.search + contest.hash}
          </a> : p.contestName || p.contest}
          {hasContest && !!p.tags?.length && " · "}
          {p.tags?.join(", ")}
        </p>
      )}
    </div>
  );
}

export function UserProblemJudge() {
  const { t } = useTranslation("common");
  const label = t("judgeFilter.private");
  return (
    <span className="inline-flex h-6 min-w-8 items-center justify-center text-blue-300"
      role="img" aria-label={label} title={label}><LockKeyhole className="size-4" /></span>
  );
}

export function usePrivateProblemCells(
  onManage: (id: number) => void,
  showDates: boolean,
  journalAction: (row: PrivateProblem) => React.ReactNode
) {
  const { t } = useTranslation("training");
  const { locale } = useLocale();
  return (p: PrivateProblem) => {
    const manage = t("private.manage", { title: p.title });
    return [
      <UserProblemTitle key="problem" problem={p} />,
      <UserProblemJudge key="judge" />,
      p.completed
        ? <span key="status" className="flex items-center gap-1 text-xs font-medium text-violet-300">
            <CircleCheck className="size-4" />{t("private.personal")}
          </span>
        : <span key="status" className="text-xs font-medium text-blue-300">{t("private.new")}</span>,
      <span key="rating" className={`font-medium tabular-nums ${ratingClassName(p.rating)}`}>
        <span className="sr-only">{t("private.rating")} </span>{formatNumber(p.rating, locale)}
      </span>,
      <span key="score" className="text-zinc-600">—</span>,
      <span key="solves" className="text-zinc-600">—</span>,
      <span key="friends" className="text-zinc-600">—</span>,
      // Manual completion has no judge submission timestamp.
      ...(showDates ? [<span key="solvedAt" className="text-zinc-600">—</span>] : []),
      <div key="actions" className="flex items-center">
        {p.completed && journalAction(p)}
        <Button type="button" variant="ghost" className="size-8 p-0" aria-label={manage}
          title={manage} onClick={() => onManage(p.id)}><Ellipsis className="size-4" /></Button>
      </div>
    ];
  };
}

export function PrivateDialog({ row, close }: { row: PrivateProblem; close: () => void }) {
  const { t } = useTranslation("training");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const fields: Details = {
    title: row.title, rating: row.rating ? String(row.rating) : "",
    contestName: row.contestName ?? "", contest: row.contest ?? "", tags: row.tags ?? []
  };
  const [draft, setDraft] = useState<Details>(fields);
  const mutation = useChange();
  const { id } = row;
  return (
    <dialog ref={dialog} onClose={close} aria-labelledby="personal-title"
      className="fixed inset-0 m-auto max-h-[90dvh] w-[min(34rem,92vw)] overflow-y-auto overscroll-contain rounded-xl border border-zinc-700 bg-zinc-950 p-5 text-zinc-100 shadow-xl backdrop:bg-black/70">
      <div className="mb-4 flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-xs text-blue-300"><LockKeyhole className="size-4" />{t("private.onlyYou")}</span>
        <Button variant="ghost" aria-label={t("private.close")} onClick={close}><X className="size-4" /></Button>
      </div>
      <h2 className="text-lg font-semibold break-words" id="personal-title">{row.title}</h2>
      <p className="mb-5 text-xs break-all text-zinc-400">{row.link}</p>
      <fieldset className="grid min-w-0 gap-4" disabled={mutation.isPending}>
        {editing ? <>
          <Fields value={draft} onChange={setDraft} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditing(false)}>{t("private.cancel")}</Button>
            <Button variant={valid(draft) ? "default" : "secondary"} disabled={!valid(draft)} onClick={() => mutation.mutate(
              () => trpc.privateProblems.edit.mutate({ id, ...payload(draft) }),
              { onSuccess: () => setEditing(false) }
            )}>{t("private.save")}</Button>
          </div>
        </> : removing ? <>
          <p className="text-sm">{t("private.confirm")}</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRemoving(false)}>{t("private.cancel")}</Button>
            <Button className="border-rose-600 bg-rose-600 hover:bg-rose-500" onClick={() => mutation.mutate(
              () => trpc.privateProblems.remove.mutate({ id }), { onSuccess: close }
            )}>{t("private.remove")}</Button>
          </div>
        </> : <>
          <div className="space-y-1.5">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
              <input type="checkbox" className="size-4 accent-blue-500" checked={row.completed}
                onChange={() => mutation.mutate(() => trpc.privateProblems.complete.mutate({ id, completed: !row.completed }))} />
              {t("private.complete")}
            </label>
            <p className="text-xs leading-5 text-zinc-400">{t("private.explanation")}</p>
          </div>
          {row.completed && <div>
            <p className="mb-2 text-sm">{t("private.difficulty")}</p>
            <div className="flex flex-wrap gap-2">
              {(["easy", "medium", "hard"] as const).map(difficulty => (
                <Button key={difficulty} variant="secondary" aria-pressed={row.difficulty === difficulty}
                  className="text-xs aria-pressed:border-blue-500 aria-pressed:bg-blue-500/15 aria-pressed:text-blue-300"
                  onClick={() => mutation.mutate(() => trpc.privateProblems.rate.mutate({ id, difficulty: row.difficulty === difficulty ? null : difficulty }))}>
                  {row.difficulty === difficulty && <Check className="size-3.5" />}{t(`private.${difficulty}`)}
                </Button>
              ))}
            </div>
          </div>}
          <div className="flex flex-wrap justify-between gap-2 border-t border-zinc-800 pt-3">
            <Button variant="secondary" onClick={() => { setDraft(fields); setEditing(true); }}><Pencil className="size-3.5" />{t("private.edit")}</Button>
            <Button variant="ghost" className="text-rose-300" onClick={() => setRemoving(true)}><Trash2 className="size-3.5" />{t("private.remove")}</Button>
          </div>
        </>}
        {mutation.isError && <p role="alert" className="text-xs text-rose-300">{t("private.error")}</p>}
      </fieldset>
    </dialog>
  );
}
