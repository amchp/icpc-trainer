import { nextRevisit, REVISIT_OUTCOMES, utcDay, type RevisitOutcome } from "@icpc-trainer/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronDown, ExternalLink, NotebookPen } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";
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
  const [open, setOpen] = useState<{ id: number; score: boolean }>();
  const save = useMutation({
    mutationFn: (input: Action) => trpc.problemJournal.recordRevisit.mutate(input),
    onSuccess: () => setOpen(undefined),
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
  const toggle = (id: number, score: boolean) =>
    setOpen(open?.id === id && open.score === score ? undefined : { id, score });
  return <main className="mx-auto w-full max-w-7xl px-3 py-8 sm:px-8">
    <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
    <p className="mt-1 text-sm text-zinc-400">{t("revisit.intro")}</p>
    <details className="mb-5 mt-2 max-w-3xl space-y-2 text-sm text-zinc-400">
      <summary className="cursor-pointer text-blue-300">{t("revisit.rules")}</summary>
      <p>{t("revisit.scope")}</p><p>{t("revisit.timing")}</p><p>{t("revisit.formula")}</p>
    </details>
    <TrainingQueryNotice query={{ ...query, isPartial: false }} label={t("problemsTitle")} />
    <TrainingQueryNotice query={{ ...journal, isPartial: false }} label={t("journal.title")} />
    {save.isError && <p role="alert" className="mb-3 text-sm text-red-300">{t("revisit.saveError")}</p>}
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
              {header("due")}
              {header("reviews", "hidden sm:table-cell")}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800">
            {visible.map(row => {
              const { id, problem, score, due, reviews } = row;
              const expanded = open?.id === id;
              const scoreOpen = expanded && open.score && score !== null;
              const name = problem.displayProblemName;
              return <Fragment key={id}>
                <tr className={expanded ? "bg-blue-500/10" : "hover:bg-zinc-900/50"}>
                  <td>
                    <button className="flex items-center gap-1 text-left font-medium text-zinc-100 hover:text-blue-300"
                      aria-expanded={expanded && !scoreOpen} onClick={() => toggle(id, false)}>
                      <span className="break-words [overflow-wrap:anywhere]">{name}</span>
                      <ChevronDown aria-hidden className={cn("size-3.5 shrink-0 text-zinc-500", expanded && !scoreOpen && "rotate-180")} />
                    </button>
                    <span className="hidden max-w-64 truncate text-xs text-zinc-500 sm:block">{problem.contestName}</span>
                    <span className="text-xs text-zinc-400 sm:hidden"><span className={ratingClassName(problem.rating)}>{problem.rating}</span> · {reviews}/2</span>
                  </td>
                  <td className="hidden lg:table-cell"><JudgeDisplay judge={problem.judge} /></td>
                  <td className={cn("hidden font-medium sm:table-cell", ratingClassName(problem.rating))}>{problem.rating}</td>
                  <td>{score === null ? "—" : <button aria-expanded={scoreOpen}
                    aria-label={t("revisit.explain", { score, problem: name })} onClick={() => toggle(id, true)}
                    className="flex min-h-9 flex-col items-center justify-center gap-1 font-medium text-blue-300 hover:underline sm:flex-row sm:gap-2">
                    {score}<span aria-hidden className="h-1 w-8 overflow-hidden rounded-full bg-zinc-800 sm:w-11">
                      <span className="block h-full rounded-full bg-blue-500" style={{ width: score + "%" }} />
                    </span>
                  </button>}</td>
                  <td className="hidden text-xs lg:table-cell">{row.editorial
                    ? row.recurring ? t("revisit.both") : t("revisit.editorial") : t("revisit.recurring")}</td>
                  <td className="hidden text-xs md:table-cell">{date(row.solvedAt)}</td>
                  <td className="text-xs">{due === null ? t("revisit.finished") : score !== null
                    ? <span className="block text-emerald-300">{t("revisit.ready")}</span> : null}
                    <span className="block text-zinc-400">{date(due ?? row.state!.at)}</span>
                  </td>
                  <td className="hidden sm:table-cell">{reviews} / 2</td>
                </tr>
                {expanded && <tr className="bg-zinc-900/50"><td colSpan={8}>
                  {scoreOpen ? <div className="space-y-2 p-2">
                    <p className="text-blue-300">{t("revisit.breakdown", {
                      score, elapsed: row.elapsed!, fit: row.fit, history: row.history
                    })}</p>
                    <p>{t("revisit.gap", { gap: row.gap, date: date(due!) })}</p>
                    <Button variant="secondary" onClick={() => toggle(id, false)}>{t("revisit.start")}</Button>
                  </div> : <Review key={row.state?.at} row={row} date={date} pending={save.isPending}
                    record={action => save.mutate({ problemId: id, expectedAt: row.state?.at ?? null, action })} />}
                </td></tr>}
              </Fragment>;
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
  </main>;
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
  return <div className="ph-no-capture ph-mask space-y-3 p-2">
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
      {show && <p className="max-w-2xl whitespace-pre-wrap rounded-md bg-zinc-800 p-3 [overflow-wrap:anywhere]">
        {entry.isLoading ? t("loading") : entry.isError ? t("journal.loadError") : entry.data?.note || t("revisit.noNote")}
      </p>}
      <fieldset disabled={pending} className="space-y-2">
        <legend className="font-medium text-zinc-100">{t("revisit.question")}</legend>
        <div className="flex flex-wrap gap-2">{REVISIT_OUTCOMES.map(value =>
          <Button key={value} variant="secondary" aria-pressed={outcome === value}
            className="aria-pressed:border-blue-400 aria-pressed:bg-blue-400/10 aria-pressed:text-blue-200"
            onClick={() => setOutcome(value)}>{t(`revisit.${value}`)}</Button>)}</div>
        {outcome && <p role="status">{row.reviews || outcome === "unaided" ? t("revisit.done")
          : t("revisit.next", { date: date(nextRevisit(Date.now())) })}</p>}
        <div className="flex flex-wrap justify-between gap-2">
          <Button variant="ghost" onClick={() => record("defer")}>{t("revisit.defer")}</Button>
          <Button disabled={!outcome} onClick={() => outcome && record(outcome)}>{t("revisit.save")}</Button>
        </div>
      </fieldset>
    </>}
  </div>;
}
