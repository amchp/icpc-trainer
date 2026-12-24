import { queryKeys, tablePreview, trainingStaleTime } from "./queryKeys.js";
import { trpc } from "./trpc.js";

type Preview = { readonly limit?: number };

export const problemCatalogQuery = {
  queryKey: queryKeys.findProblemsOverview,
  queryFn: (input?: Preview) => trpc.findProblems.overview.query(input)
};

export const upsolvingProblemsQuery = {
  queryKey: queryKeys.upsolvingOverview,
  queryFn: (input?: Preview) => input
    ? trpc.upsolving.problemPreview.query(input)
    : trpc.upsolving.overview.query(input)
};

export const catalogPreview = {
  queryKey: [...queryKeys.findProblemsOverview, tablePreview],
  queryFn: () => problemCatalogQuery.queryFn(tablePreview),
  staleTime: trainingStaleTime,
  retry: false
};
export const upsolvingPreview = {
  queryKey: [...queryKeys.upsolvingOverview, tablePreview],
  queryFn: () => upsolvingProblemsQuery.queryFn(tablePreview),
  staleTime: trainingStaleTime,
  retry: false
};
