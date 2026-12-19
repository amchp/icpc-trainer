import { queryKeys } from "./queryKeys.js";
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
