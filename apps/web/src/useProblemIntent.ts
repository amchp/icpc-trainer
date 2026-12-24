import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, type PointerEvent } from "react";

import { hasCatalog } from "./problemCatalogStorage.js";
import { catalogPreview, upsolvingPreview } from "./problemQueries.js";
import { queryKeys } from "./queryKeys.js";

export function useProblemIntent() {
  const client = useQueryClient();
  const timer = useRef<number | undefined>(undefined);
  const generation = useRef(0);
  const cancel = () => {
    generation.current++;
    window.clearTimeout(timer.current);
  };
  useEffect(() => cancel, []);

  const prefetch = async () => {
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (document.hidden || connection?.saveData) return;
    if (client.getQueryData(queryKeys.problemSnapshot)) return;
    const pending = generation.current;
    if (typeof indexedDB !== "undefined" && await hasCatalog()) return;
    if (pending !== generation.current || client.getQueryState(queryKeys.problemSnapshot)?.fetchStatus === "fetching") return;
    void client.prefetchQuery(catalogPreview);
    void client.prefetchQuery(upsolvingPreview);
  };

  const schedule = () => {
    cancel();
    timer.current = window.setTimeout(prefetch, 200);
  };
  const onPointerDown = (event: PointerEvent) => {
    cancel();
    if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey) prefetch();
  };

  return { onMouseEnter: schedule, onMouseLeave: cancel, onFocus: schedule, onBlur: cancel, onPointerDown };
}
