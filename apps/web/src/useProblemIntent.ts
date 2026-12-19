import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, type PointerEvent } from "react";

import { problemCatalogQuery, upsolvingProblemsQuery } from "./problemQueries.js";
import { tablePreview, trainingStaleTime } from "./queryKeys.js";

const lists = [problemCatalogQuery, upsolvingProblemsQuery];

export function useProblemIntent() {
  const client = useQueryClient();
  const timer = useRef<number | undefined>(undefined);
  const cancel = () => window.clearTimeout(timer.current);
  useEffect(() => cancel, []);

  const prefetch = (preview: boolean) => {
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (document.hidden || connection?.saveData) return;
    for (const { queryKey, queryFn } of lists) {
      if (preview && client.getQueryData(queryKey) !== undefined) continue;
      void client.prefetchQuery({
        queryKey: preview ? [...queryKey, tablePreview] : queryKey,
        queryFn: async () => queryFn(preview ? tablePreview : undefined),
        staleTime: trainingStaleTime,
        retry: false
      });
    }
  };

  const schedule = () => {
    cancel();
    timer.current = window.setTimeout(() => prefetch(false), 200);
  };
  const onPointerDown = (event: PointerEvent) => {
    cancel();
    if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey) prefetch(true);
  };

  return { onMouseEnter: schedule, onMouseLeave: cancel, onFocus: schedule, onBlur: cancel, onPointerDown };
}
