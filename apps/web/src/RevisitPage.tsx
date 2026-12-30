import { nextRevisit, REVISIT_OUTCOMES, utcDay, type RevisitOutcome } from "@icpc-trainer/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CircleHelp, ExternalLink, NotebookPen, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { appPaths } from "./appNavigation.js";
import { Button, Card, Skeleton } from "./components/ui.js";
import { FilterSelectMenu } from "./FilterSelectMenu.js";
import { useLocale } from "./i18n/LocaleProvider.js";
import { JudgeDisplay } from "./JudgeDisplay.js";
import { cn } from "./lib.js";
import { queryKeys } from "./queryKeys.js";
import { compareRevisits, minimumGap, revisitRows, type RevisitRow, type RevisitSort } from "./revisitModel.js";
import { FilterField, TableFilterBar } from "./TableFilterBar.js";
import { TrainingQueryNotice } from "./TrainingQueryNotice.js";
import { trpc } from "./trpc.js";
import { ratingClassName, SortableHeader } from "./upsolvingProblemTableModel.js";
import { useProblemSnapshot } from "./useProblemSnapshot.js";

type Action = Parameters<typeof trpc.problemJournal.recordRevisit.mutate>[0];
type Filter = "all" | "editorial" | "recurring";
const defaultSort = { key: "score" as RevisitSort, desc: true };
const queryKey = queryKeys.revisits;

function useDay() {
  const [day, setDay] = useState(() => utcDay(Date.now()));
  useEffect(() => {
    const update = () => setDay(utcDay(Date.now()));
    const timer = window.setTimeout(update, Math.max(0, day + 86_400_000 - Date.now()));
    window.addEventListener("focus", update);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", update);
    };
  }, [day]);
  return day;
}

export function RevisitPage() {
  const { t } = useTranslation("training");
  const { t: shell } = useTranslation("shell");
  const { t: up } = useTranslation("upsolving");
  const { t: find } = useTranslation("findProblems");
  const { locale } = useLocale();
  const date = useMemo(() => new Intl.DateTimeFormat(locale, {
    timeZone: "UTC", dateStyle: "medium"
  }).format, [locale]);
  const { query, rows, level } = useProblemSnapshot();
  const client = useQueryClient();
  const journal = useQuery({
    queryKey, gcTime: 0,
    queryFn: ({ signal }) => trpc.problemJournal.revisits.query(undefined, { signal })
  });
  const today = useDay();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState(defaultSort);
  const [open, setOpen] = useState<"rules" | { id: number; score: boolean }>();
  const save = useMutation({
    mutationFn: (input: Action) => trpc.problemJournal.recordRevisit.mutate(input),
    onSuccess: (_, input) => { if (input.action !== "undo") setOpen(undefined); },
    onSettled: () => client.invalidateQueries({ queryKey })
  });
  const candidates = useMemo(() => revisitRows(rows ?? [], journal.data ?? [], today), [rows, journal.data, today]);
  const term = search.trim().toLowerCase();
  const visible = candidates.filter(row => (filter === "all" || row[filter]) && row.problem.searchText.includes(term))
    .sort(compareRevisits(sort.key, sort.desc));
  const saved = save.isSuccess && save.variables.action !== "undo" && save.data
    ? candidates.find(row => row.id === save.variables.problemId && row.state?.at === save.data?.at) : undefined;
  const title = shell("nav.revisits");
  const labels = {
    problem: up("columns.problem"), rating: t("rating"), score: t("practice.label"),
    solvedAt: t("journal.date"), due: t("revisit.due"), reviews: t("revisit.reviews")
  };
  const header = (key: RevisitSort, style?: string) => {
    const active = sort.key === key;
    return <th scope="col" className={style} aria-sort={active ? sort.desc ? "descending" : "ascending" : "none"}>
      <SortableHeader label={labels[key]} direction={active && (sort.desc ? "desc" : "asc")}
        onClick={() => setSort({ key, desc: active ? !sort.desc : key !== "problem" && key !== "due" })} />
    </th>;
  };
  const target = open === "rules" ? undefined : open;
  const selected = target && candidates.find(row => row.id === target.id);
  const close = () => {
    setOpen(undefined);
    if (save.isError) save.reset();
  };
  return <main className="mx-auto w-full max-w-7xl px-3 py-8 sm:px-8">
    <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
    <p className="mt-1 text-sm text-zinc-400">{t("revisit.intro")}</p>
    <button className="mb-5 mt-2 inline-flex items-center gap-1.5 text-sm text-blue-300 hover:underline"
      aria-haspopup="dialog" onClick={() => setOpen("rules")}>
      <CircleHelp aria-hidden className="size-4" />{t("revisit.rules")}
    </button>
    <TrainingQueryNotice query={{ ...query, isPartial: false }} label={t("problemsTitle")} />
    <TrainingQueryNotice query={{ ...journal, isPartial: false }} label={t("journal.title")} />
    {save.isError && !selected && <p role="alert" className="mb-3 text-sm text-red-300">{t("revisit.saveError")}</p>}
    {saved && <div role="status" className="mb-3 flex items-center gap-2 rounded-lg bg-blue-500/10 px-3 text-sm">
      <span className="mr-auto break-words">{saved.problem.displayProblemName} · {save.variables?.action === "defer" && saved.due
        ? t("revisit.deferred", { date: date(saved.due) }) : saved.due
          ? t("revisit.next", { date: date(saved.due) }) : t("revisit.finished")}</span>
      <Button variant="ghost" onClick={() => save.mutate({ problemId: saved.id, expectedAt: saved.state!.at, action: "undo" })}>
        {t("revisit.undo")}
      </Button>
    </div>}
    {(query.isLoading || journal.isLoading) && <Skeleton className="h-72" />}
    {rows && journal.data && <Card>
      <TableFilterBar searchQuery={search} onSearchChange={setSearch} searchLabel={up("searchLabel")}
        searchPlaceholder={up("searchPlaceholder")} count={visible.length}
        itemName={find("problemCount", { count: 1 })} pluralItemName={find("problemCount", { count: 2 })}
        onReset={() => { setSearch(""); setFilter("all"); setSort(defaultSort); }}>
        <FilterField label={t("journal.title")} className="w-56">
          <FilterSelectMenu<Filter> value={filter} onChange={setFilter} triggerLabel={t("journal.filter")}
            menuLabel={t("journal.filter")} options={[
              { value: "all", label: t("journal.all") }, { value: "editorial", label: t("revisit.editorial") },
              { value: "recurring", label: t("revisit.recurring") }
            ]} />
        </FilterField>
        {level && <span className="text-xs text-zinc-400">{t("revisit.level", {
          level: level.rating, minimum: level.rating + minimumGap
        })}</span>}
      </TableFilterBar>
      {visible.length ? <div className="overflow-x-auto rounded-b-lg">
        <table aria-label={title} className="w-full text-left text-sm tabular-nums text-zinc-300 [&_td]:px-2 [&_td]:py-3 sm:[&_td]:px-3">
          <thead className="border-y border-zinc-800 bg-zinc-900 text-[11px] uppercase text-zinc-500 [&_th]:px-2 [&_th]:py-2.5 [&_th]:font-medium sm:[&_th]:px-3">
            <tr>
              {header("problem")}
              <th className="hidden lg:table-cell">{up("columns.judge")}</th>
              {header("rating", "hidden sm:table-cell")}
              {header("score")}
              <th className="hidden lg:table-cell">{t("journal.title")}</th>
              {header("solvedAt", "hidden md:table-cell")}
              {header("due", "hidden min-[380px]:table-cell")}
              {header("reviews", "hidden sm:table-cell")}
              <th scope="col" className="w-px text-center">{up("columns.actions")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800">
            {visible.map(row => {
              const { id, problem, score, due, reviews } = row;
              const name = problem.displayProblemName;
              const action = score === null ? t("revisit.details") : t("revisit.review");
              const schedule = <>
                {due === null ? t("revisit.finished") : score !== null
                  ? <span className="text-emerald-300">{t("revisit.ready")}</span> : null}
                <span className="text-zinc-400">{date(due ?? row.state!.at)}</span>
              </>;
              return <tr key={id} className="hover:bg-zinc-900/50">
                <td>
                  <a href={problem.problemLink} target="_blank" rel="noreferrer"
                    className="font-medium text-zinc-100 underline-offset-2 hover:text-blue-300 hover:underline [overflow-wrap:anywhere]">
                    {name}
                  </a>
                  <span className="hidden max-w-64 truncate text-xs text-zinc-500 sm:block">{problem.contestName}</span>
                  <span className="block text-xs text-zinc-400 sm:hidden"><span className={ratingClassName(problem.rating)}>{problem.rating}</span> · {reviews}/2</span>
                  <span className="flex flex-wrap gap-x-1 text-xs min-[380px]:hidden">{schedule}</span>
                </td>
                <td className="hidden lg:table-cell"><JudgeDisplay judge={problem.judge} /></td>
                <td className={cn("hidden font-medium sm:table-cell", ratingClassName(problem.rating))}>{problem.rating}</td>
                <td>{score === null ? "—" : <button aria-haspopup="dialog"
                  aria-label={t("revisit.explain", { score, problem: name })} onClick={() => setOpen({ id, score: true })}
                  className="flex min-h-9 flex-col items-center justify-center gap-1 font-medium text-blue-300 hover:underline sm:flex-row sm:gap-2">
                  {score}<span aria-hidden className="h-1 w-8 overflow-hidden rounded-full bg-zinc-800 sm:w-11">
                    <span className="block h-full rounded-full bg-blue-500" style={{ width: score + "%" }} />
                  </span>
                </button>}</td>
                <td className="hidden text-xs lg:table-cell">{row.editorial
                  ? row.recurring ? t("revisit.both") : t("revisit.editorial") : t("revisit.recurring")}</td>
                <td className="hidden text-xs md:table-cell">{date(row.solvedAt)}</td>
                <td className="hidden text-xs min-[380px]:table-cell">
                  <div className="flex flex-col">{schedule}</div>
                </td>
                <td className="hidden sm:table-cell">{reviews} / 2</td>
                <td className="text-center">
                  <Button variant={score === null ? "ghost" : "secondary"} aria-haspopup="dialog"
                    aria-label={action + " · " + name} onClick={() => setOpen({ id, score: false })}
                    className={cn("h-8 w-full px-2 text-xs sm:px-3", score !== null && "border-blue-500/30 bg-blue-500/10 text-blue-300 hover:bg-blue-500/20")}>
                    {action}
                  </Button>
                </td>
              </tr>;
            })}
          </tbody>
        </table>
      </div> : <div className="border-t border-zinc-800 px-5 py-10 text-center text-sm text-zinc-400">
        {candidates.length ? find("noMatch") : <>
          <p>{t("revisit.empty")}</p>
          <Link to={appPaths.findProblems} search={{ status: "solved" }} className="mt-2 inline-block text-blue-300 hover:underline">
            {t("revisit.completed")}
          </Link>
        </>}
      </div>}
    </Card>}
    {open === "rules" && <RevisitDialog title={t("revisit.rules")} onClose={close}>
      <p>{t("revisit.scope")}</p>
      <p>{t("revisit.timing")}</p>
      <p>{t("revisit.formula")}</p>
    </RevisitDialog>}
    {selected && <RevisitDialog title={selected.problem.displayProblemName}
      onClose={close} pending={save.isPending}>
      {target?.score && selected.score !== null ? <>
        <p className="font-medium text-blue-300">{t("revisit.breakdown", {
          score: selected.score, elapsed: selected.elapsed!, fit: selected.fit, history: selected.history
        })}</p>
        <p>{t("revisit.gap", { gap: selected.gap, date: date(selected.due!) })}</p>
        <Button onClick={() => setOpen({ id: selected.id, score: false })}>{t("revisit.start")}</Button>
      </> : <Review key={selected.state?.at} row={selected} date={date} pending={save.isPending}
        record={action => save.mutate({ problemId: selected.id, expectedAt: selected.state?.at ?? null, action })} />}
      {save.isError && <p role="alert" className="text-red-300">{t("revisit.saveError")}</p>}
    </RevisitDialog>}
  </main>;
}

function RevisitDialog({ title, onClose, pending, children }: {
  title: string;
  onClose: () => void;
  pending?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation("common");
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} aria-labelledby="revisit-heading"
    className="ph-no-capture ph-mask m-auto max-h-[90dvh] w-[min(34rem,94vw)] overflow-y-auto overscroll-contain rounded-xl border border-zinc-700 bg-zinc-900 text-sm text-zinc-300 shadow-xl backdrop:bg-black/65"
    onCancel={event => { event.preventDefault(); if (!pending) onClose(); }}>
    <header className="flex items-center justify-between gap-3 border-b border-zinc-800 px-4 py-3 sm:px-5">
      <h2 id="revisit-heading" className="text-lg font-semibold text-zinc-100 [overflow-wrap:anywhere]">{title}</h2>
      <Button variant="ghost" aria-label={t("close")} disabled={pending} onClick={onClose} className="size-8 shrink-0 p-0">
        <X aria-hidden className="size-4" />
      </Button>
    </header>
    <div className="space-y-4 p-4 sm:p-5">{children}</div>
  </dialog>;
}

function Review({ row, date, pending, record }: {
  row: RevisitRow;
  date: (time: number) => string;
  pending: boolean;
  record: (action: RevisitOutcome | "defer") => void;
}) {
  const { t } = useTranslation("training");
  const [show, setShow] = useState(false);
  const [outcome, setOutcome] = useState<RevisitOutcome>();
  const entry = useQuery({
    queryKey: queryKeys.journalEntry(row.id),
    queryFn: ({ signal }) => trpc.problemJournal.read.query(row.id, { signal }),
    enabled: show, gcTime: 0, retry: false
  });
  return <>
    <p className="text-xs text-zinc-400">{row.problem.contestName} · {t("journal.date")} {date(row.solvedAt)} · {t("revisit.reviews")} {row.reviews}/2</p>
    {row.score === null && row.due !== null && <p>{t("revisit.available", { date: date(row.due) })}</p>}
    {row.state?.reviews.map((outcome, i) => <p key={i} className="text-xs text-zinc-400">
      {t("revisit.reviewNumber", { number: i + 1 })} · {t(`revisit.${outcome}`)}
    </p>)}
    {row.score !== null && <>
      <div className="flex flex-wrap items-center gap-2">
        <a href={row.problem.problemLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-300 hover:underline">
          {t("revisit.open")} <ExternalLink aria-hidden className="size-4" />
        </a>
        <Button variant="ghost" aria-expanded={show} onClick={() => setShow(!show)}>
          <NotebookPen aria-hidden className="size-4" />{show ? t("revisit.hide") : t("revisit.reveal")}
        </Button>
      </div>
      {show && <p className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-md bg-zinc-800 p-3 [overflow-wrap:anywhere]">
        {entry.isLoading ? t("loading") : entry.isError ? t("journal.loadError") : entry.data?.note || t("revisit.noNote")}
      </p>}
      <fieldset disabled={pending} className="min-w-0 space-y-3">
        <legend className="font-medium text-zinc-100">{t("revisit.question")}</legend>
        <div className="grid gap-2 sm:grid-cols-3">{REVISIT_OUTCOMES.map(value =>
          <Button key={value} variant="secondary" aria-pressed={outcome === value}
            className="px-2 aria-pressed:border-blue-400 aria-pressed:bg-blue-400/10 aria-pressed:text-blue-200"
            onClick={() => setOutcome(value)}>{t(`revisit.${value}`)}</Button>)}</div>
        {outcome && <p role="status">{row.reviews || outcome === "unaided" ? t("revisit.done")
          : t("revisit.next", { date: date(nextRevisit(Date.now())) })}</p>}
        <div className="flex flex-col gap-2 border-t border-zinc-800 pt-3 sm:flex-row sm:justify-between">
          <Button variant="ghost" onClick={() => record("defer")}>{t("revisit.defer")}</Button>
          <Button disabled={!outcome} onClick={() => outcome && record(outcome)}>{t("revisit.save")}</Button>
        </div>
      </fieldset>
    </>}
  </>;
}
