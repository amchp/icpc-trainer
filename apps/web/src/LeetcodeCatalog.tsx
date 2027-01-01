import { defaultLeetcodeRating, parseProblemLink, type UpsolvingManualProblemStatus } from "@icpc-trainer/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useToaster } from "./Toaster.js";
import { formatNumber } from "./i18n/format.js";
import { useLocale } from "./i18n/LocaleProvider.js";
import { JudgeDisplay } from "./JudgeDisplay.js";
import { UpsolvingProblemActions } from "./UpsolvingProblemActions.js";
import { queryKeys, trainingStaleTime } from "./queryKeys.js";
import { matchesProblemTags } from "./problemTopics.js";
import type { ProblemFilters } from "./trainingFilters.js";
import { trpc } from "./trpc.js";
import { ProblemStatus, ratingClassName, SolvePercentage } from "./upsolvingProblemTableModel.js";
import { useLeetcodeStatus } from "./useLeetcode.js";

type Catalog = NonNullable<Awaited<ReturnType<typeof trpc.findProblems.leetcode.query>>>;
type Entry = Omit<Catalog["entries"][number], "id"> & { id: number | null };
export type LeetcodeRow = Entry & {
  tags: readonly string[];
  link: string;
  status: UpsolvingManualProblemStatus | "new" | "solved";
  detected: boolean;
  completed: boolean;
  sourceRating: number | null;
  solvePercentage: number | null;
  search: string;
};

type Reviews = Awaited<ReturnType<typeof trpc.leetcode.reviews.query>>;
type Edit = Parameters<typeof trpc.leetcode.setProblemStatus.mutate>[0];

export function useLeetcodeProblems() {
  const { t } = useTranslation("upsolving");
  const client = useQueryClient();
  const toaster = useToaster();
  const queryKey = queryKeys.leetcodeReviews;
  const reviews = useQuery({
    queryKey, staleTime: trainingStaleTime, retry: false,
    queryFn: ({ signal }) => trpc.leetcode.reviews.query(undefined, { signal })
  });
  const mutation = useMutation({
    mutationFn: (input: Edit) => trpc.leetcode.setProblemStatus.mutate(input),
    onSuccess: () => client.invalidateQueries({ queryKey }),
    onError: () => toaster.error({ title: t("saveStatusError") })
  });
  // Keep the public topic index out of setup and the initial app bundle.
  const topics = useQuery({
    queryKey: queryKeys.leetcodeTopics,
    staleTime: Infinity,
    queryFn: async () => {
      const { default: json } = await import("./leetcodeTopics.json?raw");
      const index: Record<string, string[]> = JSON.parse(json);
      return new Map(Object.entries(index));
    }
  });
  const source = useLeetcodeRows(reviews.data, topics.data);
  return { ...source, topics, reviews, mutation };
}

export function useLeetcodeRows(reviews?: Reviews, topics?: ReadonlyMap<string, readonly string[]>) {
  const progress = useLeetcodeStatus();
  const imports = useQuery({
    queryKey: queryKeys.leetcodeImports,
    staleTime: trainingStaleTime,
    retry: false,
    queryFn: ({ signal }) => trpc.leetcode.imports.query(undefined, { signal })
  });
  const catalog = useQuery({
    queryKey: queryKeys.leetcodeCatalog,
    staleTime: trainingStaleTime,
    retry: false,
    queryFn: ({ signal }) => trpc.findProblems.leetcode.query(undefined, { signal })
  });
  const rows = useMemo((): LeetcodeRow[] => {
    const manual = new Map(reviews?.map(row => [row.clistId, row.status]));
    const ids = new Set(progress.data?.solves.map(p => p.id));
    const slugs = new Set(progress.data?.solves.map(p => p.slug));
    const importedRatings = new Map(imports.data?.map(p => [p.slug, p.fallbackRating]));
    // A solve can arrive before its problem appears in the CLIST catalog.
    const entries = new Map<string, Entry>(catalog.data?.entries.map(entry => [entry.slug, entry]));
    const catalogIds = new Set(catalog.data?.entries.map(entry => entry.id));
    for (const solve of progress.data?.solves ?? []) {
      if (entries.has(solve.slug) || catalogIds.has(solve.id)) continue;
      const link = parseProblemLink("https://leetcode.com/problems/" + solve.slug + "/");
      entries.set(solve.slug, { ...solve, name: link?.title ?? solve.slug, rating: null });
    }
    for (const slug of importedRatings.keys()) {
      if (entries.has(slug)) continue;
      const link = parseProblemLink("https://leetcode.com/problems/" + slug + "/");
      entries.set(slug, { id: null, slug, name: link?.title ?? slug, rating: null });
    }
    return Array.from(entries.values(), entry => {
      const link = "https://leetcode.com/problems/" + entry.slug + "/";
      const detected = (entry.id !== null && ids.has(entry.id)) || slugs.has(entry.slug);
      const completed = detected || importedRatings.has(entry.slug);
      return {
        ...entry, link, detected, completed, sourceRating: entry.rating,
        tags: topics?.get(entry.slug) ?? [],
        status: completed ? "solved" : entry.id === null ? "new" : manual.get(entry.id) ?? "new",
        solvePercentage: entry.contestStats
          ? 100 * entry.contestStats.accepted / entry.contestStats.total : null,
        rating: entry.rating ?? importedRatings.get(entry.slug) ?? defaultLeetcodeRating(),
        search: [entry.name, link].join(" ").toLowerCase()
      };
    });
  }, [catalog.data, progress.data, imports.data, reviews, topics]);
  return { catalog, progress, imports, rows };
}

export function filterLeetcode(rows: LeetcodeRow[], filters: ProblemFilters, search: string) {
  if (filters.participation === "participated" || !filters.judgeSourceFilters.includes("leetcode")) return [];
  const key = parseProblemLink(search)?.key;
  return rows.filter(row =>
    filters.statusFilters.includes(row.status === "new" ? "upsolved" : row.status) &&
    matchesProblemTags(row.tags, filters.selectedTags) &&
    (!search || row.search.includes(search) || key === "leetcode/" + row.slug) &&
    (filters.minRating === undefined || (row.rating !== null && row.rating >= filters.minRating)) &&
    (filters.maxRating === undefined || (row.rating !== null && row.rating <= filters.maxRating))
  );
}

export function useLeetcodeCells(onChange: ((input: Edit) => void) | undefined, saving: boolean, showDates: boolean) {
  const { t } = useTranslation("training");
  const { t: upsolving } = useTranslation("upsolving");
  const { locale } = useLocale();
  return (row: LeetcodeRow) => {
    const { id, name, rating, status } = row;
    const ratingLabel = row.sourceRating ? t("leetcode.rating") : t("leetcode.defaultRating");
    return [
      <a key="problem" href={row.link} target="_blank" rel="noreferrer"
        className="whitespace-normal break-words font-medium text-zinc-100 underline-offset-2 transition-colors hover:text-blue-300 hover:underline">{name}</a>,
      <JudgeDisplay key="judge" judge="leetcode" />,
      <ProblemStatus key="status" status={status} t={upsolving} />,
      <span key="rating" title={ratingLabel + " · " + rating} className={rating === null ? "text-zinc-600" : "font-medium tabular-nums " + ratingClassName(rating)}>
        <span className="sr-only">{ratingLabel} </span>{rating === null ? "—" : formatNumber(rating, locale)}
      </span>,
      <span key="score" className="text-zinc-600">—</span>,
      <SolvePercentage key="solves" value={row.solvePercentage} locale={locale}
        title={row.contestStats ? t("leetcode.contestSolves", {
          accepted: formatNumber(row.contestStats.accepted, locale),
          total: formatNumber(row.contestStats.total, locale)
        }) : t("leetcode.noContestStats")} />,
      <span key="friends" className="text-zinc-600">—</span>,
      ...(showDates ? [<span key="date" className="text-zinc-600">—</span>] : []),
      <UpsolvingProblemActions key="action" problem={{ problemName: name, status }}
        saving={saving || id === null || !onChange}
        onChange={(_, next) => { if (id !== null) onChange?.({ clistId: id, status: next }); }} />
    ];
  };
}
